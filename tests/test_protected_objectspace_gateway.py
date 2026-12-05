"""Gateway tests with a synthetic authority, not a production crypto test."""
import asyncio
import unittest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from services.vivo.server.contextual_content import (
    BASE, ContentGateway, Denied, Scope, Session, VisibleRef,
    install_contextual_content_routes,
)

SESSION = Session('principal', 'session', 'epoch-1')
SCOPE = Scope('world', 'v1', 'obj_'+'1'*32, 7, 3, 'seal:ring:outer')
ORIGIN = 'https://objectspace.example'

class SyntheticAuthority:
    def __init__(self):
        self.allowed = True
        self.read_started = asyncio.Event()
        self.read_release = asyncio.Event()
        self.read_release.set()
        self.reads = 0

    async def list_allowed(self, session, scope, *, limit):
        if not self.allowed or session != SESSION or scope != SCOPE:
            raise Denied()
        return (VisibleRef('private-source-id', 'evidence'),)

    async def read_allowed(self, session, scope, canonical_content_id):
        self.reads += 1
        self.read_started.set()
        await self.read_release.wait()
        if not self.allowed or session != SESSION or scope != SCOPE or canonical_content_id != 'private-source-id':
            raise Denied()
        return {'secret': 'private-value'}

class GatewayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.authority = SyntheticAuthority()
        self.now = 10
        self.gateway = ContentGateway(self.authority, ttl_seconds=1, clock=lambda: self.now)

    async def handle(self):
        manifest = await self.gateway.manifest(SESSION, SCOPE)
        self.assertNotIn('private-source-id', str(manifest))
        self.assertNotIn('private-value', str(manifest))
        return manifest['entries'][0]['id']

    async def test_exact_scope_and_opaque_manifest(self):
        handle = await self.handle()
        result = await self.gateway.resolve(SESSION, SCOPE, handle)
        self.assertEqual(result['content']['value'], {'secret': 'private-value'})
        self.assertTrue(result['readOnly'])
        self.assertNotIn('private-source-id', str(result))
        self.assertEqual(result['objectId'], SCOPE.object_id)

    async def test_wrong_scope_and_epoch(self):
        handle = await self.handle()
        wrong = Scope('world','v1',SCOPE.object_id,7,3,'seal:core')
        for session, scope in [(SESSION, wrong), (Session('principal','session','epoch-2'), SCOPE)]:
            with self.assertRaises(Denied):
                await self.gateway.resolve(session, scope, handle)
        self.assertEqual(self.authority.reads, 0)

    async def test_authority_denied_after_manifest(self):
        handle = await self.handle()
        self.authority.allowed = False
        with self.assertRaises(Denied):
            await self.gateway.resolve(SESSION, SCOPE, handle)
        self.assertEqual(self.authority.reads, 1)

    async def test_expired_handle(self):
        handle = await self.handle()
        self.now += 2
        with self.assertRaises(Denied):
            await self.gateway.resolve(SESSION, SCOPE, handle)
        self.assertEqual(self.authority.reads, 0)

    async def test_revocation_during_authorized_read(self):
        handle = await self.handle()
        self.authority.read_release.clear()
        pending = asyncio.create_task(self.gateway.resolve(SESSION, SCOPE, handle))
        await self.authority.read_started.wait()
        await self.gateway.revoke_session(SESSION.session_id)
        self.authority.read_release.set()
        with self.assertRaises(Denied):
            await pending

    async def test_http_origin_auth_and_no_store(self):
        async def authenticate(request):
            if request.headers.get('Authorization') != 'Bearer synthetic':
                raise Denied()
            return SESSION
        app = web.Application()
        install_contextual_content_routes(app,self.gateway,authenticate=authenticate,allowed_origins=frozenset({ORIGIN}))
        body = SCOPE.public_binding(SESSION)
        body.pop('sessionId')
        async with TestClient(TestServer(app)) as client:
            for headers in [{'Origin':ORIGIN}, {'Origin':'https://other.example','Authorization':'Bearer synthetic'}]:
                result = await client.post(BASE+'/manifest',json=body,headers=headers)
                self.assertEqual(result.status,403)
            headers={'Origin':ORIGIN,'Authorization':'Bearer synthetic'}
            result=await client.post(BASE+'/manifest',json=body,headers=headers)
            self.assertEqual(result.status,200)
            self.assertEqual(result.headers['Cache-Control'],'no-store, private')
            handle=(await result.json())['entries'][0]['id']
            result=await client.post(BASE+'/resolve',json={**body,'contentId':handle},headers=headers)
            self.assertEqual(result.status,200)
            self.assertEqual((await result.json())['content']['value'],{'secret':'private-value'})

if __name__ == '__main__':
    unittest.main()
