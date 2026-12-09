"""Run the specialist bridge, adapter and real loopback gRPC gate without skips."""
from pathlib import Path
import sys
import unittest

TESTS = {
    "test_nvidia_task_adapters.py": 34,
    "test_nvidia_task_bridge.py": 6,
    "test_nvidia_video_grpc.py": 9,
}


def main():
    try:
        import grpc
        from google.protobuf import __version__ as protobuf_version
    except ImportError:
        print("Missing gRPC test dependencies. Install the pinned test-only wheels.", file=sys.stderr)
        return 2

    tests = str(Path(__file__).resolve().parents[1] / "tests")
    print(f"gRPC {grpc.__version__}; protobuf {protobuf_version}", flush=True)
    for pattern, minimum in TESTS.items():
        suite = unittest.TestLoader().discover(tests, pattern=pattern)
        result = unittest.TextTestRunner(verbosity=2).run(suite)
        if not result.wasSuccessful() or result.skipped or result.testsRun < minimum:
            print(f"Gate failed: {pattern}; {result.testsRun} run, {len(result.skipped)} skipped.", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
