"""Optional OpenSSL CLI adapter for offline/provider-compatibility tests.

Production code uses cryptography's native ML-KEM-768 and ML-DSA-65 APIs
(cryptography>=50 in this repository). This adapter allows the same contract
tests to run on a workstation that has OpenSSL 3.5+ but an older Python
cryptography wheel. It is not a key-custody service.
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization

from .production_crypto import CryptoError


def _run(openssl: str, args: list[str], *, timeout: float = 15.0) -> bytes:
    try:
        result = subprocess.run(
            [openssl, *args],
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise CryptoError("OpenSSL provider operation failed") from None
    if result.returncode != 0:
        raise CryptoError("OpenSSL provider operation failed")
    return result.stdout


def _write(path: Path, value: bytes, *, private: bool = False) -> None:
    path.write_bytes(value)
    if private:
        path.chmod(0o600)


class OpenSSLMLKEM768PublicKey:
    def __init__(self, pem: bytes, openssl: str):
        self._pem = pem
        self._openssl = openssl

    def public_bytes_raw(self) -> bytes:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "recipient-public.pem"
            _write(path, self._pem)
            der = _run(
                self._openssl,
                ["pkey", "-pubin", "-in", str(path), "-pubout", "-outform", "DER"],
            )
        if len(der) < 1184:
            raise CryptoError("invalid OpenSSL ML-KEM-768 public key")
        raw = der[-1184:]
        if len(raw) != 1184:
            raise CryptoError("invalid OpenSSL ML-KEM-768 public key")
        return raw

    def encapsulate(self) -> tuple[bytes, bytes]:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            public = root / "recipient-public.pem"
            ciphertext = root / "kem-ciphertext.bin"
            secret = root / "shared-secret.bin"
            _write(public, self._pem)
            _run(
                self._openssl,
                [
                    "pkeyutl",
                    "-encap",
                    "-pubin",
                    "-inkey",
                    str(public),
                    "-out",
                    str(ciphertext),
                    "-secret",
                    str(secret),
                ],
            )
            shared_secret = secret.read_bytes()
            kem_ciphertext = ciphertext.read_bytes()
        if len(shared_secret) != 32 or len(kem_ciphertext) != 1088:
            raise CryptoError("OpenSSL returned invalid ML-KEM-768 output")
        return shared_secret, kem_ciphertext


class OpenSSLMLKEM768PrivateKey:
    def __init__(self, pem: bytes, openssl: str):
        self._pem = pem
        self._openssl = openssl

    def public_key(self) -> OpenSSLMLKEM768PublicKey:
        with tempfile.TemporaryDirectory() as directory:
            private = Path(directory) / "recipient-private.pem"
            public = Path(directory) / "recipient-public.pem"
            _write(private, self._pem, private=True)
            _run(
                self._openssl,
                ["pkey", "-in", str(private), "-pubout", "-out", str(public)],
            )
            public_pem = public.read_bytes()
        return OpenSSLMLKEM768PublicKey(public_pem, self._openssl)

    def decapsulate(self, ciphertext: bytes) -> bytes:
        if type(ciphertext) is not bytes or len(ciphertext) != 1088:
            raise CryptoError("invalid ML-KEM-768 ciphertext")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            private = root / "recipient-private.pem"
            kem_ciphertext = root / "kem-ciphertext.bin"
            _write(private, self._pem, private=True)
            kem_ciphertext.write_bytes(ciphertext)
            shared_secret = _run(
                self._openssl,
                [
                    "pkeyutl",
                    "-decap",
                    "-inkey",
                    str(private),
                    "-in",
                    str(kem_ciphertext),
                ],
            )
        if len(shared_secret) != 32:
            raise CryptoError("OpenSSL returned invalid ML-KEM-768 secret")
        return shared_secret


class OpenSSLMLDSA65PublicKey:
    def __init__(self, pem: bytes, openssl: str):
        self._pem = pem
        self._openssl = openssl

    def public_bytes(self, encoding: Any, format: Any) -> bytes:
        if (
            encoding is not serialization.Encoding.DER
            or format is not serialization.PublicFormat.SubjectPublicKeyInfo
        ):
            raise ValueError("OpenSSL test adapter exports DER SubjectPublicKeyInfo only")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "signing-public.pem"
            _write(path, self._pem)
            return _run(
                self._openssl,
                ["pkey", "-pubin", "-in", str(path), "-pubout", "-outform", "DER"],
            )

    def verify(self, signature: bytes, data: bytes, context: bytes | None = None) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            public = root / "signing-public.pem"
            message = root / "message.bin"
            sig = root / "signature.bin"
            _write(public, self._pem)
            message.write_bytes(data)
            sig.write_bytes(signature)
            args = [
                "pkeyutl",
                "-verify",
                "-pubin",
                "-inkey",
                str(public),
                "-in",
                str(message),
                "-sigfile",
                str(sig),
            ]
            if context is not None:
                try:
                    context_text = context.decode("ascii")
                except UnicodeError:
                    raise ValueError("OpenSSL CLI test adapter requires ASCII context") from None
                args.extend(["-pkeyopt", "context-string:" + context_text])
            try:
                _run(self._openssl, args)
            except CryptoError:
                raise InvalidSignature from None


class OpenSSLMLDSA65PrivateKey:
    def __init__(self, pem: bytes, openssl: str):
        self._pem = pem
        self._openssl = openssl

    def public_key(self) -> OpenSSLMLDSA65PublicKey:
        with tempfile.TemporaryDirectory() as directory:
            private = Path(directory) / "signing-private.pem"
            public = Path(directory) / "signing-public.pem"
            _write(private, self._pem, private=True)
            _run(
                self._openssl,
                ["pkey", "-in", str(private), "-pubout", "-out", str(public)],
            )
            public_pem = public.read_bytes()
        return OpenSSLMLDSA65PublicKey(public_pem, self._openssl)

    def sign(self, data: bytes, context: bytes | None = None) -> bytes:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            private = root / "signing-private.pem"
            message = root / "message.bin"
            signature = root / "signature.bin"
            _write(private, self._pem, private=True)
            message.write_bytes(data)
            args = [
                "pkeyutl",
                "-sign",
                "-inkey",
                str(private),
                "-in",
                str(message),
                "-out",
                str(signature),
            ]
            if context is not None:
                try:
                    context_text = context.decode("ascii")
                except UnicodeError:
                    raise ValueError("OpenSSL CLI test adapter requires ASCII context") from None
                args.extend(["-pkeyopt", "context-string:" + context_text])
            _run(self._openssl, args)
            return signature.read_bytes()


class OpenSSLCLIProvider:
    """Generate temporary ML-KEM-768 and ML-DSA-65 key objects via OpenSSL 3.5+."""

    def __init__(self, openssl: str | None = None):
        self.openssl = openssl or shutil.which("openssl")
        if not self.openssl:
            raise CryptoError("OpenSSL executable is unavailable")
        kem = _run(self.openssl, ["list", "-kem-algorithms"])
        signatures = _run(self.openssl, ["list", "-signature-algorithms"])
        if b"ML-KEM-768" not in kem or b"ML-DSA-65" not in signatures:
            raise CryptoError("OpenSSL 3.5+ ML-KEM-768 and ML-DSA-65 are required")

    def generate_mlkem768_keypair(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            private = root / "recipient-private.pem"
            public = root / "recipient-public.pem"
            _run(
                self.openssl,
                ["genpkey", "-algorithm", "ML-KEM-768", "-out", str(private)],
            )
            private.chmod(0o600)
            _run(
                self.openssl,
                ["pkey", "-in", str(private), "-pubout", "-out", str(public)],
            )
            private_pem, public_pem = private.read_bytes(), public.read_bytes()
        return (
            OpenSSLMLKEM768PrivateKey(private_pem, self.openssl),
            OpenSSLMLKEM768PublicKey(public_pem, self.openssl),
        )

    def generate_mldsa65_private_key(self):
        with tempfile.TemporaryDirectory() as directory:
            private = Path(directory) / "signing-private.pem"
            _run(
                self.openssl,
                ["genpkey", "-algorithm", "ML-DSA-65", "-out", str(private)],
            )
            private.chmod(0o600)
            private_pem = private.read_bytes()
        return OpenSSLMLDSA65PrivateKey(private_pem, self.openssl)
