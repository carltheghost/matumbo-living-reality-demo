import copy
import unittest

from services.vivo.server.production_crypto_policy import (
    ALGORITHMS_BY_PURPOSE,
    PRODUCTION_SUITE_SCHEMA,
    ProductionCryptoPolicyError,
    assert_authenticated_production_suite,
    assert_hybrid_signature_verification,
    assert_production_algorithm,
    assert_production_operation,
)


class ProductionCryptoPolicyTests(unittest.TestCase):
    def suite(self):
        return {
            "schema": PRODUCTION_SUITE_SCHEMA,
            "suite_id": "matumbo-pqc-hybrid-v1",
            "algorithms": {
                "payload-encryption": "AES-256-GCM",
                "key-encapsulation": "ML-KEM-768",
                "signature": "ML-DSA-65",
                "classical-signature": "ECDSA-P256",
                "additional-signature": "SLH-DSA",
                "classical-hybrid": "X25519",
                "key-derivation": "HKDF-SHA256",
                "digest": "SHA-256",
            },
            "hybrid_protocol_id": "reviewed-hybrid-protocol-v1",
            "hybrid_protocol_reviewed": True,
            "selection_signature": "signed-suite-selection",
        }

    def test_production_allowlist_cannot_be_mutated_at_runtime(self):
        with self.assertRaises(TypeError):
            ALGORITHMS_BY_PURPOSE["payload-encryption"] = frozenset({"Morphogenic Cipher Ω"})

    def test_approved_primitives_are_allowlisted_by_purpose(self):
        self.assertEqual(assert_production_algorithm("payload-encryption", "AES-256-GCM"), "AES-256-GCM")
        self.assertEqual(assert_production_algorithm("key-encapsulation", "ML-KEM-768"), "ML-KEM-768")
        self.assertEqual(assert_production_algorithm("signature", "ML-DSA-65"), "ML-DSA-65")
        self.assertEqual(assert_production_algorithm("classical-signature", "ECDSA-P256"), "ECDSA-P256")
        self.assertEqual(assert_production_algorithm("additional-signature", "SLH-DSA"), "SLH-DSA")
        self.assertEqual(assert_production_algorithm("classical-hybrid", "X25519", hybrid_protocol_reviewed=True), "X25519")

    def test_unknown_and_wrong_purpose_algorithms_fail_closed(self):
        for purpose, algorithm in [
            ("payload-encryption", "AES-256-CBC"),
            ("key-encapsulation", "RSA-2048"),
            ("signature", "Ed25519"),
            ("payload-encryption", "ML-KEM-768"),
            ("unrecognized-purpose", "AES-256-GCM"),
        ]:
            with self.subTest(purpose=purpose, algorithm=algorithm):
                with self.assertRaises(ProductionCryptoPolicyError):
                    assert_production_algorithm(purpose, algorithm)

    def test_x25519_requires_reviewed_hybrid_protocol(self):
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "REVIEWED_PROTOCOL"):
            assert_production_algorithm("classical-hybrid", "X25519")

    def test_omega_is_rejected_for_all_production_purposes(self):
        for purpose in ("payload-encryption", "key-encapsulation", "signature", "key-derivation", "digest"):
            with self.subTest(purpose=purpose):
                with self.assertRaisesRegex(ProductionCryptoPolicyError, "EXPERIMENTAL"):
                    assert_production_algorithm(purpose, "Morphogenic Cipher Ω")

    def test_suite_selection_requires_authenticated_exact_selection(self):
        selection = self.suite()
        seen = []
        result = assert_authenticated_production_suite(
            selection,
            verify_selection=lambda exact: seen.append({
                **dict(exact), "algorithms": dict(exact["algorithms"])
            }) or exact["selection_signature"] == "signed-suite-selection",
        )
        self.assertEqual(result, selection)
        self.assertEqual(seen, [selection])

    def test_missing_or_invalid_suite_authentication_fails_closed(self):
        selection = self.suite()
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "AUTHENTICATION_FAILED"):
            assert_authenticated_production_suite(selection, verify_selection=lambda exact: False)
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "AUTHENTICATION_FAILED"):
            assert_authenticated_production_suite(selection, verify_selection=None)

    def test_missing_required_components_and_silent_downgrade_fail_closed(self):
        selection = self.suite()
        del selection["algorithms"]["key-encapsulation"]
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "COMPONENT_MISSING"):
            assert_authenticated_production_suite(selection, verify_selection=lambda exact: True)

        selection = self.suite()
        selection["algorithms"]["key-encapsulation"] = "RSA-2048"
        with self.assertRaises(ProductionCryptoPolicyError):
            assert_authenticated_production_suite(selection, verify_selection=lambda exact: True)

    def test_experimental_suite_name_or_primitive_is_rejected_even_if_signature_verifier_says_true(self):
        selection = self.suite()
        selection["suite_id"] = "morphogenic-omega-production"
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "SUITE_ID"):
            assert_authenticated_production_suite(selection, verify_selection=lambda exact: True)

        selection = self.suite()
        selection["algorithms"]["signature"] = "Omega-Graph"
        with self.assertRaises(ProductionCryptoPolicyError):
            assert_authenticated_production_suite(selection, verify_selection=lambda exact: True)

    def test_omega_cannot_sign_seal_or_authorize_production_content(self):
        attempts = [
            lambda: assert_production_operation("sign", "omega-graph"),
            lambda: assert_production_operation("seal", "Morphogenic Cipher Ω"),
            lambda: assert_production_operation("authorize", authority="Omega-Shield"),
            lambda: assert_production_operation("authorize", algorithm="Ω", authority="canonical-compartment-acl"),
            lambda: assert_production_operation("sign", "ML-DSA-65", research_only=True),
        ]
        for attempt in attempts:
            with self.subTest(attempt=attempt):
                with self.assertRaises(ProductionCryptoPolicyError):
                    attempt()

    def test_production_authorization_must_use_canonical_compartment_acl(self):
        self.assertTrue(assert_production_operation("authorize", authority="canonical-compartment-acl"))
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "CANONICAL_ACL"):
            assert_production_operation("authorize", authority="renderer-coordinate")


    def test_both_hybrid_signature_components_must_verify_same_versioned_statement(self):
        digest = "sha256:" + "b" * 64
        kwargs = {
            "statement_version": "matumbo.relic-statement/1",
            "ml_dsa_statement_digest": digest,
            "classical_statement_digest": digest,
        }
        self.assertTrue(assert_hybrid_signature_verification(True, True, **kwargs))
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "HYBRID_SIGNATURE_VERIFICATION"):
            assert_hybrid_signature_verification(False, True, **kwargs)
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "HYBRID_SIGNATURE_VERIFICATION"):
            assert_hybrid_signature_verification(True, False, **kwargs)
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "STATEMENT_BINDING"):
            assert_hybrid_signature_verification(
                True, True, **{**kwargs, "classical_statement_digest": "sha256:" + "c" * 64}
            )


    def test_experimental_hybrid_protocol_reference_is_rejected(self):
        selection = self.selection()
        selection["hybrid_protocol_id"] = "Morphogenic Cipher Ω experimental"
        with self.assertRaises(ProductionCryptoPolicyError):
            assert_authenticated_production_suite(selection, verify_selection=lambda _: True)
        with self.assertRaises(ProductionCryptoPolicyError):
            assert_production_operation(
                "classical-hybrid", "X25519",
                hybrid_protocol_reviewed=True,
                hybrid_protocol_id="Ω-Graph",
            )

    def test_classical_hybrid_operation_requires_review_and_protocol_reference(self):
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "REVIEWED_PROTOCOL"):
            assert_production_operation("classical-hybrid", "X25519")
        with self.assertRaisesRegex(ProductionCryptoPolicyError, "PROTOCOL_REFERENCE"):
            assert_production_operation(
                "classical-hybrid", "X25519", hybrid_protocol_reviewed=True
            )
        self.assertTrue(assert_production_operation(
            "classical-hybrid", "X25519",
            hybrid_protocol_reviewed=True,
            hybrid_protocol_id="reviewed-hybrid-protocol-v1",
        ))

    def test_authenticated_suite_is_immutable_after_verification(self):
        selection = self.suite()
        def verify(exact):
            with self.assertRaises(TypeError):
                exact["suite_id"] = "changed-after-auth"
            with self.assertRaises(TypeError):
                exact["algorithms"]["key-encapsulation"] = "RSA-2048"
            return True
        result = assert_authenticated_production_suite(selection, verify_selection=verify)
        self.assertEqual(result["algorithms"]["key-encapsulation"], "ML-KEM-768")

    def test_signing_encryption_and_key_encapsulation_operations_are_bound_to_allowlist(self):
        self.assertTrue(assert_production_operation("sign", "ML-DSA-65"))
        self.assertTrue(assert_production_operation("sign-additional", "SLH-DSA"))
        self.assertTrue(assert_production_operation("classical-sign", "ECDSA-P256"))
        self.assertTrue(assert_production_operation("encrypt", "AES-256-GCM"))
        self.assertTrue(assert_production_operation("encapsulate", "ML-KEM-768"))
        with self.assertRaises(ProductionCryptoPolicyError):
            assert_production_operation("sign", "custom-permutation")


if __name__ == "__main__":
    unittest.main()
