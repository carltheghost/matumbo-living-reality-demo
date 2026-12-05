"""Real loopback HTTP, native crypto, database and restart acceptance tests."""
import base64
import copy
import hashlib
import http.client
import json
from pathlib import Path
import secrets
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from serve_music import make_server, ROOT
from music_space_authority import MusicSpaceAuthority, SpaceError, encoded, MAX_PLAINTEXT_BYTES

IDENTITY = {"objectId": "obj_" + "1" * 32, "lineageId": "lin_" + "2" * 32}
OTHER = {"objectId": "obj_" + "3" * 32, "lineageId": "lin_" + "4" * 32}
PREFIX = "/api/music/spaces"


class MusicSpaceAcceptance(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="matumbo-authority-test-")
        self.server = make_server(0, state_dir=self.temp.name)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": .01}, daemon=True)
        self.thread.start()
        self.authority = self.server.music_authority
        self.owner = self.claim(self.authority.mint_owner_ticket())
        self.request("POST", "/register", IDENTITY, cookie=self.owner, expected=200)

    def tearDown(self):
        self.server.shutdown()
        self.thread.join()
        self.server.server_close()
        self.server.music_authority.close()
        self.temp.cleanup()

    def request(self, method, path, body=None, *, cookie=None, expected=200, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        origin = "http://127.0.0.1:" + str(self.server.server_port)
        request_headers = {"Origin": origin, "X-MaTumbo-Request": "1", "Content-Type": "application/json"}
        if cookie:
            request_headers["Cookie"] = cookie
        if headers:
            request_headers.update(headers)
        connection.request(method, PREFIX + path, None if body is None else encoded(body), request_headers)
        response = connection.getresponse()
        raw = response.read()
        self.assertEqual(response.status, expected, raw[:250])
        self.assertEqual(response.getheader("Cache-Control"), "no-store")
        data, response_headers = json.loads(raw), dict(response.getheaders())
        connection.close()
        return data, response_headers

    def claim(self, ticket, expected=200):
        data, headers = self.request("POST", "/session", {"ticket": ticket}, expected=expected)
        if expected != 200:
            return data
        cookie = headers["Set-Cookie"]
        for flag in ["HttpOnly", "SameSite=Strict", "Path=/api/music/spaces"]:
            self.assertIn(flag, cookie)
        return cookie.split(";", 1)[0]

    def read(self, cookie=None, identity=IDENTITY, expected=200):
        return self.request("GET", "/" + identity["objectId"], cookie=cookie or self.owner, expected=expected)[0]

    def command(self, operation, payload, *, cookie=None, expected=200, command=None):
        if command is None:
            command = {"commandId": secrets.token_hex(16), "expectedRevision": self.read()["revision"],
                       "operation": operation, "payload": payload}
        result = self.request("POST", "/" + IDENTITY["objectId"] + "/command", command,
                              cookie=cookie or self.owner, expected=expected)[0]
        return result, command

    def share(self, char="a", entries=None):
        self.command("playlist.share", {"id": "playlist_" + char * 32, "name": "References", "entries": entries or []})

    def invite(self):
        self.share()
        receipt, _ = self.command("grant.create", {"label": "Local listener", "expiresInSeconds": 3600})
        return self.claim(receipt["result"]["invitation"]), receipt["result"]

    def test_private_studio_guest_whitelist_and_direct_permission_enforcement(self):
        self.command("studio.write", {"text": "PRIVATE studio marker"})
        guest, grant = self.invite()
        view = self.read(guest)
        self.assertEqual(view["role"], "listener")
        for field in ["studio", "grants", "relic"]:
            self.assertNotIn(field, view)
        self.command("studio.write", {"text": "forged"}, cookie=guest, expected=403)
        self.request("POST", "/register", OTHER, cookie=guest, expected=403)
        self.read(guest, OTHER, expected=403)
        self.assertEqual(self.read()["studio"]["text"], "PRIVATE studio marker")

    def test_revoke_survives_restart_and_playlist_switch_never_resurrects_grant(self):
        guest, grant = self.invite()
        self.share("b")
        self.read(guest, expected=403)
        self.share("a")
        self.read(guest, expected=403)
        self.claim(grant["invitation"], expected=403)
        receipt, _ = self.command("grant.create", {"label": "Revoked", "expiresInSeconds": 3600})
        invited = receipt["result"]
        self.command("grant.revoke", {"grantId": invited["grantId"]})
        self.authority.close()
        self.authority = self.server.music_authority = MusicSpaceAuthority(self.temp.name)
        self.claim(invited["invitation"], expected=403)
        self.owner = self.claim(self.authority.mint_owner_ticket())
        self.assertFalse(self.read()["grants"][-1]["active"])

    def test_ticket_replay_cross_origin_and_client_supplied_role_are_denied(self):
        ticket = self.authority.mint_owner_ticket()
        self.claim(ticket)
        self.claim(ticket, expected=401)
        self.request("POST", "/session", {"ticket": "invalid", "role": "owner"}, expected=400)
        self.request("POST", "/register", OTHER, cookie=self.owner, headers={"Origin": "https://outside.example"}, expected=403)
        self.request("POST", "/register", OTHER, cookie=self.owner, headers={"Host": "outside.example"}, expected=403)
        self.request("POST", "/register", OTHER, cookie=self.owner, headers={"X-MaTumbo-Request": ""}, expected=403)

    def test_idempotent_receipt_conflicts_and_stale_commands(self):
        accepted, command = self.command("studio.write", {"text": "one"})
        repeated, _ = self.command(None, None, command=command)
        self.assertEqual(repeated, accepted)
        changed = copy.deepcopy(command)
        changed["payload"]["text"] = "two"
        self.command(None, None, command=changed, expected=409)
        changed["commandId"] = secrets.token_hex(16)
        self.command(None, None, command=changed, expected=409)
        self.assertEqual(self.read()["revision"], 1)

    def test_real_signature_tamper_rejection_and_immutable_core(self):
        self.command("studio.write", {"text": "sealed original"})
        self.command("relic.seal", {"name": "A local moment"})
        relic = self.read()["relic"]
        endpoint = "/" + IDENTITY["objectId"] + "/verify"
        verified = self.request("POST", endpoint, relic, cookie=self.owner)[0]
        self.assertTrue(verified["valid"])
        self.assertEqual(verified["algorithm"], "ML-DSA-65")
        altered = copy.deepcopy(relic)
        payload = json.loads(base64.b64decode(altered["payload"]))
        payload["studio"]["text"] = "changed"
        altered["payload"] = base64.b64encode(encoded(payload)).decode()
        self.request("POST", endpoint, altered, cookie=self.owner, expected=422)
        altered = {**relic, "keyId": "untrusted-key"}
        self.request("POST", endpoint, altered, cookie=self.owner, expected=422)
        self.command("studio.write", {"text": "living edit"})
        self.assertEqual(self.read()["relic"], relic)
        self.command("relic.seal", {"name": "replace core"}, expected=409)
        guest, _ = self.invite()
        self.request("POST", endpoint, relic, cookie=guest, expected=403)

    def test_ciphertext_and_keyed_command_fingerprint_hide_private_plaintext(self):
        marker = "small private phrase"
        _, command = self.command("studio.write", {"text": marker})
        raw = Path(self.temp.name, "music-spaces.sqlite3").read_bytes()
        self.assertNotIn(marker.encode(), raw)
        fingerprint = self.authority.db.execute("SELECT body_hash FROM commands").fetchone()[0]
        self.assertNotEqual(fingerprint, hashlib.sha256(encoded(command)).hexdigest())
        before = self.read()
        with self.assertRaises(SpaceError) as caught:
            self.authority._encrypt({"tooLarge": "x" * MAX_PLAINTEXT_BYTES}, b"test")
        self.assertEqual(caught.exception.status, 413)
        self.assertEqual(self.read(), before)

    def test_large_valid_snapshot_survives_native_verify_and_restart(self):
        entries = [{"id": "track_" + "x" * 74, "title": "\U0001f3b5" * 240, "provider": "youtube",
                    "url": "https://www.youtube.com/watch?v=" + "x" * 930} for _ in range(100)]
        self.share(entries=entries)
        self.command("studio.write", {"text": "\U0001f3b5" * 8000})
        self.command("relic.seal", {"name": "Large Unicode snapshot"})
        relic = self.read()["relic"]
        self.authority.close()
        self.authority = self.server.music_authority = MusicSpaceAuthority(self.temp.name)
        self.owner = self.claim(self.authority.mint_owner_ticket())
        self.assertEqual(self.read()["relic"], relic)
        self.request("POST", "/" + IDENTITY["objectId"] + "/verify", relic, cookie=self.owner)

    def test_malformed_providers_urls_and_unknown_operations_do_not_commit(self):
        for provider in [[], {}, None, 4]:
            self.command("playlist.share", {"id": "playlist_" + "a" * 32, "name": "Bad", "entries": [{"id": "track", "title": "Title", "provider": provider}]}, expected=400)
        for url in ["https://www.youtube.com:bad/watch?v=x", "https://[broken", "https://example.com/private.mp3"]:
            self.command("playlist.share", {"id": "playlist_" + "a" * 32, "name": "Bad", "entries": [{"id": "track", "title": "Title", "provider": "youtube", "url": url}]}, expected=400)
        self.command("state.import", {"grants": [{"active": True}]}, expected=400)
        self.assertEqual(self.read()["revision"], 0)

    def test_storage_tamper_fails_closed_and_missing_key_does_not_regenerate(self):
        self.command("studio.write", {"text": "Never reset"})
        self.authority.db.execute("UPDATE objects SET revision=revision+1")
        self.read(expected=503)
        self.authority.close()
        with self.assertRaises(SpaceError):
            MusicSpaceAuthority(self.temp.name)
        key = Path(self.temp.name, "storage.key")
        saved = key.read_bytes()
        key.unlink()
        with self.assertRaises(RuntimeError):
            MusicSpaceAuthority(self.temp.name)
        self.assertFalse(key.exists())
        key.write_bytes(saved)

    def test_expiry_is_checked_on_existing_session_and_session_memory_is_bounded(self):
        guest, grant = self.invite()
        now = self.authority.clock()
        self.authority.clock = lambda: now + 3601
        self.read(guest, expected=403)
        self.claim(grant["invitation"], expected=403)
        self.authority.sessions = {str(i): {"role": "owner", "expiresAt": now + 5000} for i in range(128)}
        self.claim(self.authority.mint_owner_ticket(), expected=429)
        self.authority.clock = lambda: now + 6000
        self.claim(self.authority.mint_owner_ticket())
        self.assertEqual(len(self.authority.sessions), 1)

    def test_authority_cannot_be_created_inside_static_document_root(self):
        with self.assertRaises(ValueError):
            make_server(0, state_dir=ROOT / "forbidden-authority")
        self.assertFalse((ROOT / "forbidden-authority").exists())


if __name__ == "__main__":
    unittest.main()
