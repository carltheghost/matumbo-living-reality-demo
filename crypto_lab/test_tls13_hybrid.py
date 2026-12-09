"""Live loopback TLS 1.3 hybrid-group acceptance using OpenSSL 3.5+.

The server is configured with only X25519MLKEM768. A classical-only offer
must fail rather than silently falling back to X25519.
"""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

from crypto_lab.production_crypto import (
    TLS_HYBRID_GROUP,
    TLS_VERSION,
    SuiteNegotiationError,
    validate_tls13_hybrid_metadata,
)


class TLS13HybridGroupTests(unittest.TestCase):
    @classmethod
    def _unavailable(cls, message):
        if os.environ.get("MATUMBO_REQUIRE_HYBRID_TLS") == "1":
            raise RuntimeError(message)
        raise unittest.SkipTest(message)

    @classmethod
    def setUpClass(cls):
        cls.openssl = shutil.which("openssl")
        if not cls.openssl:
            cls._unavailable("OpenSSL executable is unavailable")
        groups = subprocess.run(
            [cls.openssl, "list", "-tls-groups"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        if groups.returncode != 0 or TLS_HYBRID_GROUP not in groups.stdout:
            cls._unavailable(
                "system OpenSSL does not provide the X25519MLKEM768 TLS group"
            )
        cls.temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.cert = cls.root / "cert.pem"
        cls.key = cls.root / "key.pem"
        generated = subprocess.run(
            [
                cls.openssl,
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-keyout",
                str(cls.key),
                "-out",
                str(cls.cert),
                "-subj",
                "/CN=localhost",
                "-days",
                "1",
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if generated.returncode != 0:
            raise RuntimeError("OpenSSL could not create a loopback test certificate")

    def _handshake(self, client_groups: str):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        server_log = self.root / f"server-{client_groups.replace(':', '_')}.log"
        with server_log.open("wb") as log:
            server = subprocess.Popen(
                [
                    self.openssl,
                    "s_server",
                    "-accept",
                    f"127.0.0.1:{port}",
                    "-cert",
                    str(self.cert),
                    "-key",
                    str(self.key),
                    "-tls1_3",
                    "-groups",
                    TLS_HYBRID_GROUP,
                    "-www",
                    "-quiet",
                ],
                stdout=log,
                stderr=subprocess.STDOUT,
            )
            try:
                time.sleep(0.2)
                client = subprocess.run(
                    [
                        self.openssl,
                        "s_client",
                        "-connect",
                        f"127.0.0.1:{port}",
                        "-tls1_3",
                        "-groups",
                        client_groups,
                        "-brief",
                        "-CAfile",
                        str(self.cert),
                        "-verify_return_error",
                        "-verify_hostname",
                        "localhost",
                        "-servername",
                        "localhost",
                        "-msg",
                        "-no_ign_eof",
                    ],
                    input="GET / HTTP/1.0\r\n\r\n",
                    capture_output=True,
                    text=True,
                    timeout=8,
                )
                return client.returncode, client.stdout + client.stderr
            finally:
                server.terminate()
                try:
                    server.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=2)

    def test_tls13_negotiates_exact_hybrid_group(self):
        returncode, output = self._handshake(TLS_HYBRID_GROUP)
        self.assertEqual(returncode, 0, output)
        self.assertIn("Protocol version: TLSv1.3", output)
        self.assertIn("Verification: OK", output)
        self.assertIn(f"Negotiated TLS1.3 group: {TLS_HYBRID_GROUP}", output)
        validate_tls13_hybrid_metadata(TLS_VERSION, TLS_HYBRID_GROUP)

    def test_classical_only_offer_cannot_downgrade(self):
        returncode, output = self._handshake("X25519")
        self.assertNotEqual(returncode, 0, output)
        self.assertIn("fatal handshake_failure", output)
        self.assertNotIn("Negotiated TLS1.3 group: X25519", output)
        with self.assertRaises(SuiteNegotiationError):
            validate_tls13_hybrid_metadata(TLS_VERSION, "X25519")


if __name__ == "__main__":
    unittest.main()
