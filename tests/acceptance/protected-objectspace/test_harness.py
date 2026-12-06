"""Regression properties of the acceptance harness, without a browser/listener.

The mutation is made only in an isolated in-memory method namespace. No tracked
production file is changed and no cryptographic implementation is mocked.
"""
import ast
import asyncio
import inspect
import pathlib
import tempfile
import textwrap
import unittest
from unittest.mock import patch

import run as harness
from services.vivo.server import contextual_content


class FixtureProperties(unittest.IsolatedAsyncioTestCase):
    def fixture(self):
        authority = harness.FixtureAuthority()
        session = harness.Session('fixture-owner', 'test-session', '1')
        authority.sessions['test-cookie'] = session
        return authority, session, harness.ContentGateway(authority)

    async def delayed_revocation(self):
        authority, session, gateway = self.fixture()
        scope = authority.scope()
        manifest = await gateway.manifest(session, scope)
        authority.pause = True
        task = asyncio.create_task(gateway.resolve(session, scope, manifest['entries'][0]['id']))
        try:
            self.assertTrue(await asyncio.to_thread(authority.read_started.wait, 2))
            await gateway.revoke_session(session.session_id)
            authority.release.set()
            return await asyncio.wait_for(task, 2)
        finally:
            authority.release.set()
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    async def test_fixture_serves_a_native_encrypted_exact_record(self):
        authority, session, gateway = self.fixture()
        self.assertIsInstance(authority.sealed, harness.AuthorizedEncryptedContent)
        self.assertNotIn(harness.MARKER.encode(), authority.sealed.ciphertext)
        manifest = await gateway.manifest(session, authority.scope())
        value = await gateway.resolve(session, authority.scope(), manifest['entries'][0]['id'])
        self.assertEqual(value['content']['value']['text'], harness.MARKER)
        self.assertTrue(authority.confirm_started.is_set())

    async def test_broker_only_revocation_during_authorized_read_is_denied(self):
        with self.assertRaises(harness.Denied):
            await self.delayed_revocation()

    async def test_revocation_case_detects_removed_final_gateway_barrier(self):
        tree = ast.parse(textwrap.dedent(inspect.getsource(harness.ContentGateway.resolve)))
        function = tree.body[0]
        self.assertIsInstance(function.body[-2], ast.AsyncWith)
        self.assertIn('self._handles.get(key)', ast.unparse(function.body[-2]))
        del function.body[-2]
        namespace = dict(vars(contextual_content))
        exec(compile(ast.fix_missing_locations(tree), '<test-only-revocation-mutation>', 'exec'), namespace)
        with patch.object(harness.ContentGateway, 'resolve', namespace['resolve']):
            leaked = await self.delayed_revocation()
        # This is the counterexample: the earlier combined revocation case did
        # not detect this mutation. The new broker-only scenario does.
        self.assertEqual(leaked['content']['value']['text'], harness.MARKER)

    async def test_replaced_record_during_final_confirmation_is_denied(self):
        authority, session, gateway = self.fixture()
        scope = authority.scope()
        manifest = await gateway.manifest(session, scope)
        authority.pause_confirm = True
        task = asyncio.create_task(gateway.resolve(session, scope, manifest['entries'][0]['id']))
        try:
            self.assertTrue(await asyncio.to_thread(authority.confirm_started.wait, 2))
            authority.sealed = authority.make_envelope()
            authority.confirm_release.set()
            with self.assertRaises(harness.Denied):
                await asyncio.wait_for(task, 2)
        finally:
            authority.confirm_release.set()
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)


class EvidenceProperties(unittest.TestCase):
    def test_nonempty_evidence_is_preserved_for_receipts_screenshots_and_directories(self):
        for name in ('protected-browser-receipt.json', 'desktop-read.png', 'prior-run'):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                root = pathlib.Path(directory)
                existing = root / name
                if name == 'prior-run':
                    existing.mkdir()
                else:
                    existing.write_bytes(b'preserve this previous evidence')
                with self.assertRaisesRegex(RuntimeError, 'must be empty'):
                    harness.reserve_output(root)
                self.assertTrue(existing.exists())
                if existing.is_file():
                    self.assertEqual(existing.read_bytes(), b'preserve this previous evidence')

    def test_setup_exception_closes_event_loop_without_a_listener(self):
        with tempfile.TemporaryDirectory() as directory:
            server = harness.FixtureServer(pathlib.Path(directory))
            async def failed_setup():
                raise RuntimeError('intentional fixture setup failure')
            with patch.object(server, 'setup', failed_setup):
                server.run()
            self.assertTrue(server.ready.is_set())
            self.assertIsInstance(server.error, RuntimeError)
            self.assertTrue(server.loop.is_closed())


if __name__ == '__main__':
    unittest.main()
