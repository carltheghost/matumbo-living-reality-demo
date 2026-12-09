"""Run against the actual patched repository; entirely offline mocked requests."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock

spec = importlib.util.spec_from_file_location('task_provider_bridge', Path(__file__).resolve().parents[1] / 'scripts/provider_bridge.py')
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)
MODEL = 'nvidia/nemotron-3.5-embed-1b'
REQ = {'model': MODEL, 'task': 'embedding', 'input': {'mode': 'query', 'items': [{'text': 'Public example.'}]}, 'consent': 'public_or_synthetic_explicit_send'}

class SharedBridgeTests(unittest.TestCase):
    def state(self, task_requester=None, enabled=True):
        return bridge.ProviderState('unit-test-secret', requester=Mock(return_value={'choices':[{'message':{'content':'Advisory.'}}]}),
            task_requester=task_requester if task_requester is not None else Mock(return_value={'data':[{'index':0,'embedding':[1.0,2.0]}]}),
            enabled_tasks=[MODEL] if enabled else [])

    def test_specialist_and_chat_share_six_requests(self):
        state = self.state()
        for _ in range(3):
            state.chat({'prompt': 'Example.'})
            state.specialist_task(REQ)
        with self.assertRaises(bridge.BridgeError) as err:
            state.specialist_task(REQ)
        self.assertEqual(err.exception.code, 'local_rate_limit')
        self.assertEqual(state.task_requester.call_count, 3)

    def test_default_deny_does_not_consume_budget(self):
        state = self.state(enabled=False)
        with self.assertRaises(bridge.BridgeError) as err:
            state.specialist_task(REQ)
        self.assertEqual(err.exception.code, 'task_not_enabled')
        self.assertFalse(state.requests)
        state.task_requester.assert_not_called()

    def test_success_is_model_scoped_not_chat_verification(self):
        state = self.state()
        result = state.specialist_task(REQ)
        self.assertEqual(result['result']['vectorSpace'], MODEL)
        status = state.status()
        self.assertIsNone(state.verified_at)
        self.assertEqual([r['model'] for r in status['specialistTasks'] if r['liveVerified']], [MODEL])
        self.assertNotIn('unit-test-secret', str(status))

    def test_shared_cooldown_and_no_fallback(self):
        state = self.state(Mock(side_effect=bridge.BridgeError(429, 'provider_rate_limited', 'Try later.', 60)))
        with self.assertRaises(bridge.BridgeError):
            state.specialist_task(REQ)
        with self.assertRaises(bridge.BridgeError) as err:
            state.chat({'prompt': 'Example.'})
        self.assertEqual(err.exception.code, 'provider_cooldown')
        state.requester.assert_not_called()
        self.assertFalse(state.in_flight)

    def test_invalid_result_not_verified(self):
        state = self.state(Mock(return_value={'data': []}))
        with self.assertRaises(bridge.BridgeError) as err:
            state.specialist_task(REQ)
        self.assertEqual(err.exception.code, 'invalid_task_response')
        self.assertFalse(state.task_verified)
        self.assertFalse(state.in_flight)

    def test_no_credential_echo(self):
        state = self.state()
        with self.assertRaises(bridge.BridgeError) as err:
            state.specialist_task({**REQ, 'input': {'mode': 'query', 'items': [{'text': 'unit-test-secret'}]}})
        self.assertEqual(err.exception.code, 'sensitive_task_input')
        state.task_requester.assert_not_called()

if __name__ == '__main__':
    unittest.main()
