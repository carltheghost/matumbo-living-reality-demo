"""Production crypto allowlist and Morphogenic Cipher Ω exclusion guard.

This module does not implement cryptography or authenticate a suite selection.
The crypto implementation supplies a trusted verifier for the exact signed
selection. Every production operation must pass these checks before execution.
Ω-Graph / Ω-Shield remain research-only and receive no production security credit.
"""
from __future__ import annotations

from collections.abc import Callable, Mapping
from types import MappingProxyType
import copy
import re
from typing import Any

PRODUCTION_SUITE_SCHEMA = "matumbo.production-crypto-suite/1"
EXPERIMENTAL_MARKERS = ("omega", "morphogenic", "ω", "Ω")

ALGORITHMS_BY_PURPOSE = MappingProxyType({
    "payload-encryption": frozenset({"AES-256-GCM"}),
    "key-encapsulation": frozenset({"ML-KEM-768"}),
    "signature": frozenset({"ML-DSA-65"}),
    "classical-signature": frozenset({"ECDSA-P256"}),
    "additional-signature": frozenset({"SLH-DSA"}),
    "key-derivation": frozenset({"HKDF-SHA256"}),
    "digest": frozenset({"SHA-256"}),
    "classical-hybrid": frozenset({"X25519"}),
})


class ProductionCryptoPolicyError(ValueError):
    """Production cryptographic operation rejected by the safety allowlist."""


def _contains_experimental(value: Any) -> bool:
    if isinstance(value, str):
        lowered = value.casefold()
        return any(marker.casefold() in lowered for marker in EXPERIMENTAL_MARKERS)
    if isinstance(value, Mapping):
        return any(_contains_experimental(key) or _contains_experimental(item)
                   for key, item in value.items())
    if isinstance(value, (list, tuple, set, frozenset)):
        return any(_contains_experimental(item) for item in value)
    return False


def assert_production_algorithm(purpose: str, algorithm: str, *,
                                hybrid_protocol_reviewed: bool = False) -> str:
    if not isinstance(purpose, str) or not isinstance(algorithm, str):
        raise ProductionCryptoPolicyError("PRODUCTION_ALGORITHM_NOT_ALLOWLISTED")
    if _contains_experimental(algorithm):
        raise ProductionCryptoPolicyError("PRODUCTION_EXPERIMENTAL_ALGORITHM_FORBIDDEN")
    allowed = ALGORITHMS_BY_PURPOSE.get(purpose)
    if allowed is None or algorithm not in allowed:
        raise ProductionCryptoPolicyError("PRODUCTION_ALGORITHM_NOT_ALLOWLISTED")
    if purpose == "classical-hybrid" and hybrid_protocol_reviewed is not True:
        raise ProductionCryptoPolicyError("CLASSICAL_HYBRID_REQUIRES_REVIEWED_PROTOCOL")
    return algorithm


def assert_authenticated_production_suite(selection: Mapping[str, Any], *,
                                          verify_selection: Callable[[Mapping[str, Any]], bool]) -> Mapping[str, Any]:
    """Validate an authenticated, versioned suite selection; never choose a fallback.

    Required selection shape:
      schema, suite_id, algorithms, hybrid_protocol_id,
      hybrid_protocol_reviewed, selection_signature

    algorithms keys are the purpose names in ALGORITHMS_BY_PURPOSE. The required
    production set is ML-KEM-768 + AES-256-GCM + ML-DSA-65 + reviewed X25519
    hybrid establishment. SLH-DSA is accepted as an additional NIST signature.
    The host verifier must authenticate the exact mapping, including the suite
    ID, algorithm list, hybrid review reference, version and signature metadata.
    """
    if not isinstance(selection, Mapping):
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_SELECTION_REQUIRED")
    selection_snapshot = copy.deepcopy(dict(selection))
    required_fields = {
        "schema", "suite_id", "algorithms", "hybrid_protocol_id",
        "hybrid_protocol_reviewed", "selection_signature",
    }
    if set(selection_snapshot) != required_fields:
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_SELECTION_SHAPE_INVALID")
    if selection_snapshot.get("schema") != PRODUCTION_SUITE_SCHEMA:
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_SCHEMA_UNSUPPORTED")
    suite_id = selection_snapshot.get("suite_id")
    if not isinstance(suite_id, str) or not suite_id.strip() or _contains_experimental(suite_id):
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_ID_INVALID")
    if not isinstance(selection_snapshot.get("selection_signature"), (str, bytes)) or not selection_snapshot["selection_signature"]:
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_AUTHENTICATION_REQUIRED")

    algorithms = selection_snapshot.get("algorithms")
    if not isinstance(algorithms, Mapping):
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_ALGORITHMS_INVALID")
    allowed_roles = set(ALGORITHMS_BY_PURPOSE)
    if set(algorithms) - allowed_roles:
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_ALGORITHM_ROLE_UNKNOWN")
    required_roles = {
        "payload-encryption", "key-encapsulation", "signature",
        "classical-signature", "classical-hybrid",
    }
    if not required_roles.issubset(algorithms):
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_COMPONENT_MISSING")
    if algorithms.get("payload-encryption") != "AES-256-GCM":
        raise ProductionCryptoPolicyError("PRODUCTION_AEAD_REQUIRED")
    if algorithms.get("key-encapsulation") != "ML-KEM-768":
        raise ProductionCryptoPolicyError("PRODUCTION_KEM_REQUIRED")
    if algorithms.get("signature") != "ML-DSA-65":
        raise ProductionCryptoPolicyError("PRODUCTION_ML_DSA_REQUIRED")
    if algorithms.get("classical-signature") != "ECDSA-P256":
        raise ProductionCryptoPolicyError("PRODUCTION_CLASSICAL_SIGNATURE_REQUIRED")
    if selection_snapshot.get("hybrid_protocol_reviewed") is not True:
        raise ProductionCryptoPolicyError("CLASSICAL_HYBRID_REQUIRES_REVIEWED_PROTOCOL")
    protocol_id = selection_snapshot.get("hybrid_protocol_id")
    if not isinstance(protocol_id, str) or not protocol_id.strip():
        raise ProductionCryptoPolicyError("HYBRID_PROTOCOL_REFERENCE_REQUIRED")
    if _contains_experimental(protocol_id):
        raise ProductionCryptoPolicyError("PRODUCTION_EXPERIMENTAL_PROTOCOL_FORBIDDEN")

    for purpose, algorithm in algorithms.items():
        assert_production_algorithm(
            purpose, algorithm,
            hybrid_protocol_reviewed=selection_snapshot.get("hybrid_protocol_reviewed") is True,
        )
    immutable_selection = MappingProxyType({
        **selection_snapshot,
        "algorithms": MappingProxyType(dict(algorithms)),
    })
    if not callable(verify_selection) or verify_selection(immutable_selection) is not True:
        raise ProductionCryptoPolicyError("PRODUCTION_SUITE_AUTHENTICATION_FAILED")
    return immutable_selection


def assert_production_operation(operation: str, algorithm: str | None = None, *,
                                authority: str | None = None,
                                research_only: bool = False,
                                hybrid_protocol_reviewed: bool = False,
                                hybrid_protocol_id: str | None = None) -> bool:
    """Guard sign/seal/authorize paths as well as individual primitive calls."""
    if not isinstance(operation, str):
        raise ProductionCryptoPolicyError("PRODUCTION_OPERATION_NOT_ALLOWLISTED")
    if research_only or _contains_experimental((operation, algorithm, authority, hybrid_protocol_id)):
        raise ProductionCryptoPolicyError("PRODUCTION_EXPERIMENTAL_OPERATION_FORBIDDEN")
    if operation == "authorize":
        if algorithm is not None or authority != "canonical-compartment-acl":
            raise ProductionCryptoPolicyError("PRODUCTION_AUTHORIZATION_REQUIRES_CANONICAL_ACL")
        return True
    if operation == "seal":
        if algorithm not in {"AES-256-GCM", "ML-DSA-65", "ECDSA-P256", "SLH-DSA"}:
            raise ProductionCryptoPolicyError("PRODUCTION_SEAL_ALGORITHM_NOT_ALLOWLISTED")
        return True
    purpose_by_operation = {
        "encrypt": "payload-encryption",
        "decrypt": "payload-encryption",
        "encapsulate": "key-encapsulation",
        "decapsulate": "key-encapsulation",
        "sign": "signature",
        "verify": "signature",
        "sign-additional": "additional-signature",
        "verify-additional-signature": "additional-signature",
        "classical-sign": "classical-signature",
        "verify-classical-signature": "classical-signature",
        "derive": "key-derivation",
        "hash": "digest",
        "classical-hybrid": "classical-hybrid",
    }
    purpose = purpose_by_operation.get(operation)
    if purpose is None or algorithm is None:
        raise ProductionCryptoPolicyError("PRODUCTION_OPERATION_NOT_ALLOWLISTED")
    if purpose == "classical-hybrid":
        if hybrid_protocol_reviewed is not True:
            raise ProductionCryptoPolicyError("CLASSICAL_HYBRID_REQUIRES_REVIEWED_PROTOCOL")
        if not isinstance(hybrid_protocol_id, str) or not hybrid_protocol_id.strip():
            raise ProductionCryptoPolicyError("HYBRID_PROTOCOL_REFERENCE_REQUIRED")
    assert_production_algorithm(
        purpose, algorithm, hybrid_protocol_reviewed=hybrid_protocol_reviewed,
    )
    return True


def assert_hybrid_signature_verification(
    ml_dsa_verified: bool,
    classical_verified: bool,
    *,
    statement_version: str,
    ml_dsa_statement_digest: str,
    classical_statement_digest: str,
) -> bool:
    """Require both signatures to verify the exact same versioned statement."""
    if ml_dsa_verified is not True or classical_verified is not True:
        raise ProductionCryptoPolicyError("HYBRID_SIGNATURE_VERIFICATION_REQUIRED")
    if not isinstance(statement_version, str) or not statement_version.strip():
        raise ProductionCryptoPolicyError("HYBRID_SIGNATURE_STATEMENT_VERSION_REQUIRED")
    digest_pattern = re.compile(r"^sha256:[0-9a-f]{64}$")
    if (not isinstance(ml_dsa_statement_digest, str)
            or not isinstance(classical_statement_digest, str)
            or not digest_pattern.fullmatch(ml_dsa_statement_digest)
            or not digest_pattern.fullmatch(classical_statement_digest)
            or ml_dsa_statement_digest != classical_statement_digest):
        raise ProductionCryptoPolicyError("HYBRID_SIGNATURE_STATEMENT_BINDING_MISMATCH")
    return True
