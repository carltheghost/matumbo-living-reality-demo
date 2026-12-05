"""Real ML-KEM-768 share-transport tests.

The recovered share-lab AAD domain is retained exactly. On supported
cryptography versions the test uses the OpenSSL-backed ML-KEM API. On older
developer machines it uses the test-only OpenSSL 3.5 CLI adapter. Neither path
adds production recipient onboarding, sender authentication, network protocol,
long-term custody or a key-management service.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from hashlib import sha256
from itertools import combinations
import secrets
import unittest

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .omega_shield import Binding, Share, seal, open_sealed, ShieldError
from .openssl_cli_provider import OpenSSLCLIProvider

try:
    from cryptography.hazmat.primitives.asymmetric.mlkem import MLKEM768PrivateKey
    NATIVE_MLKEM_AVAILABLE = True
except ImportError:
    MLKEM768PrivateKey = None
    NATIVE_MLKEM_AVAILABLE = False


DOMAIN = b"maTumbo/OmegaShield/ML-KEM-768/share-lab/v1\x00"
B = Binding("world:lab", "v1", "object:one", "region:evidence", "content:one", 7, 3)


@dataclass(frozen=True, slots=True)
class Transport:
    eid: bytes
    index: int
    recipient: bytes
    kem_ciphertext: bytes
    nonce: bytes
    ciphertext: bytes


def public_bytes(public_key) -> bytes:
    raw = public_key.public_bytes_raw()
    if len(raw) != 1184:
        raise ShieldError("invalid laboratory ML-KEM-768 public key")
    return raw


def aad(packet: Transport, binding: Binding) -> bytes:
    return (
        DOMAIN
        + packet.eid
        + bytes([packet.index])
        + packet.recipient
        + packet.kem_ciphertext
        + sha256(binding.encode()).digest()
    )


def derive(shared: bytes, packet: Transport, binding: Binding) -> bytes:
    if len(shared) != 32:
        raise ShieldError("invalid laboratory ML-KEM-768 shared secret")
    return HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=packet.eid,
        info=sha256(aad(packet, binding)).digest(),
    ).derive(shared)


def generate(root, index):
    if NATIVE_MLKEM_AVAILABLE:
        private = MLKEM768PrivateKey.generate()
        return private, private.public_key()
    provider = OpenSSLCLIProvider()
    return provider.generate_mlkem768_keypair()


def wrap_share(share, public, binding):
    if not isinstance(share, Share):
        raise ShieldError("invalid laboratory share")
    recipient = sha256(public_bytes(public)).digest()
    shared, kem_ciphertext = public.encapsulate()
    if len(kem_ciphertext) != 1088:
        raise ShieldError("invalid laboratory ML-KEM-768 ciphertext")
    packet = Transport(
        share.envelope_id,
        share.index,
        recipient,
        kem_ciphertext,
        secrets.token_bytes(12),
        b"",
    )
    ciphertext = AESGCM(derive(shared, packet, binding)).encrypt(
        packet.nonce, share.data, aad(packet, binding)
    )
    return replace(packet, ciphertext=ciphertext)


def unwrap_share(packet, private, public, binding):
    if (
        len(packet.kem_ciphertext) != 1088
        or packet.recipient != sha256(public_bytes(public)).digest()
        or len(packet.eid) != 32
        or packet.index not in (1, 2, 3)
        or len(packet.nonce) != 12
        or len(packet.ciphertext) != 48
    ):
        raise ShieldError("invalid laboratory transport")
    try:
        shared = private.decapsulate(packet.kem_ciphertext)
        data = AESGCM(derive(shared, packet, binding)).decrypt(
            packet.nonce, packet.ciphertext, aad(packet, binding)
        )
    except (InvalidTag, ValueError):
        raise ShieldError("laboratory transport authentication failed") from None
    return Share(packet.eid, packet.index, data)


class MLKEMTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.keys = [generate(None, index) for index in (1, 2, 3)]

    def setUp(self):
        self.env, self.shares = seal(b"synthetic object contents", B)
        self.packets = [
            wrap_share(share, public, B)
            for share, (_, public) in zip(self.shares, self.keys)
        ]

    def test_distinct_recipients_and_two_of_three_reconstruction(self):
        self.assertEqual(len({packet.recipient for packet in self.packets}), 3)
        for packet in self.packets:
            self.assertEqual(len(packet.kem_ciphertext), 1088)
        recovered = [
            unwrap_share(packet, private, public, B)
            for packet, (private, public) in zip(self.packets, self.keys)
        ]
        self.assertEqual(recovered, list(self.shares))
        for pair in combinations(recovered, 2):
            self.assertEqual(
                open_sealed(self.env, pair, B), b"synthetic object contents"
            )

    def test_wrong_private_key_rejected(self):
        with self.assertRaises(ShieldError):
            unwrap_share(
                self.packets[0],
                self.keys[1][0],
                self.keys[0][1],
                B,
            )

    def test_mutated_kem_ciphertext_rejected(self):
        packet = self.packets[0]
        ciphertext = bytes([packet.kem_ciphertext[0] ^ 1]) + packet.kem_ciphertext[1:]
        with self.assertRaises(ShieldError):
            unwrap_share(
                replace(packet, kem_ciphertext=ciphertext),
                self.keys[0][0],
                self.keys[0][1],
                B,
            )

    def test_wrong_binding_and_tampered_wrapped_share_rejected(self):
        packet = self.packets[0]
        with self.assertRaises(ShieldError):
            unwrap_share(
                packet, self.keys[0][0], self.keys[0][1], replace(B, revision=8)
            )
        changed = packet.ciphertext[:-1] + bytes([packet.ciphertext[-1] ^ 1])
        with self.assertRaises(ShieldError):
            unwrap_share(
                replace(packet, ciphertext=changed),
                self.keys[0][0],
                self.keys[0][1],
                B,
            )


if __name__ == "__main__":
    unittest.main()
