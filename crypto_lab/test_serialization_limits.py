"""Adversarial writer/reader boundaries; real AES-GCM and native PQC when available.

Payload tests deliberately do not depend on PQC key generation. The deterministic
input seed is test data only; production nonces and keys are unchanged.
"""

from __future__ import annotations

import base64
from dataclasses import replace
import json
import random
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from crypto_lab import production_crypto as crypto
from crypto_lab.openssl_cli_provider import OpenSSLCLIProvider


KEY = b"K" * 32
PURPOSE = "object-content"
BINDING = crypto.CryptoBinding("world:test", "v1", "obj:test", "private", "content:test", 7, 3)
MAX_ENVELOPE_BYTES = 87_865  # Current v1 wire format, including worst-case escaping.


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64(value):
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def nested_value(levels):
    value = "leaf"
    for _ in range(levels):
        value = [value]
    return value


class PayloadSerializationLimitsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plaintext = bytes(range(256)) * 256
        cls.envelope = crypto.encrypt_payload(KEY, cls.plaintext, BINDING, purpose=PURPOSE)
        cls.parsed = json.loads(cls.envelope)

    def decrypt(self, envelope, *, key=KEY, binding=BINDING, purpose=PURPOSE):
        return crypto.decrypt_payload(key, envelope, binding, expected_purpose=purpose)

    def test_roundtrip_at_old_cutoff_and_plaintext_boundary(self):
        # Includes all base64 residues and both old-purpose cutoff neighborhoods.
        sizes = (0, 1, 2, 3, 15, 16, 17, 51_860, 51_861, 51_862,
                 51_994, 51_995, 51_996, 65_533, 65_534, 65_535, 65_536)
        for size in sizes:
            for purpose in (PURPOSE, "\\" * 96):
                with self.subTest(size=size, purpose=purpose):
                    plaintext = self.plaintext[:size]
                    envelope = crypto.encrypt_payload(KEY, plaintext, BINDING, purpose=purpose)
                    self.assertLessEqual(len(envelope), MAX_ENVELOPE_BYTES)
                    self.assertEqual(self.decrypt(envelope, purpose=purpose), plaintext)

    def test_deterministic_payload_and_purpose_family_roundtrips(self):
        rng = random.Random(0x230229)
        for _ in range(32):
            size = rng.randrange(crypto.MAX_PAYLOAD_BYTES + 1)
            plaintext = rng.randbytes(size)
            purpose = "".join(chr(rng.randrange(33, 127)) for _ in range(rng.randrange(1, 97)))
            with self.subTest(size=size, purpose=purpose):
                envelope = crypto.encrypt_payload(KEY, plaintext, BINDING, purpose=purpose)
                self.assertLessEqual(len(envelope), MAX_ENVELOPE_BYTES)
                self.assertEqual(self.decrypt(envelope, purpose=purpose), plaintext)

    def test_maximum_payload_with_every_printable_ascii_purpose(self):
        self.assertEqual(len(self.parsed["ciphertext"]), 87_403)
        for codepoint in range(33, 127):
            purpose = chr(codepoint) * 96
            with self.subTest(purpose=purpose):
                envelope = crypto.encrypt_payload(KEY, self.plaintext, BINDING, purpose=purpose)
                self.assertLessEqual(len(envelope), MAX_ENVELOPE_BYTES)
                if chr(codepoint) in ('"', "\\"):
                    self.assertEqual(len(envelope), MAX_ENVELOPE_BYTES)
                self.assertEqual(self.decrypt(envelope, purpose=purpose), self.plaintext)

    def test_plaintext_over_limit_rejected_before_encryption(self):
        with patch.object(crypto, "AESGCM") as cipher:
            for value in (b"x" * (crypto.MAX_PAYLOAD_BYTES + 1), bytearray(b"x"), "x"):
                with self.subTest(type=type(value).__name__), self.assertRaises(crypto.CryptoError):
                    crypto.encrypt_payload(KEY, value, BINDING, purpose=PURPOSE)
            cipher.assert_not_called()

    def test_validly_authenticated_oversized_ciphertext_rejected_before_decryption(self):
        # This packet fits the wire cap and has a real valid tag. Only the
        # independent ciphertext/decoded-plaintext cap must keep it out.
        nonce = b"N" * 12
        aad = (crypto.PAYLOAD_DOMAIN + crypto.PRODUCTION_SUITE_ID.encode("ascii")
               + b"\x00" + BINDING.encode() + b"\x00" + PURPOSE.encode("ascii"))
        oversized = b"x" * (crypto.MAX_PAYLOAD_BYTES + 1)
        ciphertext = AESGCM(KEY).encrypt(nonce, oversized, aad)
        self.assertEqual(AESGCM(KEY).decrypt(nonce, ciphertext, aad), oversized)
        envelope = canonical(dict(self.parsed, nonce=b64(nonce), ciphertext=b64(ciphertext)))
        self.assertLess(len(envelope), MAX_ENVELOPE_BYTES)
        with patch.object(crypto, "AESGCM") as cipher:
            with self.assertRaisesRegex(crypto.CryptoError, "base64url"):
                self.decrypt(envelope)
            cipher.assert_not_called()

    def test_wire_cap_plus_one_rejected_before_json_parse(self):
        maximum = crypto.encrypt_payload(KEY, self.plaintext, BINDING, purpose="\\" * 96)
        self.assertEqual(len(maximum), MAX_ENVELOPE_BYTES)
        self.assertEqual(self.decrypt(maximum, purpose="\\" * 96), self.plaintext)
        with patch.object(crypto.json, "loads") as loads:
            with self.assertRaisesRegex(crypto.CryptoError, "encoded JSON size"):
                self.decrypt(maximum + b" ", purpose="\\" * 96)
            loads.assert_not_called()

    def test_maximum_payload_authentication_cannot_be_bypassed(self):
        with self.assertRaisesRegex(crypto.CryptoError, "payload authentication failed"):
            self.decrypt(self.envelope, key=b"W" * 32)
        for field, offset in (("ciphertext", 0), ("ciphertext", -1), ("nonce", 0)):
            with self.subTest(field=field, offset=offset):
                changed = bytearray(unb64(self.parsed[field]))
                changed[offset] ^= 1
                envelope = canonical(dict(self.parsed, **{field: b64(changed)}))
                with self.assertRaisesRegex(crypto.CryptoError, "payload authentication failed"):
                    self.decrypt(envelope)

    def test_rewritten_purpose_still_requires_original_authenticated_context(self):
        envelope = canonical(dict(self.parsed, purpose="different-purpose"))
        with self.assertRaisesRegex(crypto.CryptoError, "payload authentication failed"):
            self.decrypt(envelope, purpose="different-purpose")

    def test_every_binding_dimension_remains_authenticated_at_maximum_size(self):
        for field in BINDING.__dataclass_fields__:
            value = getattr(BINDING, field)
            changed = replace(BINDING, **{field: value + 1 if type(value) is int else value + "-other"})
            with self.subTest(field=field):
                with self.assertRaisesRegex(crypto.CryptoError, "binding mismatch"):
                    self.decrypt(self.envelope, binding=changed)
                # Replacing the public digest gets past structural checks but
                # must not replace the binding authenticated by the GCM tag.
                forged = canonical(dict(self.parsed, binding_sha256=changed.digest().hex()))
                with self.assertRaisesRegex(crypto.CryptoError, "payload authentication failed"):
                    self.decrypt(forged, binding=changed)

    def test_fixed_metadata_and_field_set_still_fail_closed(self):
        variants = [dict(self.parsed, suite="legacy"), dict(self.parsed, algorithm="AES-128-GCM"),
                    dict(self.parsed, schema="unknown"), dict(self.parsed, purpose="other"),
                    dict(self.parsed, extra="x")]
        variants.extend({key: value for key, value in self.parsed.items() if key != field}
                        for field in self.parsed)
        with patch.object(crypto, "AESGCM") as cipher:
            for value in variants:
                with self.subTest(keys=sorted(value)), self.assertRaises(crypto.CryptoError):
                    self.decrypt(canonical(value))
            cipher.assert_not_called()

    def test_nonce_tag_and_base64_field_limits_remain_enforced(self):
        small = json.loads(crypto.encrypt_payload(KEY, b"", BINDING, purpose=PURPOSE))
        variants = [dict(small, nonce=b64(b"N" * length)) for length in (0, 11, 13)]
        variants += [dict(small, ciphertext=b64(b"T" * length)) for length in (0, 1, 15)]
        variants += [dict(small, ciphertext=small["ciphertext"] + "="),
                     dict(small, ciphertext="!" + small["ciphertext"][1:]),
                     dict(small, ciphertext="A"), dict(small, ciphertext=17)]
        alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        alias = small["ciphertext"][:-1] + alphabet[alphabet.index(small["ciphertext"][-1]) + 1]
        self.assertEqual(unb64(alias), unb64(small["ciphertext"]))
        variants.append(dict(small, ciphertext=alias))  # Same bytes, noncanonical pad bits.
        with patch.object(crypto, "AESGCM") as cipher:
            for value in variants:
                with self.subTest(value=value), self.assertRaises(crypto.CryptoError):
                    self.decrypt(canonical(value))
            cipher.assert_not_called()

    def test_noncanonical_duplicate_malformed_and_deep_json_remain_rejected(self):
        small = crypto.encrypt_payload(KEY, b"", BINDING, purpose=PURPOSE)
        parsed = json.loads(small)
        duplicate = b'{"nonce":' + canonical(parsed["nonce"]) + b"," + small[1:]
        variants = (small + b" ", duplicate, json.dumps(parsed, indent=2).encode(),
                    b"\xff", b"{", canonical(nested_value(34)), b"[]", b"null",
                    canonical(dict(parsed, extra=1.5)), canonical(dict(parsed, extra=2**53)),
                    canonical(dict(parsed, __proto__="x")))
        with patch.object(crypto, "AESGCM") as cipher:
            for data in variants:
                with self.subTest(prefix=data[:50]), self.assertRaises(crypto.CryptoError):
                    self.decrypt(data)
            cipher.assert_not_called()

    def test_purpose_character_and_length_limits_unchanged(self):
        for purpose in ("", "x" * 97, "has space", "line\n", "\x7f", "é", 1):
            with self.subTest(purpose=purpose), self.assertRaises(crypto.CryptoError):
                crypto.encrypt_payload(KEY, b"x", BINDING, purpose=purpose)

    def test_maximum_unicode_binding_does_not_expand_wire_metadata(self):
        binding = crypto.CryptoBinding(*(["\U0001f680" * 256] * 5),
                                       crypto.MAX_SAFE_INTEGER, crypto.MAX_SAFE_INTEGER)
        self.assertGreater(len(binding.encode()), 15_000)
        envelope = crypto.encrypt_payload(KEY, self.plaintext, binding, purpose="\\" * 96)
        self.assertEqual(len(envelope), MAX_ENVELOPE_BYTES)
        self.assertEqual(self.decrypt(envelope, binding=binding, purpose="\\" * 96), self.plaintext)


class Base64SerializationLimitsTests(unittest.TestCase):
    def test_all_residues_at_exact_decoded_limits(self):
        for size in (*range(7), 31, 32, 33, 255, 256, 1088, 4096, 65_550, 65_551, 65_552):
            with self.subTest(size=size):
                data = b"\xff" * size
                self.assertEqual(crypto._unb64url(b64(data), minimum=size, maximum=size), data)

    def test_overlong_fields_rejected_before_decode_for_every_residue(self):
        # Old padded-size preflight let these through to the decoder.
        for maximum in (0, 1, 2, 3, 31, 32, 33, 255, 256, 1088, 4096, 65_552):
            with self.subTest(maximum=maximum), patch.object(crypto.base64, "urlsafe_b64decode") as decoder:
                with self.assertRaisesRegex(crypto.CryptoError, "oversized base64url field"):
                    crypto._unb64url(b64(b"x" * (maximum + 1)), minimum=0, maximum=maximum)
                decoder.assert_not_called()

    def test_overlong_field_rejected_before_alphabet_scan(self):
        with patch.object(crypto, "_B64URL_RE") as alphabet:
            with self.assertRaisesRegex(crypto.CryptoError, "oversized base64url field"):
                crypto._unb64url("!" * 100, minimum=0, maximum=1)
            alphabet.fullmatch.assert_not_called()


class AdjacentSerializationLimitsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        provider = None if crypto.mldsa is not None and crypto.mlkem is not None else OpenSSLCLIProvider()
        cls.keys = crypto.generate_hybrid_signing_keys(provider)
        cls.public = crypto.public_signing_keys(cls.keys)
        cls.recipient, cls.recipient_public = crypto.generate_mlkem768_keypair(provider)

    def test_statement_full_wire_byte_limit_and_maximum_signature_context(self):
        overhead = len(crypto.encode_versioned_statement({"data": ""}))
        # Four-byte Unicode ensures this is a UTF-8 byte limit, not a character limit.
        available = crypto.MAX_STATEMENT_BYTES - overhead
        data = "\U0001f680" * (available // 4) + "x" * (available % 4)
        statement = crypto.encode_versioned_statement({"data": data})
        self.assertEqual(len(statement), 1024 * 1024)
        context = bytes(range(255))
        signature = crypto.sign_versioned_statement(statement, self.keys, context=context)
        self.assertLess(len(signature), 32 * 1024)
        self.assertTrue(crypto.verify_versioned_statement(statement, signature, self.public,
                                                        expected_context=context))
        with self.assertRaisesRegex(crypto.CryptoError, "size limit"):
            crypto.encode_versioned_statement({"data": data + "x"})
        oversized = canonical(dict(json.loads(statement), payload={"data": data + "x"}))
        self.assertEqual(len(oversized), crypto.MAX_STATEMENT_BYTES + 1)
        with self.assertRaisesRegex(crypto.CryptoError, "encoded JSON size"):
            crypto.sign_versioned_statement(oversized, self.keys)
        with self.assertRaisesRegex(crypto.CryptoError, "encoded JSON size"):
            crypto.verify_versioned_statement(oversized, signature, self.public,
                                             expected_context=context)

    def test_statement_encoder_accounts_for_wrapper_depth(self):
        for levels in (0, 1, 29, 30):
            with self.subTest(levels=levels):
                statement = crypto.encode_versioned_statement({"nested": nested_value(levels)})
                signature = crypto.sign_versioned_statement(statement, self.keys)
                self.assertTrue(crypto.verify_versioned_statement(statement, signature, self.public))
        for levels in (31, 32, 33):
            with self.subTest(levels=levels), self.assertRaisesRegex(crypto.CryptoError, "nesting limit"):
                crypto.encode_versioned_statement({"nested": nested_value(levels)})

    def test_incoming_statement_depth_limit_unchanged(self):
        value = json.loads(crypto.encode_versioned_statement({"nested": "leaf"}))
        value["payload"]["nested"] = nested_value(31)
        with self.assertRaisesRegex(crypto.CryptoError, "nesting limit"):
            crypto.sign_versioned_statement(canonical(value), self.keys)

    def test_signature_context_limits_and_binding_unchanged(self):
        statement = crypto.encode_versioned_statement({"kind": "boundary-test"})
        for size in (0, 1, 254, 255):
            with self.subTest(size=size):
                context = b"C" * size
                signature = crypto.sign_versioned_statement(statement, self.keys, context=context)
                self.assertTrue(crypto.verify_versioned_statement(statement, signature, self.public,
                                                                expected_context=context))
                with self.assertRaises(crypto.CryptoError):
                    crypto.verify_versioned_statement(statement, signature, self.public,
                                                       expected_context=b"wrong")
        with self.assertRaises(crypto.CryptoError):
            crypto.sign_versioned_statement(statement, self.keys, context=b"C" * 256)
        signature = json.loads(crypto.sign_versioned_statement(statement, self.keys))
        signature["context"] = b64(b"C" * 256)
        with self.assertRaises(crypto.CryptoError):
            crypto.verify_versioned_statement(statement, canonical(signature), self.public,
                                               expected_context=b"C" * 256)

    def test_signature_envelope_cap_stays_32_kib_before_parsing(self):
        statement = crypto.encode_versioned_statement({"kind": "boundary-test"})
        with patch.object(crypto.json, "loads", wraps=json.loads) as loads:
            with self.assertRaisesRegex(crypto.CryptoError, "encoded JSON size"):
                crypto.verify_versioned_statement(statement, b" " * (32 * 1024 + 1), self.public)
            self.assertEqual(loads.call_count, 1)  # Only the valid statement was parsed.

    def test_share_size_indices_and_packet_cap_unchanged(self):
        for index in (1, 2, 3):
            with self.subTest(index=index):
                packet = crypto.wrap_share(b"S" * 32, self.recipient_public, BINDING,
                                           envelope_id=b"E" * 32, index=index)
                self.assertLess(len(packet), 8192)
                recovered = crypto.unwrap_share(packet, self.recipient, BINDING)
                self.assertEqual((recovered.data, recovered.index, recovered.envelope_id),
                                 (b"S" * 32, index, b"E" * 32))
        for size in (31, 33):
            with self.subTest(size=size), self.assertRaises(crypto.CryptoError):
                crypto.wrap_share(b"S" * size, self.recipient_public, BINDING,
                                  envelope_id=b"E" * 32, index=1)
        with patch.object(crypto.json, "loads") as loads:
            with self.assertRaisesRegex(crypto.CryptoError, "encoded JSON size"):
                crypto.unwrap_share(b" " * 8193, self.recipient, BINDING)
            loads.assert_not_called()
        for field, size in (("kem_ciphertext", 1089), ("ciphertext", 49), ("envelope_id", 33)):
            with self.subTest(field=field), self.assertRaises(crypto.CryptoError):
                crypto.unwrap_share(canonical(dict(json.loads(packet), **{field: b64(b"x" * size)})),
                                    self.recipient, BINDING)


if __name__ == "__main__":
    unittest.main()
