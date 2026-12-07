"""Combined authority/static-route regressions, with native crypto and no listeners."""
import asyncio
from dataclasses import replace
import importlib.util
import json
import pathlib
import os
import select
import subprocess
import sys
import tempfile
import unittest

from aiohttp.test_utils import make_mocked_request

spec = importlib.util.spec_from_file_location('matumbo_renderer_harness', pathlib.Path(__file__).with_name('run.py'))
harness = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = harness
spec.loader.exec_module(harness)


class AuthorityProperties(unittest.IsolatedAsyncioTestCase):
    def fixture(self):
        authority = harness.RuntimeFixtureAuthority()
        token, session = authority.new_session()
        return authority, token, session, harness.ContentGateway(authority)

    async def manifest(self, authority, session, gateway, oid):
        scope = authority.scope(oid)
        manifest = await gateway.manifest(session, scope)
        return scope, manifest['entries'][0]['id']

    async def test_three_objects_use_distinct_keys_and_real_exact_bound_envelopes(self):
        authority, _, session, gateway = self.fixture()
        self.assertEqual(len(set(authority.keys.values())), 3)
        for oid in harness.OBJECT_IDS:
            with self.subTest(object_id=oid):
                envelope = authority.envelopes[oid]
                self.assertIsInstance(envelope, harness.AuthorizedEncryptedContent)
                for marker in harness.MARKERS.values():
                    self.assertNotIn(marker.encode(), envelope.ciphertext)
                scope, handle = await self.manifest(authority, session, gateway, oid)
                detail = await gateway.resolve(session, scope, handle)
                self.assertEqual(detail['content']['value']['text'], harness.MARKERS[oid])
                self.assertTrue(detail['readOnly'])

    async def test_handles_reject_every_cross_object_and_cross_session_combination(self):
        authority, _, session, gateway = self.fixture()
        _, other_session = authority.new_session()
        for oid in harness.OBJECT_IDS:
            scope, handle = await self.manifest(authority, session, gateway, oid)
            with self.assertRaises(harness.Denied):
                await gateway.resolve(other_session, scope, handle)
            for other in harness.OBJECT_IDS:
                if other != oid:
                    with self.subTest(owner=oid, substitute=other), self.assertRaises(harness.Denied):
                        await gateway.resolve(session, authority.scope(other), handle)

    async def test_foreign_ciphertext_and_wrong_source_revision_are_denied(self):
        authority, _, session, gateway = self.fixture()
        scope, handle = await self.manifest(authority, session, gateway, harness.CHILD)
        authority.envelopes[harness.CHILD] = authority.envelopes[harness.PARENT_A]
        with self.assertRaises(harness.Denied):
            await gateway.resolve(session, scope, handle)
        authority.envelopes[harness.CHILD] = authority.make_envelope(
            harness.CHILD, scope=replace(scope, source_revision=scope.source_revision + 1))
        with self.assertRaises(harness.Denied):
            await gateway.resolve(session, scope, handle)

    async def test_move_changes_current_parent_revision_and_ciphertext_without_changing_neighbors(self):
        authority, _, session, gateway = self.fixture()
        before = authority.public_state(session)
        parents = {oid: authority.envelopes[oid] for oid in (harness.PARENT_A, harness.PARENT_B)}
        scope, handle = await self.manifest(authority, session, gateway, harness.CHILD)
        old_envelope = authority.envelopes[harness.CHILD]
        moved = authority.move_child(harness.PARENT_B)
        self.assertEqual(moved['parentObjectId'], harness.PARENT_B)
        self.assertEqual(moved['identity']['parentObjectId'], harness.PARENT_B)
        self.assertEqual(moved['revision']['aggregate'], scope.object_revision + 1)
        self.assertIsNot(authority.envelopes[harness.CHILD], old_envelope)
        self.assertEqual(next(r for r in before['records'] if r['id'] == harness.CHILD)['parentObjectId'], harness.PARENT_A)
        for oid, envelope in parents.items():
            self.assertIs(authority.envelopes[oid], envelope)
            self.assertEqual(authority.scope(oid).object_revision, 1)
        with self.assertRaises(harness.Denied):
            await gateway.resolve(session, scope, handle)
        current_scope, current_handle = await self.manifest(authority, session, gateway, harness.CHILD)
        self.assertEqual(current_scope.source_revision, current_scope.object_revision)
        detail = await gateway.resolve(session, current_scope, current_handle)
        self.assertEqual(detail['content']['value']['text'], harness.MARKERS[harness.CHILD])

    async def test_revoked_session_loses_discovery_context_and_existing_handle(self):
        authority, token, session, gateway = self.fixture()
        scope, handle = await self.manifest(authority, session, gateway, harness.CHILD)
        authority.sessions.pop(token)
        await gateway.revoke_session(session.session_id)
        with self.assertRaises(harness.Denied):
            authority.public_state(session)
        with self.assertRaises(harness.Denied):
            authority.validate(session, scope)
        with self.assertRaises(harness.Denied):
            await gateway.manifest(session, scope)
        with self.assertRaises(harness.Denied):
            await gateway.resolve(session, scope, handle)

    async def delayed_denial(self, *, move=False, confirm=False, broker_only=False):
        authority, token, session, gateway = self.fixture()
        scope, handle = await self.manifest(authority, session, gateway, harness.CHILD)
        authority.pause = not confirm
        authority.pause_confirm = confirm
        started = authority.confirm_started if confirm else authority.read_started
        release = authority.confirm_release if confirm else authority.release
        task = asyncio.create_task(gateway.resolve(session, scope, handle))
        try:
            self.assertTrue(await asyncio.to_thread(started.wait, 2))
            if move:
                authority.move_child(harness.PARENT_B)
            else:
                if not broker_only:
                    authority.sessions.pop(token)
                await gateway.revoke_session(session.session_id)
            release.set()
            with self.assertRaises(harness.Denied):
                await asyncio.wait_for(task, 2)
        finally:
            release.set()
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    async def test_move_during_read_or_final_confirmation_cannot_release_old_child(self):
        for confirm in (False, True):
            with self.subTest(confirm=confirm):
                await self.delayed_denial(move=True, confirm=confirm)

    async def test_revocation_during_read_or_final_confirmation_cannot_release_detail(self):
        for confirm in (False, True):
            for broker_only in (False, True):
                with self.subTest(confirm=confirm, broker_only=broker_only):
                    await self.delayed_denial(confirm=confirm, broker_only=broker_only)

    async def test_public_shell_and_manifest_never_serialize_secrets_or_canonical_content_ids(self):
        authority, token, session, gateway = self.fixture()
        state = authority.public_state(session)
        self.assertEqual(set(state), {'worldId', 'worldVersion', 'session', 'records'})
        self.assertEqual(set(state['session']), {'sessionId', 'authorizationEpoch'})
        serialized = json.dumps(state)
        for oid in harness.OBJECT_IDS:
            manifest = await gateway.manifest(session, authority.scope(oid))
            serialized += json.dumps(manifest)
            self.assertNotIn(authority.canonical_content_id(oid), serialized)
            self.assertNotIn(authority.keys[oid].hex(), serialized)
        for marker in harness.MARKERS.values():
            self.assertNotIn(marker, serialized)
        self.assertNotIn(token, serialized)
        self.assertNotIn('ciphertext', serialized)
        self.assertNotIn('payload_key', serialized)
        # Public response mutation cannot change the server's navigation records.
        state['records'][0]['name'] = 'tampered browser copy'
        self.assertEqual(authority.records[harness.PARENT_A]['name'], 'Parent A')


class RouteProperties(unittest.IsolatedAsyncioTestCase):
    async def test_public_routes_fail_closed_and_no_mutation_endpoints_exist(self):
        with tempfile.TemporaryDirectory() as directory:
            server = harness.RuntimeFixtureServer(pathlib.Path(directory))
            server.url = 'https://127.0.0.1:9999'
            try:
                token, session = server.authority.new_session()
                app = await server.make_application()
                app.freeze()
                headers = {'x-matumbo-fixture-token': server.bridge_token,
                           'Cookie': 'fixture_session=' + token}

                async def request(path, supplied=headers):
                    return await app._handle(make_mocked_request('GET', path, headers=supplied, app=app))

                response = await request('/fixture/state')
                self.assertEqual(response.status, 200)
                self.assertIn('no-store', response.headers['Cache-Control'])
                self.assertEqual(json.loads(response.text)['session']['sessionId'], session.session_id)
                response = await request('/fixture/context?objectId=' + harness.CHILD)
                self.assertEqual(response.status, 200)
                self.assertEqual(json.loads(response.text), server.authority.scope(harness.CHILD).public_binding(session))
                for path in ('/fixture/context', '/fixture/context?objectId=unknown',
                             '/fixture/context?objectId=' + harness.CHILD + '&regionId=object:history',
                             '/fixture/context?objectId=' + harness.CHILD + '&sessionId=untrusted'):
                    with self.subTest(path=path):
                        self.assertEqual((await request(path)).status, 403)
                self.assertEqual((await request('/fixture/state', {})).status, 403)
                self.assertEqual((await request('/fixture/state', {'x-matumbo-fixture-token': server.bridge_token})).status, 403)
                server.authority.sessions.pop(token)
                self.assertEqual((await request('/fixture/state')).status, 403)
                paths = {route.resource.canonical for route in app.router.routes()}
                self.assertFalse(any(path in paths for path in ('/fixture/move', '/fixture/revoke', '/fixture/pause')))
            finally:
                server.stop()


class StaticProperties(unittest.TestCase):
    def test_static_routes_are_source_only_contained_and_do_not_list_directories(self):
        for path in ('../AGENTS.md', 'src/../AGENTS.md', '/src/render/reality-assembly.js',
                     'src', 'src/', 'vendor/', 'crypto_lab/production_crypto.py',
                     'services/vivo/server/contextual_content.py', '.git/config',
                     'src\\render\\reality-assembly.js', 'tests/acceptance/protected-objectspace/run.py'):
            with self.subTest(path=path), self.assertRaises(harness.web.HTTPNotFound):
                harness.static_path(path)
        self.assertEqual(harness.static_path('src/render/reality-assembly.css'),
                         harness.ROOT / 'src/render/reality-assembly.css')
        with tempfile.TemporaryDirectory() as directory:
            link = pathlib.Path(directory) / 'renderer.html'
            link.symlink_to(harness.ROOT / 'AGENTS.md')
            with self.assertRaises(harness.web.HTTPNotFound):
                harness.static_path('renderer.html', fixture_dir=directory)

    def test_large_three_assets_fit_unchanged_proxy_bound_and_decode_to_exact_source(self):
        decompressor = "process.stdout.write(require('node:zlib').brotliDecompressSync(require('node:fs').readFileSync(0)));"
        for name in ('three.core.js', 'three.module.js'):
            with self.subTest(name=name):
                path = harness.static_path('vendor/three-r179.1/build/' + name)
                data, headers = harness.static_bytes(path, 'gzip, deflate, br')
                self.assertEqual(headers['Content-Encoding'], 'br')
                self.assertEqual(headers['Vary'], 'Accept-Encoding')
                self.assertLessEqual(len(data), harness.WIRE_LIMIT)
                decoded = subprocess.run(['node', '-e', decompressor], input=data,
                    capture_output=True, check=True, timeout=10).stdout
                self.assertEqual(decoded, path.read_bytes())
                with self.assertRaises(harness.web.HTTPNotAcceptable):
                    harness.static_bytes(path, 'gzip')
                with self.assertRaises(harness.web.HTTPNotAcceptable):
                    harness.static_bytes(path, 'gzip, br;q=0')

    def test_small_assets_keep_exact_bytes_and_oversized_assets_are_rejected(self):
        path = harness.static_path('src/render/protected-objectspace-inspection.js')
        data, headers = harness.static_bytes(path)
        self.assertEqual(data, path.read_bytes())
        self.assertNotIn('Content-Encoding', headers)
        with tempfile.TemporaryDirectory() as directory:
            large = pathlib.Path(directory) / 'renderer.mjs'
            large.write_bytes(b'a' * (harness.STATIC_LIMIT + 1))
            with self.assertRaises(harness.web.HTTPRequestEntityTooLarge):
                harness.static_path('renderer.mjs', fixture_dir=directory)


class StdioProperties(unittest.TestCase):
    def test_jsonl_adapter_uses_real_gateway_and_processes_revocation_during_paused_read(self):
        process = subprocess.Popen([sys.executable, str(pathlib.Path(__file__).with_name('gateway_stdio.py'))],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env={**os.environ, 'MATUMBO_TEST_REPO_ROOT': str(harness.ROOT)}, text=True)
        ordinal = 0

        def write(operation, body=None):
            nonlocal ordinal
            ordinal += 1
            process.stdin.write(json.dumps({'id': ordinal, 'op': operation, 'body': body}) + '\n')
            process.stdin.flush()
            return ordinal

        def read():
            if not select.select([process.stdout], [], [], 5)[0]:
                self.fail('Component protocol did not return before timeout')
            return json.loads(process.stdout.readline())

        def call(operation, body=None):
            ident = write(operation, body)
            response = read()
            self.assertEqual(response['id'], ident)
            return response

        try:
            initial = call('state')
            self.assertTrue(initial['ok'])
            first_session = initial['value']['session']['sessionId']
            binding = call('context', {'objectId': harness.CHILD})['value']
            scope = {k: v for k, v in binding.items() if k != 'sessionId'}
            manifest = call('manifest', scope)
            self.assertTrue(manifest['ok'])
            request = {**scope, 'contentId': manifest['value']['entries'][0]['id']}
            value = call('resolve', request)
            self.assertTrue(value['ok'])
            self.assertEqual(value['value']['content']['value']['text'], harness.MARKERS[harness.CHILD])
            self.assertTrue(call('pause')['ok'])
            paused_id = write('resolve', request)
            wait_id = write('wait-read')
            started = read()
            self.assertEqual(started['id'], wait_id)
            self.assertEqual(started['value'], {'readStarted': True})
            self.assertTrue(call('revoke')['ok'])
            release_id = write('release')
            replies = [read(), read()]
            by_id = {reply['id']: reply for reply in replies}
            self.assertEqual(by_id[paused_id], {'id': paused_id, 'ok': False, 'error': 'Denied'})
            self.assertTrue(by_id[release_id]['ok'])
            self.assertFalse(call('state')['ok'])
            regrant = call('regrant')
            self.assertTrue(regrant['ok'])
            self.assertNotEqual(regrant['value']['session']['sessionId'], first_session)
            self.assertFalse(call('resolve', request)['ok'])
            invalid = call('manifest', {**scope, 'sessionId': 'forged'})
            self.assertEqual(invalid['error'], 'InvalidRequest')
        finally:
            process.stdin.close()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
            stderr = process.stderr.read()
            process.stdout.close()
            process.stderr.close()
            self.assertEqual(process.returncode, 0)
            self.assertEqual(stderr, '')


if __name__ == '__main__':
    unittest.main()
