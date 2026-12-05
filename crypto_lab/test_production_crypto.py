"""Production core-crypto acceptance tests; these exercise real OpenSSL-backed PQ primitives."""

from __future__ import annotations

import base64
import hashlib
import json
import unittest

from crypto_lab.openssl_cli_provider import OpenSSLCLIProvider

try:
    from cryptography.hazmat.primitives.asymmetric import mldsa, mlkem
    NATIVE_PQC_AVAILABLE = True
except ImportError:
    NATIVE_PQC_AVAILABLE = False

from crypto_lab.production_crypto import (
    CryptoBinding,
    CryptoError,
    HybridSigningPrivateKeys,
    HybridSigningPublicKeys,
    MAX_PAYLOAD_BYTES,
    PRODUCTION_SUITE_ID,
    SHARE_PACKET_SCHEMA,
    SuiteNegotiationError,
    TLS_HYBRID_GROUP,
    TLS_VERSION,
    decrypt_payload,
    encode_suite_selection_statement,
    encode_versioned_statement,
    encrypt_payload,
    generate_hybrid_signing_keys,
    generate_mlkem768_keypair,
    public_signing_keys,
    select_production_suite,
    sign_versioned_statement,
    unwrap_share,
    validate_tls13_hybrid_metadata,
    verify_versioned_statement,
    wrap_share,
)


BINDING = CryptoBinding(
    "world:lab",
    "v1",
    "obj_0123456789abcdef0123456789abcdef",
    "region:private",
    "content:share",
    7,
    3,
)


class ProductionCryptoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.provider = None if NATIVE_PQC_AVAILABLE else OpenSSLCLIProvider()
        cls.signing_private = generate_hybrid_signing_keys(cls.provider)
        cls.signing_public = public_signing_keys(cls.signing_private)
        cls.recipients = [
            generate_mlkem768_keypair(cls.provider)[0] for _ in range(3)
        ]

    def test_suite_selection_requires_exact_production_suite(self):
        self.assertEqual(
            select_production_suite(["legacy-classical-v1", PRODUCTION_SUITE_ID]),
            PRODUCTION_SUITE_ID,
        )
        with self.assertRaises(SuiteNegotiationError):
            select_production_suite(["legacy-classical-v1"])
        with self.assertRaises(SuiteNegotiationError):
            select_production_suite([])
        with self.assertRaises(SuiteNegotiationError):
            select_production_suite([PRODUCTION_SUITE_ID, PRODUCTION_SUITE_ID])

    def test_suite_selection_is_authenticated_by_both_signature_components(self):
        statement = encode_suite_selection_statement(
            ["legacy-classical-v1", PRODUCTION_SUITE_ID]
        )
        envelope = sign_versioned_statement(statement, self.signing_private)
        self.assertTrue(
            verify_versioned_statement(statement, envelope, self.signing_public)
        )

        parsed = json.loads(envelope)
        parsed["suite"] = "legacy-classical-v1"
        downgraded = json.dumps(
            parsed, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
        with self.assertRaises(CryptoError):
            verify_versioned_statement(statement, downgraded, self.signing_public)

        no_hybrid_offer = json.dumps(
            {
                "schema": "matumbo.signed-statement/v1",
                "version": 1,
                "suite": PRODUCTION_SUITE_ID,
                "payload": {
                    "kind": "suite-selection",
                    "offered_suites": ["legacy-classical-v1"],
                    "selected_suite": "legacy-classical-v1",
                    "tls_version": TLS_VERSION,
                    "tls_group": TLS_HYBRID_GROUP,
                },
            },
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
        with self.assertRaises(SuiteNegotiationError):
            verify_versioned_statement(
                no_hybrid_offer, envelope, self.signing_public
            )

    def test_both_signature_components_are_required(self):
        statement = encode_versioned_statement(
            {"kind": "relic-snapshot", "object_id": BINDING.object_id, "revision": 7}
        )
        envelope = sign_versioned_statement(statement, self.signing_private)
        self.assertTrue(
            verify_versioned_statement(statement, envelope, self.signing_public)
        )

        parsed = json.loads(envelope)
        signature = parsed["signatures"]["mldsa"]
        parsed["signatures"]["mldsa"] = ("A" if signature[0] != "A" else "B") + signature[1:]
        tampered_mldsa = json.dumps(
            parsed, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
        with self.assertRaises(CryptoError):
            verify_versioned_statement(
                statement, tampered_mldsa, self.signing_public
            )

        parsed = json.loads(envelope)
        signature = parsed["signatures"]["classical"]
        parsed["signatures"]["classical"] = ("A" if signature[0] != "A" else "B") + signature[1:]
        tampered_classical = json.dumps(
            parsed, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
        with self.assertRaises(CryptoError):
            verify_versioned_statement(
                statement, tampered_classical, self.signing_public
            )

        with self.assertRaises(CryptoError):
            verify_versioned_statement(
                statement + b" ", envelope, self.signing_public
            )

    def test_payload_aes256_gcm_binds_suite_purpose_and_objectspace_revision(self):
        key = b"K" * 32
        plaintext = b"private ObjectSpace payload"
        envelope = encrypt_payload(
            key, plaintext, BINDING, purpose="object-content"
        )
        self.assertEqual(
            decrypt_payload(
                key, envelope, BINDING, expected_purpose="object-content"
            ),
            plaintext,
        )
        with self.assertRaises(CryptoError):
            decrypt_payload(
                key, envelope, BINDING, expected_purpose="share"
            )
        moved_binding = CryptoBinding(
            BINDING.world,
            BINDING.world_version,
            BINDING.object_id,
            BINDING.region,
            BINDING.content_id,
            BINDING.revision + 1,
            BINDING.source_revision,
        )
        with self.assertRaises(CryptoError):
            decrypt_payload(
                key, envelope, moved_binding, expected_purpose="object-content"
            )
        tampered = bytearray(envelope)
        tampered[-3] ^= 1
        with self.assertRaises(CryptoError):
            decrypt_payload(
                key, bytes(tampered), BINDING, expected_purpose="object-content"
            )

    def test_mlkem768_share_wrap_roundtrip_and_binding(self):
        recipients = self.recipients
        envelope_id = bytes(range(32))
        share = bytes(range(32))
        packets = [
            wrap_share(
                share,
                recipient.public_key(),
                BINDING,
                envelope_id=envelope_id,
                index=index,
            )
            for index, recipient in enumerate(recipients, start=1)
        ]
        self.assertEqual(len(set(packets)), 3)
        recovered = [
            unwrap_share(packet, recipient, BINDING)
            for packet, recipient in zip(packets, recipients)
        ]
        self.assertEqual([item.data for item in recovered], [share] * 3)
        self.assertEqual([item.index for item in recovered], [1, 2, 3])
        self.assertTrue(all(item.envelope_id == envelope_id for item in recovered))

        with self.assertRaises(CryptoError):
            unwrap_share(packets[0], recipients[1], BINDING)

        moved_binding = CryptoBinding(
            BINDING.world,
            BINDING.world_version,
            BINDING.object_id,
            BINDING.region,
            BINDING.content_id,
            BINDING.revision,
            BINDING.source_revision + 1,
        )
        with self.assertRaises(CryptoError):
            unwrap_share(packets[0], recipients[0], moved_binding)

    def test_mlkem_share_packet_tampering_and_suite_downgrade_rejected(self):
        recipient = self.recipients[0]
        packet = wrap_share(
            b"S" * 32,
            recipient.public_key(),
            BINDING,
            envelope_id=b"E" * 32,
            index=2,
        )
        parsed = json.loads(packet)
        self.assertEqual(parsed["schema"], SHARE_PACKET_SCHEMA)

        changed_kem = bytearray(
            base64.urlsafe_b64decode(parsed["kem_ciphertext"] + "=" * (-len(parsed["kem_ciphertext"]) % 4))
        )
        changed_kem[0] ^= 1
        parsed["kem_ciphertext"] = base64.urlsafe_b64encode(changed_kem).rstrip(b"=").decode()
        changed_packet = json.dumps(
            parsed, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
        with self.assertRaises(CryptoError):
            unwrap_share(changed_packet, recipient, BINDING)

        parsed = json.loads(packet)
        changed_ct = bytearray(
            base64.urlsafe_b64decode(parsed["ciphertext"] + "=" * (-len(parsed["ciphertext"]) % 4))
        )
        changed_ct[-1] ^= 1
        parsed["ciphertext"] = base64.urlsafe_b64encode(changed_ct).rstrip(b"=").decode()
        changed_packet = json.dumps(
            parsed, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
        with self.assertRaises(CryptoError):
            unwrap_share(changed_packet, recipient, BINDING)

        parsed = json.loads(packet)
        parsed["suite"] = "classical-only-v1"
        changed_packet = json.dumps(
            parsed, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
        with self.assertRaises(CryptoError):
            unwrap_share(changed_packet, recipient, BINDING)

    def test_max_payload_roundtrips_and_oversized_input_is_rejected(self):
        key = b"K" * 32
        for plaintext in (b"", b"P" * MAX_PAYLOAD_BYTES):
            with self.subTest(size=len(plaintext)):
                envelope = encrypt_payload(key, plaintext, BINDING, purpose="object-content")
                self.assertEqual(decrypt_payload(key, envelope, BINDING, expected_purpose="object-content"), plaintext)
        with self.assertRaises(CryptoError):
            encrypt_payload(key, b"P" * (MAX_PAYLOAD_BYTES + 1), BINDING, purpose="object-content")

    def test_suite_statement_schema_and_offer_validation(self):
        valid = json.loads(encode_suite_selection_statement([PRODUCTION_SUITE_ID]))
        def encode(value):
            return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
        def reject(value):
            with self.assertRaises(CryptoError):
                sign_versioned_statement(encode(value), self.signing_private)
        bad = dict(valid, version=True)
        reject(bad)
        for offered in (
            [PRODUCTION_SUITE_ID, PRODUCTION_SUITE_ID],
            [PRODUCTION_SUITE_ID, 42],
            [PRODUCTION_SUITE_ID, ""],
            ["legacy-classical-v1"],
        ):
            payload = dict(valid["payload"], offered_suites=offered)
            reject(dict(valid, payload=payload))
            with self.assertRaises(CryptoError):
                encode_versioned_statement(payload)
        reject(dict(valid, payload=dict(valid["payload"], unexpected=True)))
        nested = None
        for _ in range(30):
            nested = [nested]
        statement = encode_versioned_statement({"nested": nested})
        envelope = sign_versioned_statement(statement, self.signing_private)
        self.assertTrue(verify_versioned_statement(statement, envelope, self.signing_public))
        with self.assertRaises(CryptoError):
            encode_versioned_statement({"nested": [nested]})

    def test_declared_pqc_key_algorithms_are_enforced(self):
        statement = encode_versioned_statement({"kind": "relic-snapshot"})
        envelope = sign_versioned_statement(statement, self.signing_private)
        with self.assertRaises(CryptoError):
            sign_versioned_statement(statement, HybridSigningPrivateKeys(object(), self.signing_private.classical))
        with self.assertRaises(CryptoError):
            verify_versioned_statement(statement, envelope, HybridSigningPublicKeys(object(), self.signing_public.classical))
        if NATIVE_PQC_AVAILABLE:
            for wrong_type in (mldsa.MLDSA44PrivateKey, mldsa.MLDSA87PrivateKey):
                wrong = wrong_type.generate()
                with self.assertRaises(CryptoError):
                    sign_versioned_statement(statement, HybridSigningPrivateKeys(wrong, self.signing_private.classical))
                with self.assertRaises(CryptoError):
                    verify_versioned_statement(statement, envelope, HybridSigningPublicKeys(wrong.public_key(), self.signing_public.classical))
            wrong_kem = mlkem.MLKEM1024PrivateKey.generate()
            with self.assertRaises(CryptoError):
                wrap_share(b"S" * 32, wrong_kem.public_key(), BINDING, envelope_id=b"E" * 32, index=1)
            packet = wrap_share(b"S" * 32, self.recipients[0].public_key(), BINDING, envelope_id=b"E" * 32, index=1)
            with self.assertRaises(CryptoError):
                unwrap_share(packet, wrong_kem, BINDING)

    def test_recovered_share_repr_does_not_print_secret(self):
        share = b"S" * 32
        packet = wrap_share(share, self.recipients[0].public_key(), BINDING, envelope_id=b"E" * 32, index=1)
        recovered = unwrap_share(packet, self.recipients[0], BINDING)
        self.assertEqual(recovered.data, share)
        self.assertNotIn(repr(share), repr(recovered))

    def test_tls_metadata_requires_exact_tls13_hybrid_group(self):
        validate_tls13_hybrid_metadata(TLS_VERSION, TLS_HYBRID_GROUP)
        with self.assertRaises(SuiteNegotiationError):
            validate_tls13_hybrid_metadata("TLSv1.2", TLS_HYBRID_GROUP)
        with self.assertRaises(SuiteNegotiationError):
            validate_tls13_hybrid_metadata(TLS_VERSION, "X25519")


if __name__ == "__main__":
    unittest.main()
