"""Real production primitives must cross the shared policy boundary.

Native key generation and signatures are real; only the deny decision is injected.
These tests do not provision custody or prove a deployed transport.
"""
import secrets
import unittest
from unittest.mock import patch

from crypto_lab import production_crypto as crypto
from services.vivo.server import production_crypto_policy as policy


class ProductionPolicyIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.keys = crypto.generate_hybrid_signing_keys()
        cls.public = crypto.public_signing_keys(cls.keys)
        cls.recipient, cls.recipient_public = crypto.generate_mlkem768_keypair()
        cls.binding = crypto.CryptoBinding('world', 'v1', 'object', 'region', 'content', 1, 1)
        cls.key = secrets.token_bytes(32)
        cls.statement = crypto.encode_versioned_statement({'kind': 'integration-test'})
        cls.signature = crypto.sign_versioned_statement(cls.statement, cls.keys)
        cls.payload = crypto.encrypt_payload(cls.key, b'private', cls.binding, purpose='test')
        cls.packet = crypto.wrap_share(b'x' * 32, cls.recipient_public, cls.binding,
                                       envelope_id=b'e' * 32, index=1)

    def test_all_public_production_primitive_paths_obey_policy_denial(self):
        operations = {
            'signing-key-generation': lambda: crypto.generate_hybrid_signing_keys(),
            'kem-key-generation': lambda: crypto.generate_mlkem768_keypair(),
            'sign': lambda: crypto.sign_versioned_statement(self.statement, self.keys),
            'verify': lambda: crypto.verify_versioned_statement(self.statement, self.signature, self.public),
            'encrypt': lambda: crypto.encrypt_payload(self.key, b'private', self.binding, purpose='test'),
            'decrypt': lambda: crypto.decrypt_payload(self.key, self.payload, self.binding, expected_purpose='test'),
            'wrap': lambda: crypto.wrap_share(b'x'*32, self.recipient_public, self.binding, envelope_id=b'e'*32, index=1),
            'unwrap': lambda: crypto.unwrap_share(self.packet, self.recipient, self.binding),
            'tls': lambda: crypto.validate_tls13_hybrid_metadata('TLSv1.3', 'X25519MLKEM768'),
        }
        for name, operation in operations.items():
            with self.subTest(operation=name), patch.object(policy, 'assert_production_operation',
                    side_effect=policy.ProductionCryptoPolicyError('denied')) as guard:
                with self.assertRaises(crypto.CryptoError):
                    operation()
                self.assertGreater(guard.call_count, 0)

    def test_experimental_or_weaker_primitive_cannot_be_selected(self):
        for algorithm in ['OmegaShield', 'Morphogenic Cipher Ω', 'AES-128-GCM']:
            with self.subTest(algorithm=algorithm), patch.object(crypto, 'AES_ALGORITHM', algorithm):
                with self.assertRaises(crypto.CryptoError):
                    crypto.encrypt_payload(self.key, b'private', self.binding, purpose='test')
        for algorithm in ['Omega-Graph', 'ML-KEM-512']:
            with self.subTest(algorithm=algorithm), patch.object(crypto, 'KEM_ALGORITHM', algorithm):
                with self.assertRaises(crypto.CryptoError):
                    crypto.generate_mlkem768_keypair()

    def test_native_dual_verification_passes_same_statement_to_shared_policy(self):
        with patch.object(policy, 'assert_hybrid_signature_verification',
                          wraps=policy.assert_hybrid_signature_verification) as guard:
            self.assertTrue(crypto.verify_versioned_statement(self.statement, self.signature, self.public))
        guard.assert_called_once()
        args, kwargs = guard.call_args
        self.assertEqual(args, (True, True))
        self.assertEqual(kwargs['ml_dsa_statement_digest'], kwargs['classical_statement_digest'])

    def test_final_signature_policy_denial_blocks_an_otherwise_valid_envelope(self):
        with patch.object(policy, 'assert_hybrid_signature_verification',
                          side_effect=policy.ProductionCryptoPolicyError('denied')):
            with self.assertRaises(crypto.CryptoError):
                crypto.verify_versioned_statement(self.statement, self.signature, self.public)


if __name__ == '__main__':
    unittest.main()
