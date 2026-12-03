#!/usr/bin/env python3
"""Guard the intended public/private network boundary for Vivo Lens."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]


class RemoteExposureTests(unittest.TestCase):
    def test_backend_is_internal_and_only_caddy_publishes_http(self):
        compose = (ROOT / "services/vivo/compose.remote.yaml").read_text(encoding="utf-8")
        remote, proxy = compose.split("\n  https:\n", 1)
        self.assertIn('    expose:\n      - "8768"', remote)
        self.assertNotIn("\n    ports:", remote)
        self.assertIn('      - "80:80"', proxy)
        self.assertIn('      - "443:443"', proxy)
        self.assertNotIn("2375", compose)
        self.assertNotIn("/var/run/docker.sock", compose)

    def test_backend_tls_is_verified_by_caddy(self):
        caddy = (ROOT / "services/vivo/Caddyfile.remote").read_text(encoding="utf-8")
        self.assertIn("tls_trust_pool file /run/secrets/vivo_backend_ca", caddy)
        self.assertIn("tls_server_name vivo-remote", caddy)
        self.assertNotIn("tls_insecure_skip_verify", caddy)

    def test_development_preview_is_loopback_only(self):
        preview = (ROOT / "scripts/public-preview.mjs").read_text(encoding="utf-8")
        self.assertIn("server.listen(Number(process.env.MATUMBO_PREVIEW_PORT??8081),'127.0.0.1'", preview)
        self.assertNotIn("server.listen(Number(process.env.MATUMBO_PREVIEW_PORT??8081),'0.0.0.0'", preview)

    def test_remote_env_example_keeps_owner_and_provider_secrets_empty(self):
        example = (ROOT / "services/vivo/docs/REMOTE-DEPLOYMENT.env.example").read_text(encoding="utf-8")
        newline = chr(10)
        self.assertIn("VIVO_OWNER_TOKEN=" + newline, example)
        self.assertIn("OPENAI_API_KEY=" + newline, example)
        self.assertIn("VIVO_BACKEND_KEY_FILE=" + newline, example)
        self.assertNotIn("/secure/secret-store", example)

    def test_owner_credentials_are_not_authorized_to_leave_owner_pc(self):
        doc = (ROOT / "services/vivo/docs/REMOTE-DEPLOYMENT.md").read_text(encoding="utf-8")
        self.assertIn("remain on Tumbo's PC only", doc)
        self.assertIn("must not be copied to a remote host", doc)
        self.assertIn("Certificate-transparency logs", doc)
        self.assertIn("never rely on an obscure or unlisted name", doc)


if __name__ == "__main__":
    unittest.main()
