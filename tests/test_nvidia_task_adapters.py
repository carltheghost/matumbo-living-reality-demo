import importlib.util
import json
import sys
import types
from unittest.mock import patch
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('nvidia_tasks', Path(__file__).resolve().parents[1] / 'scripts/nvidia_task_adapters.py')
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4x8AAAAASUVORK5CYII='
ALL = frozenset(a.MODELS)
READY = {m for m, v in a.MODELS.items() if v[1] == 'wire_ready'}

def sample(model):
    task = a.MODELS[model][0]
    items = {'embedding': {'mode': 'similarity' if model == 'nvidia/nvclip' else 'query', 'items': [{'text': 'Public example.'}]},
             'safety': {'user_text': 'Hello.'}, 'calibration': {'analysis': 'fit_quality', 'image': IMG},
             'translation': {'source': 'en', 'target': 'fr', 'text': 'Hello.'},
             'pii_extraction': {'text': 'Synthetic example.', 'labels': ['email']},
             'video_detection': {'video': 'synthetic-fixture'}}
    return {'model': model, 'task': task, 'input': items[task], 'consent': 'public_or_synthetic_explicit_send'}

def reply(content, **kwargs):
    return {'choices': [{'message': {'content': content}, 'finish_reason': 'stop', **kwargs}]}

class AdapterTests(unittest.TestCase):
    def assert_code(self, code, fn, *args):
        with self.assertRaises(a.TaskError) as caught:
            fn(*args)
        self.assertEqual(code, caught.exception.code)

    def test_catalog_coverage(self):
        self.assertEqual(len(a.MODELS), 15)
        self.assertEqual(len(a.catalog()), 15)
        self.assertFalse(any(row['liveVerified'] for row in a.catalog()))
        self.assertEqual({row['model'] for row in a.catalog() if row['localNimDriverAvailable']}, a.LOCAL_NIM_MODELS)
        self.assertEqual({row['model'] for row in a.catalog() if row['localSdkDriverAvailable']}, {a.PII_MODEL})
        self.assertEqual({row['model'] for row in a.catalog() if row['localGrpcDriverAvailable']}, {a.VIDEO_MODEL})

    def test_all_ready_models_have_distinct_typed_round_trip(self):
        for model in READY:
            with self.subTest(model=model):
                req = sample(model)
                endpoint, payload = a.prepare(req, ALL)
                self.assertEqual(payload['model'], model)
                self.assertEqual(endpoint, a.EMBED if req['task'] == 'embedding' else a.CHAT)
                if req['task'] == 'embedding':
                    response = {'data': [{'index': 0, 'embedding': [0.1, -0.2]}]}
                elif req['task'] == 'safety':
                    response = reply('{"User Safety":"safe"}')
                else:
                    response = reply('Synthetic fixture output.')
                self.assertTrue(a.normalize(model, payload, response))

    def test_unavailable_models_fail_closed(self):
        for model in ALL - READY:
            with self.subTest(model=model):
                self.assert_code('task_transport_unavailable', a.prepare, sample(model), ALL)

    def test_all_models_reject_general_chat_task(self):
        for model in ALL:
            with self.subTest(model=model):
                self.assert_code('model_task_mismatch', a.prepare, {**sample(model), 'task': 'chat'}, ALL)

    def test_allowlist_default_deny_and_consent(self):
        for model in READY:
            self.assert_code('task_not_enabled', a.prepare, sample(model), set())
            self.assert_code('task_consent_required', a.prepare, {**sample(model), 'consent': True}, ALL)

    def test_reject_model_url_and_extra_fields(self):
        q = sample('nvidia/nemotron-3.5-embed-1b')
        self.assert_code('invalid_task_input', a.prepare, {**q, 'url': 'https://evil.test'}, ALL)
        self.assert_code('model_task_mismatch', a.prepare, {**q, 'model': []}, ALL)
        self.assert_code('invalid_task_input', a.prepare, {**q, 'input': {'mode': 'query', 'items': [{'text': 'x', 'url': 'x'}]}}, ALL)

    def test_embedding_mode_and_no_silent_truncation(self):
        model = 'nvidia/nemotron-3.5-embed-1b'
        q = sample(model)
        self.assertEqual(a.prepare(q, ALL)[1]['truncate'], 'NONE')
        q['input'] = {'mode': 'query', 'items': [{'image': IMG}]}
        self.assert_code('invalid_task_input', a.prepare, q, ALL)
        q['input']['mode'] = 'passage'
        self.assertEqual(a.prepare(q, ALL)[1]['modality'], ['image'])
        q['input']['items'] = [{'text': 'caption', 'image': IMG}]
        self.assertEqual(a.prepare(q, ALL)[1]['modality'], ['text_image'])
        q['input']['items'] = [{'text': '<img src="https://evil.test">', 'image': IMG}]
        self.assert_code('invalid_task_input', a.prepare, q, ALL)

    def test_clip_has_no_retrieval_mode_or_modality_fields(self):
        q = sample('nvidia/nvclip')
        q['input']['items'].append({'image': IMG})
        _, payload = a.prepare(q, ALL)
        for field in ('input_type', 'modality', 'truncate'):
            self.assertNotIn(field, payload)
        self.assertEqual(payload['input'][1], IMG)

    def test_images_never_allow_remote_url_or_file(self):
        q = sample('nvidia/ising-calibration-1.5-31b')
        for bad in ['https://evil.test/a.png', 'file:///etc/passwd', 'data:image/png;base64,AAAA', 'data:image/png;base64,***']:
            q['input']['image'] = bad
            self.assert_code('invalid_task_input', a.prepare, q, ALL)

    def test_embedding_order_and_vector_space(self):
        model = 'nvidia/nemotron-3.5-embed-8b'
        q = sample(model)
        q['input']['items'].append({'text': 'Second.'})
        _, p = a.prepare(q, ALL)
        r = a.normalize(model, p, {'data': [{'index': 1, 'embedding': [2,3]}, {'index': 0, 'embedding': [0,1]}]})
        self.assertEqual(r['vectors'], [[0,1], [2,3]])
        self.assertEqual(r['vectorSpace'], model)
        self.assertEqual(r['dimensions'], 2)

    def test_embedding_bad_vectors(self):
        model = 'nvidia/llama-3.2-nv-embedqa-1b-v1'
        q = sample(model)
        q['input']['items'].append({'text': 'Second.'})
        _, p = a.prepare(q, ALL)
        for rows in [[{'index': 0, 'embedding': [1]}, {'index': 0, 'embedding': [1]}],
                     [{'index': 0, 'embedding': [True]}, {'index': 1, 'embedding': [1]}],
                     [{'index': 0, 'embedding': [1]}, {'index': 1, 'embedding': [1,2]}],
                     [{'index': 0, 'embedding': [float('nan')]}, {'index': 1, 'embedding': [1]}],
                     [{'index': 0, 'embedding': [float('inf')]}, {'index': 1, 'embedding': [1]}],
                     [{'index': 0, 'embedding': [10**400]}, {'index': 1, 'embedding': [1]}]]:
            self.assert_code('invalid_task_response', a.normalize, model, p, {'data': rows})
        self.assert_code('invalid_task_response', a.normalize, model, p, {'model': 'different', 'data': []})

    def test_safety_malformed_output_never_passes(self):
        model = 'nvidia/nemotron-3.5-content-safety'
        q = sample(model)
        q['input']['assistant_text'] = 'Answer.'
        _, p = a.prepare(q, ALL)
        for content in ['safe', '{"User Safety":"safe"}', '{"User Safety":"unsafe","Response Safety":"safe"}', '{"User Safety":"unsafe","User Safety":"safe","Response Safety":"safe"}', '{"User Safety":"maybe","Response Safety":"safe"}']:
            self.assert_code('invalid_task_response', a.normalize, model, p, reply(content))
        r = a.normalize(model,p,reply('{"User Safety":"safe","Response Safety":"unsafe","Safety Categories":"privacy"}'))
        self.assertEqual(r['responseSafety'], 'unsafe')
        self.assertTrue(r['advisory'])

    def test_translation_language_pair_and_result(self):
        model = 'nvidia/riva-translate-4b-instruct-v2'
        q = sample(model)
        _, p = a.prepare(q, ALL)
        self.assertEqual(p['messages'][0]['content'], 'en-fr')
        self.assertEqual(a.normalize(model,p,reply('Bonjour.'))['translation'], 'Bonjour.')
        q['input']['target'] = 'sw'
        self.assert_code('invalid_task_input', a.prepare, q, ALL)

    def test_encoded_payload_limit_and_unicode(self):
        q = sample('nvidia/nemotron-3.5-embed-8b')
        q['input']['items'] = [{'text': '🌍' * 4000}] * 2
        self.assert_code('invalid_task_input', a.prepare, q, ALL)
        q['input']['items'] = [{'text': '\ud800'}]
        self.assert_code('invalid_task_input', a.prepare, q, ALL)

    def test_calibration_advisory_and_truncated_results_rejected(self):
        model = 'nvidia/ising-calibration-1.5-31b'
        _, p = a.prepare(sample(model), ALL)
        self.assertTrue(a.normalize(model,p,reply('An example analysis.'))['requiresExpertReview'])
        self.assert_code('invalid_task_response', a.normalize, model, p, reply('Partial', finish_reason='length'))


class LocalContractsTests(unittest.TestCase):
    def test_all_six_local_contracts_require_driver_and_can_round_trip_fixture(self):
        self.assertEqual(len(a.LOCAL_MODELS), 6)
        for model in a.LOCAL_MODELS:
            with self.subTest(model=model):
                q = sample(model)
                q.pop('consent')
                kind = q['task']
                if kind == 'video_detection':
                    q['input'] = {'video_bytes': b'\x00\x00\x00\x14ftypmp42example', 'mime_type': 'video/mp4'}
                    response = {'syntheticScore': 0.4}
                elif kind == 'pii_extraction':
                    q['input'] = {'text': 'a@example.invalid', 'labels': ['email']}
                    response = {'spans': [{'start':0,'end':17,'label':'email','score':0.9}]}
                elif kind == 'safety':
                    response = reply('on-topic')
                else:
                    response = {'data': [{'index': 0, 'embedding': [0.5]*a.LOCAL_NIM_DIMENSIONS.get(model, 2)}]}
                with self.assertRaises(a.TaskError) as caught:
                    a.run_local(q, drivers={}, topic_policy='Answer public questions about objects.')
                self.assertEqual(caught.exception.code, 'task_transport_unavailable')
                result = a.run_local(q, drivers={model: lambda p: response}, topic_policy='Answer public questions about objects.')
                self.assertEqual(result['transport'], 'owner_registered_local_driver')
                self.assertEqual(result['model'], model)

    def test_local_topic_policy_is_required(self):
        q = sample(a.TOPIC_MODEL); q.pop('consent')
        with self.assertRaises(a.TaskError) as caught:
            a.prepare_local(q)
        self.assertEqual(caught.exception.code, 'task_policy_required')

    def test_local_video_rejects_path_and_malformed_score(self):
        q = sample('nvidia/ai-synthetic-video-detector'); q.pop('consent')
        q['input'] = {'video_bytes': '/private/file.mp4', 'mime_type': 'video/mp4'}
        with self.assertRaises(a.TaskError):
            a.prepare_local(q)
        q['input']['video_bytes'] = b'\x00\x00\x00\x14ftypmp42example'
        with self.assertRaises(a.TaskError):
            a.run_local(q, drivers={q['model']: lambda p: {'syntheticScore': float('nan')}})

    def test_local_pii_rejects_invalid_spans(self):
        q = sample('fastino/gliner2-pii'); q.pop('consent')
        with self.assertRaises(a.TaskError):
            a.run_local(q, drivers={q['model']: lambda p: {'spans': [{'start':0,'end':10000,'label':'email','score':0.9}]}})

class LocalNimHTTPTests(unittest.TestCase):
    """Real HTTP to synthetic loopback fixtures, not NVIDIA inference."""
    def setUp(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        import threading
        self.requests = []
        self.status = 200
        self.content_type = 'application/json'
        self.response = None
        owner = self
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                owner.requests.append((self.path, body, dict(self.headers)))
                response = owner.response(body) if callable(owner.response) else owner.response
                raw = response if isinstance(response, bytes) else json.dumps(response).encode()
                self.send_response(owner.status)
                self.send_header('Content-Type', owner.content_type)
                self.send_header('Content-Length', str(len(raw)))
                if owner.status == 302:
                    self.send_header('Location', '/redirect-must-not-be-followed')
                self.end_headers()
                try:
                    self.wfile.write(raw)
                except (BrokenPipeError, ConnectionResetError):
                    pass
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.port = self.server.server_port
        self.worker = threading.Thread(target=self.server.serve_forever, kwargs={'poll_interval': .02}, daemon=True)
        self.worker.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.worker.join, 2)
        self.addCleanup(self.server.shutdown)

    def request_for(self, model):
        q = sample(model)
        q.pop('consent')
        return q

    def run_model(self, model, **kwargs):
        driver = a.make_local_nim_driver(model, port=self.port, **kwargs)
        return a.run_local(self.request_for(model), drivers={model: driver}, topic_policy='Answer questions about synthetic test objects.')

    def test_legacy_embedding_model_specific_dimensions_and_real_http(self):
        for model, dim in a.LOCAL_NIM_DIMENSIONS.items():
            with self.subTest(model=model):
                self.response = lambda body: {'model': body['model'], 'data': [{'index':0, 'embedding':[0.25]*dim}]}
                result = self.run_model(model)
                self.assertEqual(result['result']['dimensions'], dim)
                self.assertEqual(result['result']['vectorSpace'], model)
                path, body, headers = self.requests[-1]
                self.assertEqual(path, '/v1/embeddings')
                self.assertEqual(body['model'], model)
                self.assertEqual(body['input_type'], 'query')
                self.assertEqual(body['truncate'], 'NONE')
                self.assertEqual(body['embedding_type'], 'float')
                self.assertNotIn('Authorization', headers)

    def test_topic_control_uses_fixed_path_and_documented_alias(self):
        self.response = lambda body: {'model':body['model'], 'choices':[{'message':{'content':'  on-topic  '},'finish_reason':'stop'}]}
        result = self.run_model(a.TOPIC_MODEL, served_model='llama-nemotron-topic-guard-v1')
        self.assertEqual(result['result']['topicVerdict'], 'on-topic')
        path, body, headers = self.requests[-1]
        self.assertEqual(path, '/v1/chat/completions')
        self.assertEqual(body['model'], 'llama-nemotron-topic-guard-v1')
        self.assertTrue(body['messages'][0]['content'].endswith(a.TOPIC_OUTPUT_RULE))
        self.assertEqual(body['max_tokens'],20)
        self.assertNotIn('Authorization', headers)

    def test_missing_or_wrong_served_model_fails_closed(self):
        model = 'snowflake/arctic-embed-l'
        for identity in (None, 'different/model'):
            self.response = {'model': identity, 'data':[{'index':0, 'embedding':[0.1]*1024}]}
            with self.assertRaises(a.TaskError):
                self.run_model(model)

    def test_wrong_vector_dimensions_fail_closed(self):
        self.response = {'model':'snowflake/arctic-embed-l', 'data':[{'index':0, 'embedding':[0.1]*1023}]}
        with self.assertRaises(a.TaskError):
            self.run_model('snowflake/arctic-embed-l')

    def test_redirect_is_not_followed(self):
        self.status = 302
        self.response = {'secret':'not relayed'}
        with self.assertRaises(a.TaskError) as caught:
            self.run_model('snowflake/arctic-embed-l')
        self.assertEqual(len(self.requests),1)
        self.assertNotIn('not relayed', str(caught.exception))

    def test_untrusted_configuration_rejected_without_network(self):
        for model, port, alias in [('nvidia/ai-synthetic-video-detector', self.port, None), ('snowflake/arctic-embed-l', 'https://evil.test', None), ('snowflake/arctic-embed-l', self.port, 'other/model')]:
            with self.assertRaises(a.TaskError):
                a.make_local_nim_driver(model, port=port, served_model=alias)
        self.assertEqual(self.requests, [])

    def test_malformed_and_oversized_wire_responses_fail_closed(self):
        model = 'snowflake/arctic-embed-l'
        for bad in [b'not JSON', b'{"model":"x","model":"y"}', b'x'*(a.LOCAL_NIM_MAX_BYTES+1)]:
            self.response = bad
            with self.assertRaises(a.TaskError):
                self.run_model(model)
        self.content_type = 'text/html'
        self.response = {'model':model}
        with self.assertRaises(a.TaskError):
            self.run_model(model)

    def test_qa4_legacy_alias_and_passage_mode(self):
        model = a.EMBED_QA4_MODEL
        q = self.request_for(model)
        q['input']['mode'] = 'passage'
        self.response = lambda body: {'model':body['model'], 'data':[{'index':0, 'embedding':[0.1]*1024}]}
        driver = a.make_local_nim_driver(model, port=self.port, served_model='NV-Embed-QA')
        r = a.run_local(q, drivers={model:driver})
        self.assertEqual(r['result']['vectorSpace'], model)
        self.assertEqual(r['result']['dimensions'], 1024)
        self.assertEqual(r['result']['mode'], 'passage')
        path, body, headers = self.requests[-1]
        self.assertEqual(path, '/v1/embeddings')
        self.assertEqual(body['model'], 'NV-Embed-QA')
        self.assertEqual(body['input_type'], 'passage')
        self.assertNotIn('Authorization', headers)
        # The service must return the explicitly configured served identity.
        self.response = {'model':model,'data':[{'index':0,'embedding':[0.1]*1024}]}
        with self.assertRaises(a.TaskError):
            a.run_local(q, drivers={model:driver})
        for alias in ('nvidia/nv-embedqa-e5-v5','NV-Embed-QA-query'):
            with self.assertRaises(a.TaskError):
                a.make_local_nim_driver(model, port=self.port, served_model=alias)

    def test_dimensions_enforced_even_for_owner_registered_generic_driver(self):
        model = a.EMBED_QA4_MODEL
        q = self.request_for(model)
        with self.assertRaises(a.TaskError) as caught:
            a.run_local(q, drivers={model: lambda p: {'data':[{'index':0,'embedding':[0.1]*1023}]}})
        self.assertEqual(caught.exception.code, 'invalid_task_response')


class LocalGliner2SDKTests(unittest.TestCase):
    """Vendor-shaped SDK fixtures; no model weights or actual SDK execution."""
    def setUp(self):
        class FakeLocalSpanExtractor:
            def __init__(self):
                self.calls = []
                self.raw = {'entities': {}}
            def extract_entities_long(self, *args, **kwargs):
                self.calls.append((args, kwargs))
                if isinstance(self.raw, Exception):
                    raise self.raw
                return self.raw
        self.sdk = types.ModuleType('gliner2')
        self.sdk.GLiNER2 = FakeLocalSpanExtractor
        self.runtime = FakeLocalSpanExtractor()
        self.patcher = patch.dict(sys.modules, {'gliner2': self.sdk})
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
        self.driver = a.make_local_gliner2_driver(self.runtime, checkpoint=a.PII_CHECKPOINT)
        self.q = {'model':a.PII_MODEL, 'task':'pii_extraction', 'input':{
            'text':'🌍 mail a@example.invalid and mail a@example.invalid', 'labels':['email'], 'threshold':0.5}}

    def run_pii(self):
        return a.run_local(self.q, drivers={a.PII_MODEL:self.driver})['result']

    def row(self, start=7, score=0.95, value='a@example.invalid'):
        return {'text':value, 'start':start, 'end':start+len(value), 'confidence':score}

    def test_round_trip_unicode_offsets_repeated_values_and_no_pii_echo(self):
        source = self.q['input']['text']
        needle = 'a@example.invalid'
        first = source.index(needle)
        second = source.index(needle, first+1)
        self.runtime.raw = {'entities':{'email':[self.row(second), self.row(first)]}}
        self.assertEqual(self.runtime.calls, []) # no inference during construction
        r = self.run_pii()
        self.assertEqual([v['start'] for v in r['spans']], [first, second])
        self.assertEqual([v['end'] for v in r['spans']], [first+len(needle), second+len(needle)])
        self.assertNotIn(needle, json.dumps(r))
        self.assertFalse(r['completeRedactionGuaranteed'])
        args, kwargs = self.runtime.calls[-1]
        self.assertEqual(args, (source, ['email']))
        self.assertEqual(kwargs, {'threshold':0.5, 'chunk_size':128, 'chunk_overlap':32, 'include_confidence':True, 'include_spans':True})

    def test_empty_result_remains_advisory(self):
        self.assertEqual(self.run_pii()['spans'], [])
        self.assertFalse(self.run_pii()['completeRedactionGuaranteed'])

    def test_unknown_label_and_inconsistent_vendor_text_fail_closed(self):
        for bad in [
            {'entities':{'person':[self.row()]}},
            {'entities':{'email':[self.row(value='wrong')] }},
            {'entities':{'email':[self.row(start=6)]}},
            {'entities':{'email':[self.row(score=float('nan'))]}},
            {'entities':{'email':[self.row(score=0.1)]}},
            {'entities':{'email':[self.row(),self.row()]}},
            {'entities':{'email':[{'text':'a@example.invalid','start':7,'end':24}]}},
            {'entities':None},
        ]:
            with self.subTest(bad=bad):
                self.runtime.raw = bad
                with self.assertRaises(a.TaskError):
                    self.run_pii()

    def test_untrusted_runtime_and_checkpoint_rejected(self):
        for runtime, checkpoint in [(object(), a.PII_CHECKPOINT), (self.runtime,'different/model')]:
            with self.assertRaises(a.TaskError):
                a.make_local_gliner2_driver(runtime, checkpoint=checkpoint)
        with patch.dict(sys.modules, {'gliner2':None}):
            with self.assertRaises(a.TaskError):
                a.make_local_gliner2_driver(self.runtime, checkpoint=a.PII_CHECKPOINT)
        self.assertEqual(self.runtime.calls, [])

    def test_direct_driver_revalidates_fields_and_no_inference(self):
        payload = a.prepare_local(self.q)
        for changes in [{'include_spans':False}, {'labels':['unknown']}, {'threshold':True}, {'url':'https://evil.invalid'}, {'text':'x'*4001}]:
            with self.assertRaises(a.TaskError):
                self.driver({**payload, **changes})
        self.assertEqual(self.runtime.calls, [])

    def test_sdk_exception_does_not_echo_source_or_exception(self):
        self.runtime.raw = RuntimeError('sensitive example')
        with self.assertRaises(a.TaskError) as caught:
            self.run_pii()
        self.assertNotIn('sensitive example', str(caught.exception))
        self.assertEqual(caught.exception.code, 'local_task_error')


if __name__ == "__main__":
    unittest.main()
