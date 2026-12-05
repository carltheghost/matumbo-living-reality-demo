"""Native production envelope verification with synthetic canonical custody/ACL.
HTTP tests inject trusted TLS metadata; they do not test a real TLS handshake.
"""
import asyncio
import json
import secrets
import unittest
from dataclasses import replace
from crypto_lab.production_crypto import (
    encrypt_payload, generate_hybrid_signing_keys, public_signing_keys,
    sign_versioned_statement,
)
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from services.vivo.server.contextual_content import (
    BASE, ContentGateway, Denied, Scope, Session, VisibleRef,
    AuthorizedEncryptedContent, PAYLOAD_PURPOSE, contextual_crypto_binding,
    contextual_content_statement, install_contextual_content_routes,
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
        self.current = True
        self.private = generate_hybrid_signing_keys()
        self.key = secrets.token_bytes(32)
        self.sealed = self.make_envelope()

    def make_envelope(self, *, scope=SCOPE, kind='evidence', purpose=PAYLOAD_PURPOSE,
                      value=None):
        if value is None:
            value = {'secret': 'private-value'}
        binding = contextual_crypto_binding(scope, 'private-source-id')
        ciphertext = encrypt_payload(self.key, json.dumps(value).encode(), binding, purpose=purpose)
        signature = sign_versioned_statement(
            contextual_content_statement(binding, kind, ciphertext), self.private)
        return AuthorizedEncryptedContent(ciphertext, signature, self.key,
                                          public_signing_keys(self.private))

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
        return self.sealed

    async def confirm_allowed(self, session, scope, canonical_content_id, expected):
        return (self.allowed and self.current and session == SESSION and scope == SCOPE
                and canonical_content_id == 'private-source-id' and expected is self.sealed)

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

    async def test_raw_plaintext_provider_is_denied(self):
        handle = await self.handle()
        self.authority.sealed = {'secret': 'private-value'}
        with self.assertRaises(Denied):
            await self.gateway.resolve(SESSION, SCOPE, handle)

    async def test_tamper_downgrade_wrong_purpose_and_cross_scope(self):
        handle = await self.handle()
        original = self.authority.sealed
        packet = json.loads(original.ciphertext)
        packet['suite'] = 'weaker'
        bad = json.dumps(packet, sort_keys=True, separators=(',', ':')).encode()
        binding = contextual_crypto_binding(SCOPE, 'private-source-id')
        downgraded = replace(original, ciphertext=bad, signature_envelope=sign_versioned_statement(
            contextual_content_statement(binding, 'evidence', bad), self.authority.private))
        tag_packet = json.loads(original.ciphertext)
        text = tag_packet['ciphertext']
        tag_packet['ciphertext'] = ('A' if text[0] != 'A' else 'B') + text[1:]
        altered = json.dumps(tag_packet, sort_keys=True, separators=(',', ':')).encode()
        bad_tag = replace(original, ciphertext=altered, signature_envelope=sign_versioned_statement(
            contextual_content_statement(binding, 'evidence', altered), self.authority.private))
        for sealed in (
            replace(original, signature_envelope=b'{}'),
            replace(original, payload_key=secrets.token_bytes(32)),
            replace(original, signing_keys=public_signing_keys(generate_hybrid_signing_keys())),
            bad_tag, downgraded,
            self.authority.make_envelope(scope=replace(SCOPE, source_revision=4)),
            self.authority.make_envelope(kind='history'),
            self.authority.make_envelope(purpose='different-purpose'),
        ):
            self.authority.sealed = sealed
            with self.assertRaises(Denied):
                await self.gateway.resolve(SESSION, SCOPE, handle)

    async def test_old_valid_envelope_denied_by_current_record_recheck(self):
        handle = await self.handle()
        self.authority.current = False
        with self.assertRaises(Denied):
            await self.gateway.resolve(SESSION, SCOPE, handle)

    async def test_http_origin_auth_and_no_store(self):
        async def authenticate(request):
            if request.headers.get('Authorization') != 'Bearer synthetic':
                raise Denied()
            return SESSION
        app = web.Application()
        negotiated = ('TLSv1.3', 'X25519MLKEM768')
        async def tls_metadata(request):
            return negotiated
        install_contextual_content_routes(app,self.gateway,authenticate=authenticate,
            tls_metadata=tls_metadata,allowed_origins=frozenset({ORIGIN}))
        body = SCOPE.public_binding(SESSION)
        body.pop('sessionId')
        async with TestClient(TestServer(app)) as client:
            for headers in [{'Origin':ORIGIN}, {'Origin':'https://other.example','Authorization':'Bearer synthetic'}]:
                result = await client.post(BASE+'/manifest',json=body,headers=headers)
                self.assertEqual(result.status,403)
            headers={'Origin':ORIGIN,'Authorization':'Bearer synthetic'}
            negotiated = ('TLSv1.3', 'X25519')
            result = await client.post(BASE+'/manifest',json=body,headers=headers)
            self.assertEqual(result.status,403)
            negotiated = ('TLSv1.3', 'X25519MLKEM768')
            result=await client.post(BASE+'/manifest',json=body,headers=headers)
            self.assertEqual(result.status,200)
            self.assertEqual(result.headers['Cache-Control'],'no-store, private')
            handle=(await result.json())['entries'][0]['id']
            result=await client.post(BASE+'/resolve',json={**body,'contentId':handle},headers=headers)
            self.assertEqual(result.status,200)
            self.assertEqual((await result.json())['content']['value'],{'secret':'private-value'})

if __name__ == '__main__':
    unittest.main()
