"""Server boundary tests; provider responses are mocked, no external requests."""
import importlib.util
import io
import json
from pathlib import Path
from threading import Thread
import unittest
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

spec = importlib.util.spec_from_file_location("serve_music", Path(__file__).resolve().parents[1] / "scripts/serve_music.py")
music = importlib.util.module_from_spec(spec)
spec.loader.exec_module(music)


class MusicSearchTests(unittest.TestCase):
    def test_missing_key_and_empty_query_make_no_provider_request(self):
        def forbidden(*_args, **_kwargs):
            self.fail("No provider request was authorized")
        with self.assertRaises(PermissionError):
            music.search_youtube("music", "", opener=forbidden)
        with self.assertRaises(ValueError):
            music.search_youtube("  ", "test-only-key", opener=forbidden)

    def test_official_endpoint_and_minimal_metadata_only(self):
        calls = []
        def opener(request, timeout):
            calls.append((request, timeout))
            return io.BytesIO(json.dumps({"items": [{"id": {"videoId": "abcdefghijk"}, "snippet": {"title": "Test", "channelTitle": "Artist", "secret": "drop"}}, {"id": {"channelId": "not-video"}}]}).encode())
        result = music.search_youtube("ambient", "test-only-key", 200, opener)
        request, timeout = calls[0]
        self.assertEqual(urlsplit(request.full_url).netloc, "www.googleapis.com")
        params = parse_qs(urlsplit(request.full_url).query)
        self.assertEqual(params["maxResults"], ["20"])
        self.assertEqual(params["videoEmbeddable"], ["true"])
        self.assertEqual(timeout, 8)
        self.assertEqual(len(result["items"]), 1)
        self.assertNotIn("test-only-key", json.dumps(result))
        self.assertNotIn("secret", json.dumps(result))

    def test_upstream_errors_cannot_echo_a_server_key(self):
        def opener(*_args, **_kwargs):
            raise HTTPError("https://example.invalid/?key=test-only-key", 403, "test-only-key", {}, None)
        with self.assertRaises(RuntimeError) as caught:
            music.search_youtube("ambient", "test-only-key", opener=opener)
        self.assertNotIn("test-only-key", str(caught.exception))

    def test_malformed_upstream_shapes_are_sanitized_provider_failures(self):
        samples = [None, [], {"items": None}, {"items": [None]},
                   {"items": [{"id": None}]}, {"items": [{"snippet": None}]},
                   {"items": [{"id": {"videoId": 123}}]},
                   {"items": [{"snippet": {"title": {"private": "test-only-key"}}}]}]
        for payload in samples:
            with self.subTest(payload=payload):
                def opener(*_args, **_kwargs):
                    return io.BytesIO(json.dumps(payload).encode())
                with self.assertRaises(RuntimeError) as caught:
                    music.search_youtube("ambient", "test-only-key", opener=opener)
                self.assertNotIn("test-only-key", str(caught.exception))

    def test_rebound_host_is_rejected_before_keyed_search_or_static_content(self):
        def forbidden(*_args, **_kwargs):
            self.fail("A rebound Host must not use the server's API quota")
        server = music.make_server(0, key="test-only-key", opener=forbidden)
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            for method, path in [("GET", "/"), ("HEAD", "/"), ("GET", "/api/music/youtube/search?q=ambient")]:
                request = Request(base + path, method=method, headers={"Host": "attacker.invalid", "Origin": "http://attacker.invalid", "Sec-Fetch-Site": "same-origin"})
                with self.assertRaises(HTTPError) as caught:
                    urlopen(request, timeout=3)
                self.assertEqual(caught.exception.code, 403)
            self.assertEqual(len(server.search_times), 0)
        finally:
            server.shutdown()
            server.server_close()

    def test_invalid_provider_json_returns_502_and_server_stays_available(self):
        def opener(*_args, **_kwargs):
            return io.BytesIO(b'{"items":null}')
        server = music.make_server(0, key="test-only-key", opener=opener)
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            with self.assertRaises(HTTPError) as caught:
                urlopen(base + "/api/music/youtube/search?q=ambient", timeout=3)
            self.assertEqual(caught.exception.code, 502)
            self.assertNotIn("test-only-key", caught.exception.read().decode())
            with urlopen(base + "/", timeout=3) as response:
                self.assertEqual(response.status, 200)
                response.read()
        finally:
            server.shutdown()
            server.server_close()

    def test_local_endpoint_and_cross_site_boundary(self):
        server = music.make_server(0)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            with self.assertRaises(HTTPError) as caught:
                urlopen(base + "/api/music/youtube/search?q=ambient", timeout=3)
            self.assertEqual(caught.exception.code, 503)
            self.assertIn("not connected", caught.exception.read().decode())
            with self.assertRaises(HTTPError) as caught:
                urlopen(Request(base + "/api/music/youtube/search?q=x", headers={"Origin": "https://elsewhere.invalid"}), timeout=3)
            self.assertEqual(caught.exception.code, 403)
            with self.assertRaises(HTTPError) as caught:
                urlopen(base + "/.git/config", timeout=3)
            self.assertEqual(caught.exception.code, 403)
            with self.assertRaises(HTTPError) as caught:
                urlopen(Request(base + "/.git/config", method="HEAD"), timeout=3)
            self.assertEqual(caught.exception.code, 403)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
