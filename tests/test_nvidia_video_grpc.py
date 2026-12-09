"""Real loopback gRPC regression with a synthetic protobuf fixture.

Fixture models the reviewed byte-streaming subset of NVIDIA's public v2
schema (no presigned URL type/field). Not vendor-generated bindings or NIM.
"""
import importlib.util
import sys
import types
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('video_tasks', Path(__file__).resolve().parents[1] / 'scripts/nvidia_task_adapters.py')
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
try:
    import grpc
    from google.protobuf import descriptor_pb2, descriptor_pool, message_factory, empty_pb2
except ImportError:
    grpc = None

PKG = 'nvidia.ai4m.syntheticvideodetector.v1'
SERVICE = PKG + '.SyntheticVideoDetectorService'
PATH = '/' + SERVICE + '/DetectSyntheticVideo'


def make_fixture_bindings():
    f = descriptor_pb2.FileDescriptorProto(name='fixture_video.proto', package=PKG, syntax='proto3', dependency=['google/protobuf/empty.proto'])
    F = descriptor_pb2.FieldDescriptorProto
    def msg(name, fields, oneof=None):
        m = f.message_type.add(name=name)
        if oneof:
            m.oneof_decl.add(name=oneof)
        for number, name, kind, target, repeated in fields:
            entry = m.field.add(number=number, name=name, type=kind,
                label=F.LABEL_REPEATED if repeated else F.LABEL_OPTIONAL)
            if target:
                entry.type_name = target
            if oneof:
                entry.oneof_index = 0
    def scalar(num, name, kind): return (num, name, kind, '', False)
    def nested(num, name, target, repeated=False): return (num, name, F.TYPE_MESSAGE, '.' + target, repeated)
    msg('DetectSyntheticVideoRequest', [scalar(1, 'video_file_data', F.TYPE_BYTES)], 'video_input')
    msg('ServiceInfo', [scalar(1, 'nim_version', F.TYPE_STRING), scalar(2, 'model_version', F.TYPE_STRING), scalar(3, 'request_id', F.TYPE_STRING)])
    msg('FrameResult', [scalar(1, 'frame_id', F.TYPE_UINT32), scalar(2, 'logit', F.TYPE_FLOAT), scalar(3, 'timestamp_ns', F.TYPE_INT64)])
    msg('FrameResultBatch', [nested(1, 'results', PKG + '.FrameResult', True)])
    msg('DetectionResult', [scalar(1, 'mean_logit', F.TYPE_FLOAT), scalar(2, 'synthetic_probability', F.TYPE_FLOAT), scalar(3, 'total_frames', F.TYPE_UINT32)])
    msg('DetectSyntheticVideoResponse', [nested(1, 'service_info', PKG + '.ServiceInfo'), nested(2, 'frame_results', PKG + '.FrameResultBatch'), nested(3, 'final_result', PKG + '.DetectionResult'), nested(4, 'keepalive', 'google.protobuf.Empty')], 'stream_output')
    svc = f.service.add(name='SyntheticVideoDetectorService')
    svc.method.add(name='DetectSyntheticVideo', input_type='.' + PKG + '.DetectSyntheticVideoRequest', output_type='.' + PKG + '.DetectSyntheticVideoResponse', client_streaming=True, server_streaming=True)
    pool = descriptor_pool.DescriptorPool()
    pool.AddSerializedFile(empty_pb2.DESCRIPTOR.serialized_pb)
    desc = pool.Add(f)
    pb = types.ModuleType(PKG + '.syntheticvideodetector_pb2')
    pb.DESCRIPTOR = desc
    for name, descriptor in desc.message_types_by_name.items():
        setattr(pb, name, message_factory.GetMessageClass(descriptor))
    rpc = types.ModuleType(PKG + '.syntheticvideodetector_pb2_grpc')
    class Stub:
        def __init__(self, channel):
            self.DetectSyntheticVideo = channel.stream_stream(PATH,
                request_serializer=pb.DetectSyntheticVideoRequest.SerializeToString,
                response_deserializer=pb.DetectSyntheticVideoResponse.FromString)
    rpc.SyntheticVideoDetectorServiceStub = Stub
    mods = {}
    for index in range(1, len(PKG.split('.'))+1):
        name = '.'.join(PKG.split('.')[:index]); package = types.ModuleType(name); package.__path__ = []
        mods[name] = package
    mods[PKG + '.syntheticvideodetector_pb2'] = pb
    mods[PKG + '.syntheticvideodetector_pb2_grpc'] = rpc
    return pb, mods


@unittest.skipIf(grpc is None, 'optional grpcio/protobuf fixture dependencies not installed')
class VideoGrpcTests(unittest.TestCase):
    def setUp(self):
        self.pb, mods = make_fixture_bindings()
        patcher = patch.dict(sys.modules, mods)
        patcher.start(); self.addCleanup(patcher.stop)
        self.received = []
        self.calls = 0
        self.response = None
        self.pool = ThreadPoolExecutor(max_workers=2)
        self.addCleanup(self.pool.shutdown)
        self.server = grpc.server(self.pool)
        self.server.add_generic_rpc_handlers((grpc.method_handlers_generic_handler(SERVICE, {
            'DetectSyntheticVideo': grpc.stream_stream_rpc_method_handler(self.handle,
                request_deserializer=self.pb.DetectSyntheticVideoRequest.FromString,
                response_serializer=self.pb.DetectSyntheticVideoResponse.SerializeToString)
        }),))
        self.port = self.server.add_insecure_port('127.0.0.1:0')
        self.server.start(); self.addCleanup(lambda: self.server.stop(0).wait(3))
        self.data = b'\x00\x00\x00\x14ftypmp42example' + b'x' * a.VIDEO_CHUNK_BYTES
        self.q = {'model': a.VIDEO_MODEL, 'task': 'video_detection', 'input': {'video_bytes': self.data, 'mime_type': 'video/mp4'}}
        self.driver = self.build()
    def build(self, **overrides):
        return a.make_local_video_driver(**{**dict(port=self.port, catalog_model=a.VIDEO_MODEL,
            expected_nim_version='fixture-nim-v2', expected_model_version='fixture-weights', timeout=2), **overrides})
    def banner(self, **changes):
        return self.pb.DetectSyntheticVideoResponse(service_info={**dict(nim_version='fixture-nim-v2', model_version='fixture-weights', request_id='fixture-request'), **changes})
    def frame(self, **changes):
        return self.pb.DetectSyntheticVideoResponse(frame_results={'results':[{**dict(frame_id=0, logit=0.2, timestamp_ns=0), **changes}]})
    def final(self, **changes):
        return self.pb.DetectSyntheticVideoResponse(final_result={**dict(mean_logit=0.2, synthetic_probability=0.75, total_frames=1), **changes})
    def handle(self, requests, context):
        self.calls += 1
        self.received.append([r.video_file_data for r in requests])
        if callable(self.response):
            yield from self.response(context)
        else:
            yield from self.response if self.response is not None else [self.banner(), self.frame(), self.final()]
    def run_video(self):
        return a.run_local(self.q, drivers={a.VIDEO_MODEL:self.driver})['result']
    def test_round_trip_and_chunk_bounds(self):
        self.assertEqual(self.calls, 0)
        self.response = [self.banner(), self.pb.DetectSyntheticVideoResponse(keepalive={}), self.frame(), self.final()]
        result = self.run_video()
        self.assertEqual(result, {'syntheticScore':0.75, 'advisory':True, 'provenanceProof':False})
        self.assertEqual(self.calls, 1)
        self.assertEqual(b''.join(self.received[0]), self.data)
        self.assertEqual(len(self.received[0]), 2)
        self.assertTrue(all(len(c) <= a.VIDEO_CHUNK_BYTES for c in self.received[0]))
    def test_wrong_versions_rejected(self):
        for changes in ({'nim_version':'wrong'}, {'model_version':'wrong'}, {'request_id':''}):
            with self.subTest(changes=changes):
                self.response = [self.banner(**changes), self.frame(), self.final()]
                with self.assertRaises(a.TaskError): self.run_video()
    def test_missing_duplicate_or_reordered_messages(self):
        for stream in [[], [self.frame(),self.final()], [self.banner(),self.frame()],
            [self.banner(),self.banner(),self.frame(),self.final()],
            [self.banner(),self.frame(),self.final(),self.final()],
            [self.banner(),self.frame(),self.final(),self.pb.DetectSyntheticVideoResponse(keepalive={})],
            [self.banner(),self.pb.DetectSyntheticVideoResponse(),self.frame(),self.final()]]:
            self.response = stream
            with self.assertRaises(a.TaskError): self.run_video()
    def test_invalid_scores_and_frame_counts(self):
        for changes in ({'synthetic_probability':float('nan')}, {'synthetic_probability':float('inf')},
            {'synthetic_probability':1.01}, {'synthetic_probability':-0.1}, {'mean_logit':float('inf')}, {'total_frames':0}, {'total_frames':2}):
            self.response = [self.banner(),self.frame(),self.final(**changes)]
            with self.assertRaises(a.TaskError): self.run_video()
    def test_invalid_frame_stream(self):
        for frames in [[self.frame(logit=float('nan'))], [self.frame(timestamp_ns=-1)], [self.frame(),self.frame()],
                [self.frame(timestamp_ns=3),self.frame(frame_id=1,timestamp_ns=1)]]:
            self.response = [self.banner(),*frames,self.final(total_frames=len(frames))]
            with self.assertRaises(a.TaskError): self.run_video()
    def test_preflight_no_network(self):
        for overrides in [{'port':True},{'port':80},{'catalog_model':'different/model'}, {'timeout':float('nan')},{'expected_nim_version':''}]:
            with self.assertRaises(a.TaskError): self.build(**overrides)
        for changes in [{'video_bytes':'/private/video.mp4'}, {'mime_type':'video/webm'}, {'video_bytes':b'x' * 16}, {'video_bytes':self.data,'url':'https://example.invalid'}]:
            with self.assertRaises(a.TaskError): self.driver({**self.q['input'], **changes})
        self.assertEqual(self.calls,0)
    def test_rpc_error_no_leak_and_next_request_recovers(self):
        def rejected(ctx):
            ctx.abort(grpc.StatusCode.PERMISSION_DENIED,'fixture-sensitive-message')
            yield self.final()
        self.response = rejected
        with self.assertRaises(a.TaskError) as caught: self.run_video()
        self.assertNotIn('fixture-sensitive-message',str(caught.exception))
        self.response = None
        self.assertEqual(self.run_video()['syntheticScore'],0.75)
    def test_deadline_and_recovery(self):
        import time
        self.driver = self.build(timeout=0.15)
        def slow(ctx):
            while ctx.is_active(): time.sleep(0.01)
            yield self.banner()
        self.response = slow
        started = time.monotonic()
        with self.assertRaises(a.TaskError): self.run_video()
        self.assertLess(time.monotonic() - started, 2)
        self.driver = self.build()
        self.response = None
        self.assertEqual(self.run_video()['syntheticScore'], 0.75)
    def test_missing_bindings(self):
        with patch.dict(sys.modules, {PKG+'.syntheticvideodetector_pb2':None}):
            with self.assertRaises(a.TaskError) as caught: self.build()
        self.assertEqual(caught.exception.code, 'task_transport_unavailable')
        self.assertEqual(self.calls,0)

if __name__ == '__main__': unittest.main()
