#!/usr/bin/env python3
"""Local maTumbo server with optional official YouTube metadata search.

Run: python scripts/serve_music.py --port 8080
Search stays disabled unless YOU set YOUTUBE_API_KEY in this process environment.
No browser keys, scraped endpoints, playback proxies, downloads or media cache.
"""
from collections import deque
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie
from pathlib import Path
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit, unquote
from urllib.request import Request, urlopen
import argparse
import json
import os
import re
import time
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def search_youtube(query, key, limit=8, opener=urlopen):
    """Only the documented official search endpoint; caller cannot choose a host."""
    query = str(query).strip()[:240]
    if not query:
        raise ValueError("Type a music search first.")
    if not key:
        raise PermissionError("Search is not connected. Set YOUTUBE_API_KEY on this local server, or use the YouTube search link.")
    count = max(1, min(20, int(limit)))
    params = urlencode({"part": "snippet", "type": "video", "videoEmbeddable": "true",
                        "q": query, "maxResults": count, "key": key,
                        "fields": "items(id/videoId,snippet/title,snippet/channelTitle)"})
    request = Request("https://www.googleapis.com/youtube/v3/search?" + params,
                      headers={"Accept": "application/json"})
    try:
        with opener(request, timeout=8) as response:
            raw = response.read(1_000_001)
        if len(raw) > 1_000_000:
            raise RuntimeError("YouTube search response was too large.")
        payload = json.loads(raw)
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError, UnicodeDecodeError):
        # Never echo an upstream URL/error body: it can include the server key.
        raise RuntimeError("YouTube search is unavailable. Check the server key, API permission, quota and network.") from None
    malformed = "YouTube returned invalid search metadata. Try again later."
    if not isinstance(payload, dict) or not isinstance(payload.get("items", []), list):
        raise RuntimeError(malformed)
    items = []
    for item in payload.get("items", [])[:count]:
        if not isinstance(item, dict) or not isinstance(item.get("id", {}), dict) or not isinstance(item.get("snippet", {}), dict):
            raise RuntimeError(malformed)
        video_id = item.get("id", {}).get("videoId", "")
        snippet = item.get("snippet", {})
        title, channel = snippet.get("title", "YouTube video"), snippet.get("channelTitle", "")
        if not all(isinstance(value, str) for value in (video_id, title, channel)):
            raise RuntimeError(malformed)
        if not VIDEO_ID.fullmatch(video_id):
            continue
        items.append({"id": {"videoId": video_id}, "snippet": {
            "title": title[:240], "channelTitle": channel[:240]}})
    return {"items": items}


class MusicHandler(SimpleHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass  # Do not persist user searches in HTTP request logs.

    def send_json(self, status, payload, headers=None):
        encoded = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(encoded)

    def require_local_host(self):
        if self.headers.get("Host", "") not in self.server.allowed_hosts:
            self.send_json(403, {"error": "Use this server's local loopback address."})
            return False
        return True

    def send_head(self):
        # SimpleHTTPRequestHandler uses this for both GET and HEAD.
        if not self.require_local_host():
            return None
        route = urlsplit(self.path)
        path = Path(self.translate_path(route.path)).resolve()
        if not path.is_relative_to(ROOT) or any(part.startswith(".") for part in Path(unquote(route.path)).parts):
            self.send_error(403)
            return None
        return super().send_head()

    def do_GET(self):
        if not self.require_local_host():
            return
        route = urlsplit(self.path)
        if route.path.startswith("/api/music/spaces"):
            self.handle_space_request(route.path)
            return
        if route.path == "/api/music/youtube/search":
            expected_origin = "http://" + self.headers.get("Host", "")
            if self.headers.get("Sec-Fetch-Site") == "cross-site" or self.headers.get("Origin", expected_origin) != expected_origin:
                self.send_json(403, {"error": "Search must originate from this local maTumbo page."})
                return
            with self.server.search_lock:
                now = time.monotonic()
                while self.server.search_times and self.server.search_times[0] <= now - 60:
                    self.server.search_times.popleft()
                if len(self.server.search_times) >= 12:
                    self.send_json(429, {"error": "Wait a moment before searching again."})
                    return
                self.server.search_times.append(now)
            values = parse_qs(route.query)
            try:
                result = search_youtube(values.get("q", [""])[0], self.server.youtube_key,
                                        values.get("maxResults", [8])[0], opener=self.server.youtube_opener)
                self.send_json(200, result)
            except PermissionError as error:
                self.send_json(503, {"error": str(error)})
            except (ValueError, TypeError):
                self.send_json(400, {"error": "Use a valid music search and result limit."})
            except RuntimeError as error:
                self.send_json(502, {"error": str(error)})
            return
        super().do_GET()

    def do_POST(self):
        if not self.require_local_host():
            return
        route = urlsplit(self.path)
        if not route.path.startswith("/api/music/spaces"):
            self.send_json(404, {"error": "Unknown local operation."})
            return
        self.handle_space_request(route.path)

    def handle_space_request(self, path):
        authority = self.server.music_authority
        if authority is None:
            self.send_json(503, {"code": "interior_unavailable", "error": "Start the local Music launcher to use protected interiors."})
            return
        expected_origin = "http://" + self.headers.get("Host", "")
        if (self.headers.get("Sec-Fetch-Site") == "cross-site"
                or self.headers.get("Origin", expected_origin) != expected_origin):
            self.send_json(403, {"error": "Use this local maTumbo page."})
            return
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
            session = cookie["matumbo_music_session"].value if "matumbo_music_session" in cookie else None
        except Exception:
            session = None
        body = None
        if self.command == "POST":
            lengths = self.headers.get_all("Content-Length", [])
            if (self.headers.get("Origin") != expected_origin or self.headers.get("X-MaTumbo-Request") != "1"
                    or self.headers.get_content_type() != "application/json"):
                self.send_json(403, {"error": "This action requires the local page's explicit request."})
                return
            if self.headers.get("Transfer-Encoding") or len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,7}", lengths[0]):
                self.close_connection = True
                self.send_json(400, {"error": "Use a bounded JSON body with one content length."})
                return
            length = int(lengths[0])
            if length > 1_000_000:
                self.close_connection = True
                self.send_json(413, {"error": "The local Music request is too large."})
                return
            self.connection.settimeout(5)
            try:
                raw = self.rfile.read(length)
                if len(raw) != length:
                    raise ValueError("Incomplete body")
                body = json.loads(raw, parse_constant=lambda _: (_ for _ in ()).throw(ValueError("Nonfinite JSON")))
            except (ValueError, UnicodeError, TimeoutError):
                self.send_json(400, {"error": "Use a complete valid JSON request."})
                return
        from music_space_authority import SpaceError, exact
        try:
            if path == "/api/music/spaces/session":
                if self.command == "GET":
                    self.send_json(200, authority.status(session))
                    return
                exact(body, {"ticket"}, {"ticket"})
                token, actor = authority.claim(body["ticket"])
                self.send_json(200, {"session": actor}, {"Set-Cookie":
                    "matumbo_music_session=" + token + "; HttpOnly; SameSite=Strict; Path=/api/music/spaces; Max-Age=43200"})
                return
            if path == "/api/music/spaces/register" and self.command == "POST":
                self.send_json(200, authority.register(session, body))
                return
            match = re.fullmatch(r"/api/music/spaces/(obj_[0-9a-f]{32})(?:/(command|verify))?", path)
            if match:
                object_id, action = match.groups()
                if action is None and self.command == "GET":
                    self.send_json(200, authority.read(session, object_id))
                    return
                if action == "command" and self.command == "POST":
                    self.send_json(200, authority.command(session, object_id, body))
                    return
                if action == "verify" and self.command == "POST":
                    self.send_json(200, authority.verify(session, object_id, body))
                    return
            self.send_json(404, {"error": "Unknown protected Music operation."})
        except SpaceError as error:
            self.send_json(error.status, {"code": error.code, "error": str(error)})
        except Exception:
            # Do not echo keys, local paths, encrypted data, or internal errors.
            self.send_json(500, {"code": "authority_error", "error": "The local Music operation did not complete. Refresh before retrying."})


def make_server(port=8080, *, key="", opener=urlopen, state_dir=None):
    authority = None
    if state_dir is not None:
        directory = Path(state_dir).resolve()
        if directory.is_relative_to(ROOT):
            raise ValueError("Protected Music state must be outside the served project directory.")
        from music_space_authority import MusicSpaceAuthority
        authority = MusicSpaceAuthority(directory)
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(MusicHandler, directory=str(ROOT)))
    server.music_authority = authority
    server.youtube_key = key
    server.youtube_opener = opener
    server.search_times = deque()
    server.search_lock = Lock()
    server.allowed_hosts = {f"127.0.0.1:{server.server_port}", f"localhost:{server.server_port}"}
    if server.server_port == 80:
        server.allowed_hosts.update({"127.0.0.1", "localhost"})
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--state-dir", type=Path, default=Path(os.environ.get("MATUMBO_MUSIC_STATE_DIR", Path.home() / ".matumbo" / "music")))
    parser.add_argument("--open", action="store_true", help="Open this PC's browser with a private one-use owner ticket.")
    args = parser.parse_args()
    server = make_server(args.port, key=os.environ.get("YOUTUBE_API_KEY", ""), state_dir=args.state_dir)
    print(f"maTumbo Music: http://127.0.0.1:{server.server_port}/?feature=music", flush=True)
    print("Official search: " + ("configured; searches use your API quota" if server.youtube_key else "not connected; pasted provider links still work"), flush=True)
    if args.open:
        ticket = server.music_authority.mint_owner_ticket()
        # Never print or log the ticket. The page claims it and clears the fragment.
        opened = webbrowser.open(f"http://127.0.0.1:{server.server_port}/?feature=music#music-ticket={ticket}")
        print("Owner browser opened." if opened else "The browser could not open. Run the launcher on your PC with its browser available.", flush=True)
    else:
        print("Protected interior: run with --open on this PC to open an owner session. No owner ticket is exposed over HTTP.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        server.music_authority.close()
