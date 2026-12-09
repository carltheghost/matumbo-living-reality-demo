"""maTumbo production crypto primitives.

Production lock:
- ML-KEM-768 for application-level share encapsulation.
- TLS 1.3 X25519MLKEM768 for network-session hybrid key agreement (RFC 10024).
- ML-DSA-65 + ECDSA-P256 dual signatures over the same versioned statement.
- AES-256-GCM for payload and share encryption.
- HKDF-SHA256 for purpose-separated share-wrapping keys.

The host TLS terminator MUST negotiate TLS 1.3 with the exact
X25519MLKEM768 group and MUST reject classical-only fallback. This module
does not implement a second TLS stack; it validates trusted negotiated
metadata at the host boundary.

This module never imports the experimental Ω graph or Ω-Shield.
Key custody, identity enrollment, recovery, revocation and ObjectSpace
authorization are host responsibilities and are not implemented here.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import re
import secrets
from dataclasses import dataclass, field
from typing import Any, Mapping

from cryptography.exceptions import InvalidSignature, InvalidTag, UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

try:
    from cryptography.hazmat.primitives.asymmetric import mldsa, mlkem
except ImportError:  # cryptography<47; production requirements pin >=50.
    mldsa = None
    mlkem = None
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from services.vivo.server import production_crypto_policy as _production_policy


PRODUCTION_SUITE_ID = (
    "matumbo.pqc.mlkem768-mldsa65-ecdsa-p256-aes256gcm.v1"
)
PRODUCTION_SUITE_SCHEMA = "matumbo.crypto-suite-selection/v1"
STATEMENT_SCHEMA = "matumbo.signed-statement/v1"
SIGNATURE_ENVELOPE_SCHEMA = "matumbo.dual-signature-envelope/v1"
PAYLOAD_ENVELOPE_SCHEMA = "matumbo.encrypted-payload/v1"
SHARE_PACKET_SCHEMA = "matumbo.mlkem-share-transport/v1"

KEM_ALGORITHM = "ML-KEM-768"
TLS_VERSION = "TLSv1.3"
TLS_HYBRID_GROUP = "X25519MLKEM768"
SIGNATURE_ALGORITHM = "ML-DSA-65+ECDSA-P256-SHA256"
SIGNATURE_CONTEXT = b"maTumbo.ObjectSpace.statement.v1"

AES_ALGORITHM = "AES-256-GCM"
AES_KEY_BYTES = 32
GCM_NONCE_BYTES = 12
GCM_TAG_BYTES = 16
MLKEM768_PUBLIC_BYTES = 1184
MLKEM768_CIPHERTEXT_BYTES = 1088
MLKEM_SHARED_SECRET_BYTES = 32
MLDSA65_SIGNATURE_BYTES = 3309
SHARE_BYTES = 32
MAX_PAYLOAD_BYTES = 64 * 1024
MAX_PAYLOAD_PURPOSE_CHARS = 96
MAX_STATEMENT_BYTES = 1024 * 1024
MAX_BINDING_TEXT = 256
MAX_SAFE_INTEGER = 2**53 - 1

PAYLOAD_DOMAIN = b"maTumbo/ProductionCrypto/AES-256-GCM/payload/v1\x00"
SHARE_DOMAIN = b"maTumbo/ProductionCrypto/ML-KEM-768/share-wrap/v1\x00"
SIGNATURE_DOMAIN = b"maTumbo/ProductionCrypto/DualSignature/v1\x00"

_B64URL_RE = re.compile(r"^[A-Za-z0-9_-]*$")


class CryptoError(ValueError):
    """Uniform fail-closed error for malformed or unauthenticated crypto data."""


class SuiteNegotiationError(CryptoError):
    """The required production suite was not offered or was downgraded."""


def _deny(message: str = "cryptographic request rejected") -> CryptoError:
    return CryptoError(message)


def _guard(operation: str, algorithm: str, **options) -> None:
    """Use the shared safety policy at actual production primitive boundaries."""
    try:
        _production_policy.assert_production_operation(operation, algorithm, **options)
    except _production_policy.ProductionCryptoPolicyError:
        raise _deny("production crypto policy rejected operation") from None


def _is_record(value: Any) -> bool:
    return isinstance(value, dict)


def _canonical_json(value: Any) -> bytes:
    """Project-local deterministic JSON; deliberately not labelled RFC 8785."""
    try:
        return json.dumps(
            value,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        ).encode("utf-8")
    except (TypeError, ValueError, UnicodeError, RecursionError):
        raise _deny("invalid canonical JSON value") from None


def _validate_json_value(value: Any, *, depth: int = 0) -> None:
    if depth > 32:
        raise _deny("JSON nesting limit exceeded")
    if value is None or type(value) is bool or type(value) is str:
        if isinstance(value, str):
            try:
                value.encode("utf-8")
            except UnicodeError:
                raise _deny("invalid UTF-8 string") from None
        return
    if type(value) is int:
        if not -MAX_SAFE_INTEGER <= value <= MAX_SAFE_INTEGER:
            raise _deny("integer outside interoperable safe range")
        return
    if isinstance(value, float):
        raise _deny("floating-point values are not permitted in signed statements")
    if isinstance(value, list):
        for item in value:
            _validate_json_value(item, depth=depth + 1)
        return
    if _is_record(value):
        for key, item in value.items():
            if type(key) is not str or key in {"__proto__", "constructor", "prototype"}:
                raise _deny("invalid JSON object key")
            _validate_json_value(key, depth=depth + 1)
            _validate_json_value(item, depth=depth + 1)
        return
    raise _deny("unsupported signed-statement value")


def _reject_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise _deny("duplicate JSON key")
        result[key] = value
    return result


def _parse_canonical_json(data: bytes, *, max_bytes: int) -> Any:
    if type(data) is not bytes or not 1 <= len(data) <= max_bytes:
        raise _deny("invalid encoded JSON size")
    try:
        value = json.loads(data.decode("utf-8"), object_pairs_hook=_reject_duplicate_keys)
    except CryptoError:
        raise
    except (ValueError, UnicodeError, RecursionError):
        raise _deny("invalid encoded JSON") from None
    _validate_json_value(value)
    if not secrets.compare_digest(_canonical_json(value), data):
        raise _deny("non-canonical JSON encoding")
    return value


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_size(byte_count: int) -> int:
    """Exact ASCII length of an unpadded Base64URL encoding."""
    return (4 * byte_count + 2) // 3


def _unb64url(value: Any, *, minimum: int, maximum: int) -> bytes:
    if type(value) is not str:
        raise _deny("invalid base64url field")
    if len(value) > _b64url_size(maximum):
        raise _deny("oversized base64url field")
    if not _B64URL_RE.fullmatch(value):
        raise _deny("invalid base64url field")
    try:
        decoded = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (ValueError, UnicodeError, binascii.Error):
        raise _deny("invalid base64url field") from None
    if not minimum <= len(decoded) <= maximum or _b64url(decoded) != value:
        raise _deny("invalid base64url field length or encoding")
    return decoded


def _fingerprint(public_key: Any) -> str:
    try:
        der = public_key.public_bytes(
            serialization.Encoding.DER,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    except (AttributeError, TypeError, ValueError):
        raise _deny("unsupported public key type") from None
    return "sha256:" + hashlib.sha256(der).hexdigest()


def _require_bytes(value: Any, length: int, name: str) -> bytes:
    if type(value) is not bytes or len(value) != length:
        raise _deny(f"{name} must be exactly {length} bytes")
    return value


@dataclass(frozen=True, slots=True)
class CryptoBinding:
    """Trusted ObjectSpace scope; never populate this from an untrusted packet."""

    world: str
    world_version: str
    object_id: str
    region: str
    content_id: str
    revision: int
    source_revision: int

    def __post_init__(self) -> None:
        for value in (
            self.world,
            self.world_version,
            self.object_id,
            self.region,
            self.content_id,
        ):
            if (
                type(value) is not str
                or not 1 <= len(value) <= MAX_BINDING_TEXT
                or value.strip() != value
                or any(ord(char) < 32 or ord(char) == 127 for char in value)
            ):
                raise _deny("invalid ObjectSpace binding text")
            try:
                value.encode("utf-8")
            except UnicodeError:
                raise _deny("invalid ObjectSpace binding text") from None
        for value in (self.revision, self.source_revision):
            if type(value) is not int or not 0 <= value <= MAX_SAFE_INTEGER:
                raise _deny("invalid ObjectSpace revision")

    def encode(self) -> bytes:
        return json.dumps(
            [
                self.world,
                self.world_version,
                self.object_id,
                self.region,
                self.content_id,
                self.revision,
                self.source_revision,
            ],
            ensure_ascii=True,
            separators=(",", ":"),
        ).encode("ascii")

    def digest(self) -> bytes:
        return hashlib.sha256(self.encode()).digest()


def select_production_suite(offered_suites: list[str] | tuple[str, ...]) -> str:
    """Select only the fixed production suite; never fall back to a weaker suite."""
    if not isinstance(offered_suites, (list, tuple)) or not offered_suites:
        raise SuiteNegotiationError("a non-empty suite offer is required")
    if any(type(item) is not str or not item for item in offered_suites):
        raise SuiteNegotiationError("invalid suite offer")
    if len(set(offered_suites)) != len(offered_suites):
        raise SuiteNegotiationError("duplicate suite offer")
    if PRODUCTION_SUITE_ID not in offered_suites:
        raise SuiteNegotiationError("required production suite not offered; downgrade refused")
    return PRODUCTION_SUITE_ID


def encode_suite_selection_statement(
    offered_suites: list[str] | tuple[str, ...],
) -> bytes:
    selected = select_production_suite(offered_suites)
    return encode_versioned_statement(
        {
            "kind": "suite-selection",
            "offered_suites": list(offered_suites),
            "selected_suite": selected,
            "tls_version": TLS_VERSION,
            "tls_group": TLS_HYBRID_GROUP,
        }
    )


def encode_versioned_statement(payload: Mapping[str, Any]) -> bytes:
    if not isinstance(payload, Mapping):
        raise _deny("statement payload must be a mapping")
    body = dict(payload)
    statement = {
        "schema": STATEMENT_SCHEMA,
        "version": 1,
        "suite": PRODUCTION_SUITE_ID,
        "payload": body,
    }
    _validate_json_value(statement)
    encoded = _canonical_json(statement)
    if len(encoded) > MAX_STATEMENT_BYTES:
        raise _deny("signed statement exceeds size limit")
    _validate_versioned_statement(encoded)
    return encoded


def _validate_versioned_statement(statement: bytes) -> dict[str, Any]:
    value = _parse_canonical_json(statement, max_bytes=MAX_STATEMENT_BYTES)
    if (
        not _is_record(value)
        or set(value) != {"schema", "version", "suite", "payload"}
        or value.get("schema") != STATEMENT_SCHEMA
        or type(value.get("version")) is not int
        or value.get("version") != 1
        or value.get("suite") != PRODUCTION_SUITE_ID
        or not _is_record(value.get("payload"))
    ):
        raise SuiteNegotiationError("unsupported or downgraded signed statement")
    payload = value["payload"]
    if payload.get("kind") == "suite-selection":
        offered = payload.get("offered_suites")
        if (
            set(payload) != {"kind", "offered_suites", "selected_suite", "tls_version", "tls_group"}
            or not isinstance(offered, list)
            or payload.get("selected_suite") != PRODUCTION_SUITE_ID
            or payload.get("tls_version") != TLS_VERSION
            or payload.get("tls_group") != TLS_HYBRID_GROUP
        ):
            raise SuiteNegotiationError("invalid or downgraded suite selection")
        select_production_suite(offered)
    return value


def validate_tls13_hybrid_metadata(protocol_version: str, negotiated_group: str) -> None:
    """Fail closed unless trusted TLS-terminator metadata proves the exact hybrid group."""
    _guard("classical-hybrid", "X25519", hybrid_protocol_reviewed=True,
           hybrid_protocol_id="RFC10024/TLS1.3/X25519MLKEM768")
    if protocol_version != TLS_VERSION or negotiated_group != TLS_HYBRID_GROUP:
        raise SuiteNegotiationError(
            "TLS 1.3 X25519MLKEM768 is required; classical-only fallback is forbidden"
        )


@dataclass(frozen=True, slots=True)
class HybridSigningPrivateKeys:
    mldsa: Any
    classical: ec.EllipticCurvePrivateKey


@dataclass(frozen=True, slots=True)
class HybridSigningPublicKeys:
    mldsa: Any
    classical: ec.EllipticCurvePublicKey


def generate_hybrid_signing_keys(provider: Any = None) -> HybridSigningPrivateKeys:
    """Generate ML-DSA-65 and NIST P-256 ECDSA keys; custody remains external.

    provider is an optional adapter exposing generate_mldsa65_private_key().
    The signing and transport operations enforce native key types when the
    native API is available; the CLI test adapter is limited to older wheels.
    Normal production installations use the
    cryptography ML-DSA-65 API supplied by the repository's cryptography>=50
    requirement.
    """
    _guard("sign", "ML-DSA-65")
    _guard("classical-sign", "ECDSA-P256")
    try:
        if provider is not None:
            mldsa_private = provider.generate_mldsa65_private_key()
        else:
            if mldsa is None:
                raise UnsupportedAlgorithm("ML-DSA-65 requires cryptography>=47")
            mldsa_private = mldsa.MLDSA65PrivateKey.generate()
        return HybridSigningPrivateKeys(
            mldsa=mldsa_private,
            classical=ec.generate_private_key(ec.SECP256R1()),
        )
    except (UnsupportedAlgorithm, ValueError):
        raise CryptoError("required ML-DSA-65 or P-256 provider is unavailable") from None


def generate_mlkem768_keypair(provider: Any = None) -> tuple[Any, Any]:
    """Generate an ML-KEM-768 recipient keypair; private-key custody is external."""
    _guard("encapsulate", KEM_ALGORITHM)
    try:
        if provider is not None:
            return provider.generate_mlkem768_keypair()
        if mlkem is None:
            raise UnsupportedAlgorithm("ML-KEM-768 requires cryptography>=47")
        private_key = mlkem.MLKEM768PrivateKey.generate()
        return private_key, private_key.public_key()
    except (UnsupportedAlgorithm, ValueError):
        raise CryptoError("required ML-KEM-768 provider is unavailable") from None


def public_signing_keys(keys: HybridSigningPrivateKeys) -> HybridSigningPublicKeys:
    if not isinstance(keys, HybridSigningPrivateKeys):
        raise _deny("hybrid signing private keys required")
    return HybridSigningPublicKeys(keys.mldsa.public_key(), keys.classical.public_key())


def _require_pqc_key(key: Any, module: Any, native_name: str, test_name: str) -> None:
    """Require the named native algorithm; the older-wheel CLI path is test-only."""
    if module is not None:
        if isinstance(key, getattr(module, native_name)):
            return
    else:
        from . import openssl_cli_provider
        if type(key) is getattr(openssl_cli_provider, test_name):
            return
    raise _deny(f"{native_name} required")


def _signature_message(statement: bytes, context: bytes) -> bytes:
    """Bind the exact versioned statement and local signature context."""
    if type(context) is not bytes or len(context) > 255:
        raise _deny("signature context must be at most 255 bytes")
    _validate_versioned_statement(statement)
    return SIGNATURE_DOMAIN + bytes([len(context)]) + context + statement


def sign_versioned_statement(
    statement: bytes,
    keys: HybridSigningPrivateKeys,
    *,
    context: bytes = SIGNATURE_CONTEXT,
) -> bytes:
    """Create the dual-signature envelope; both components sign the same statement message."""
    _guard("sign", "ML-DSA-65")
    _guard("classical-sign", "ECDSA-P256")
    if not isinstance(keys, HybridSigningPrivateKeys):
        raise _deny("hybrid signing private keys required")
    if not isinstance(keys.classical, ec.EllipticCurvePrivateKey) or not isinstance(keys.classical.curve, ec.SECP256R1):
        raise _deny("the classical signing key must be NIST P-256")
    _require_pqc_key(keys.mldsa, mldsa, "MLDSA65PrivateKey", "OpenSSLMLDSA65PrivateKey")
    message = _signature_message(statement, context)
    try:
        mldsa_signature = keys.mldsa.sign(message, context=context)
        _require_bytes(mldsa_signature, MLDSA65_SIGNATURE_BYTES, "ML-DSA-65 signature")
        classical_signature = keys.classical.sign(
            message, ec.ECDSA(hashes.SHA256())
        )
    except (UnsupportedAlgorithm, ValueError):
        raise CryptoError("hybrid statement signing failed") from None
    envelope = {
        "schema": SIGNATURE_ENVELOPE_SCHEMA,
        "suite": SIGNATURE_ALGORITHM,
        "statement_sha256": hashlib.sha256(statement).hexdigest(),
        "context": _b64url(context),
        "key_ids": {
            "mldsa": _fingerprint(keys.mldsa.public_key()),
            "classical": _fingerprint(keys.classical.public_key()),
        },
        "signatures": {
            "mldsa": _b64url(mldsa_signature),
            "classical": _b64url(classical_signature),
        },
    }
    return _canonical_json(envelope)


def verify_versioned_statement(
    statement: bytes,
    signature_envelope: bytes,
    keys: HybridSigningPublicKeys,
    *,
    expected_context: bytes = SIGNATURE_CONTEXT,
) -> bool:
    """Verify BOTH signature components over the same versioned statement. Either failure rejects."""
    _guard("verify", "ML-DSA-65")
    _guard("verify-classical-signature", "ECDSA-P256")
    if not isinstance(keys, HybridSigningPublicKeys):
        raise _deny("hybrid signing public keys required")
    if not isinstance(keys.classical, ec.EllipticCurvePublicKey) or not isinstance(keys.classical.curve, ec.SECP256R1):
        raise _deny("the classical verification key must be NIST P-256")
    _require_pqc_key(keys.mldsa, mldsa, "MLDSA65PublicKey", "OpenSSLMLDSA65PublicKey")
    if type(expected_context) is not bytes or len(expected_context) > 255:
        raise _deny("invalid expected signature context")
    _validate_versioned_statement(statement)
    envelope = _parse_canonical_json(signature_envelope, max_bytes=32 * 1024)
    required = {
        "schema", "suite", "statement_sha256", "context", "key_ids", "signatures"
    }
    if (
        not _is_record(envelope)
        or set(envelope) != required
        or envelope.get("schema") != SIGNATURE_ENVELOPE_SCHEMA
        or envelope.get("suite") != SIGNATURE_ALGORITHM
        or envelope.get("statement_sha256") != hashlib.sha256(statement).hexdigest()
    ):
        raise _deny("invalid hybrid signature envelope")
    key_ids = envelope.get("key_ids")
    signatures = envelope.get("signatures")
    if (
        not _is_record(key_ids)
        or set(key_ids) != {"mldsa", "classical"}
        or not _is_record(signatures)
        or set(signatures) != {"mldsa", "classical"}
        or key_ids["mldsa"] != _fingerprint(keys.mldsa)
        or key_ids["classical"] != _fingerprint(keys.classical)
    ):
        raise _deny("hybrid signature key binding mismatch")
    context = _unb64url(envelope.get("context"), minimum=0, maximum=255)
    if not secrets.compare_digest(context, expected_context):
        raise _deny("hybrid signature context mismatch")
    message = _signature_message(statement, context)
    mldsa_signature = _unb64url(
        signatures["mldsa"], minimum=MLDSA65_SIGNATURE_BYTES, maximum=MLDSA65_SIGNATURE_BYTES
    )
    classical_signature = _unb64url(signatures["classical"], minimum=1, maximum=256)
    try:
        keys.mldsa.verify(mldsa_signature, message, context=context)
        keys.classical.verify(
            classical_signature, message, ec.ECDSA(hashes.SHA256())
        )
    except (InvalidSignature, ValueError, UnsupportedAlgorithm):
        raise _deny("both hybrid signature components must verify") from None
    statement_digest = "sha256:" + hashlib.sha256(statement).hexdigest()
    try:
        _production_policy.assert_hybrid_signature_verification(
            True, True, statement_version=STATEMENT_SCHEMA,
            ml_dsa_statement_digest=statement_digest,
            classical_statement_digest=statement_digest,
        )
    except _production_policy.ProductionCryptoPolicyError:
        raise _deny("production signature policy rejected verification") from None
    return True


def _payload_aad(binding: CryptoBinding, purpose: str) -> bytes:
    if type(purpose) is not str or not 1 <= len(purpose) <= MAX_PAYLOAD_PURPOSE_CHARS:
        raise _deny("invalid payload purpose")
    try:
        purpose_bytes = purpose.encode("ascii")
    except UnicodeError:
        raise _deny("payload purpose must be ASCII") from None
    if any(byte < 33 or byte > 126 for byte in purpose_bytes):
        raise _deny("invalid payload purpose")
    return (
        PAYLOAD_DOMAIN
        + PRODUCTION_SUITE_ID.encode("ascii")
        + b"\x00"
        + binding.encode()
        + b"\x00"
        + purpose_bytes
    )


def _encode_payload_envelope(
    *, purpose: str, binding_sha256: str, nonce: str, ciphertext: str
) -> bytes:
    """One wire layout shared by the writer and its encoded-size budget."""
    return _canonical_json({
        "schema": PAYLOAD_ENVELOPE_SCHEMA,
        "suite": PRODUCTION_SUITE_ID,
        "algorithm": AES_ALGORITHM,
        "purpose": purpose,
        "binding_sha256": binding_sha256,
        "nonce": nonce,
        "ciphertext": ciphertext,
    })


# The cap bounds encoded JSON, not plaintext. The metadata template accounts for
# fixed fields and the worst allowed ASCII purpose (quotes/backslashes double in
# JSON). Only the binding digest is transmitted, regardless of binding text size.
# Add the exact unpadded Base64URL length of plaintext + the GCM authentication tag.
# Current v1 maximum: 462 metadata bytes + 87,403 ciphertext characters = 87,865.
MAX_PAYLOAD_ENVELOPE_BYTES = len(_encode_payload_envelope(
    purpose="\\" * MAX_PAYLOAD_PURPOSE_CHARS,
    binding_sha256="0" * 64,
    nonce=_b64url(b"\x00" * GCM_NONCE_BYTES),
    ciphertext="",
)) + _b64url_size(MAX_PAYLOAD_BYTES + GCM_TAG_BYTES)


def encrypt_payload(
    key: bytes,
    plaintext: bytes,
    binding: CryptoBinding,
    *,
    purpose: str,
) -> bytes:
    """AES-256-GCM payload encryption with suite, purpose and ObjectSpace AAD."""
    _guard("encrypt", AES_ALGORITHM)
    _require_bytes(key, AES_KEY_BYTES, "AES key")
    if type(plaintext) is not bytes or len(plaintext) > MAX_PAYLOAD_BYTES:
        raise _deny("invalid payload")
    if not isinstance(binding, CryptoBinding):
        raise _deny("trusted ObjectSpace binding required")
    nonce = secrets.token_bytes(GCM_NONCE_BYTES)
    aad = _payload_aad(binding, purpose)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, aad)
    return _encode_payload_envelope(
        purpose=purpose,
        binding_sha256=binding.digest().hex(),
        nonce=_b64url(nonce),
        ciphertext=_b64url(ciphertext),
    )


def decrypt_payload(
    key: bytes,
    envelope_bytes: bytes,
    binding: CryptoBinding,
    *,
    expected_purpose: str,
) -> bytes:
    _guard("decrypt", AES_ALGORITHM)
    _require_bytes(key, AES_KEY_BYTES, "AES key")
    if not isinstance(binding, CryptoBinding):
        raise _deny("trusted ObjectSpace binding required")
    envelope = _parse_canonical_json(envelope_bytes, max_bytes=MAX_PAYLOAD_ENVELOPE_BYTES)
    required = {
        "schema", "suite", "algorithm", "purpose", "binding_sha256", "nonce", "ciphertext"
    }
    if (
        not _is_record(envelope)
        or set(envelope) != required
        or envelope.get("schema") != PAYLOAD_ENVELOPE_SCHEMA
        or envelope.get("suite") != PRODUCTION_SUITE_ID
        or envelope.get("algorithm") != AES_ALGORITHM
        or envelope.get("purpose") != expected_purpose
        or envelope.get("binding_sha256") != binding.digest().hex()
    ):
        raise _deny("payload suite, purpose or binding mismatch")
    nonce = _unb64url(envelope["nonce"], minimum=GCM_NONCE_BYTES, maximum=GCM_NONCE_BYTES)
    ciphertext = _unb64url(
        envelope["ciphertext"],
        minimum=GCM_TAG_BYTES,
        maximum=MAX_PAYLOAD_BYTES + GCM_TAG_BYTES,
    )
    try:
        return AESGCM(key).decrypt(
            nonce, ciphertext, _payload_aad(binding, expected_purpose)
        )
    except (InvalidTag, ValueError):
        raise _deny("payload authentication failed") from None


@dataclass(frozen=True, slots=True)
class RecoveredShare:
    envelope_id: bytes
    index: int
    data: bytes = field(repr=False)


def _share_aad(
    envelope_id: bytes,
    index: int,
    recipient_fingerprint: bytes,
    kem_ciphertext: bytes,
    binding: CryptoBinding,
) -> bytes:
    return (
        SHARE_DOMAIN
        + envelope_id
        + bytes([index])
        + recipient_fingerprint
        + kem_ciphertext
        + binding.digest()
    )


def _share_wrapping_key(
    shared_secret: bytes,
    envelope_id: bytes,
    aad: bytes,
) -> bytes:
    _guard("derive", "HKDF-SHA256")
    _require_bytes(shared_secret, MLKEM_SHARED_SECRET_BYTES, "ML-KEM shared secret")
    return HKDF(
        algorithm=hashes.SHA256(),
        length=AES_KEY_BYTES,
        salt=envelope_id,
        info=hashlib.sha256(aad).digest(),
    ).derive(shared_secret)


def wrap_share(
    share: bytes,
    recipient_public_key: mlkem.MLKEM768PublicKey,
    binding: CryptoBinding,
    *,
    envelope_id: bytes,
    index: int,
) -> bytes:
    """Wrap one 32-byte Shamir share to an ML-KEM-768 recipient."""
    _guard("encapsulate", KEM_ALGORITHM)
    _guard("encrypt", AES_ALGORITHM)
    _require_bytes(share, SHARE_BYTES, "share")
    _require_bytes(envelope_id, 32, "envelope ID")
    if type(index) is not int or index not in (1, 2, 3):
        raise _deny("share index must be 1, 2 or 3")
    if not isinstance(binding, CryptoBinding):
        raise _deny("trusted ObjectSpace binding required")
    _require_pqc_key(recipient_public_key, mlkem, "MLKEM768PublicKey", "OpenSSLMLKEM768PublicKey")
    try:
        public_bytes = recipient_public_key.public_bytes_raw()
        if len(public_bytes) != MLKEM768_PUBLIC_BYTES:
            raise _deny("invalid ML-KEM-768 public key")
        recipient = hashlib.sha256(public_bytes).digest()
        shared_secret, kem_ciphertext = recipient_public_key.encapsulate()
        if len(kem_ciphertext) != MLKEM768_CIPHERTEXT_BYTES:
            raise _deny("invalid ML-KEM-768 ciphertext size")
        nonce = secrets.token_bytes(GCM_NONCE_BYTES)
        aad = _share_aad(envelope_id, index, recipient, kem_ciphertext, binding)
        wrapping_key = _share_wrapping_key(shared_secret, envelope_id, aad)
        ciphertext = AESGCM(wrapping_key).encrypt(nonce, share, aad)
    except (UnsupportedAlgorithm, ValueError):
        raise CryptoError("ML-KEM-768 share wrapping failed") from None
    packet = {
        "schema": SHARE_PACKET_SCHEMA,
        "suite": PRODUCTION_SUITE_ID,
        "kem": KEM_ALGORITHM,
        "aead": AES_ALGORITHM,
        "envelope_id": _b64url(envelope_id),
        "index": index,
        "recipient": recipient.hex(),
        "binding_sha256": binding.digest().hex(),
        "kem_ciphertext": _b64url(kem_ciphertext),
        "nonce": _b64url(nonce),
        "ciphertext": _b64url(ciphertext),
    }
    return _canonical_json(packet)


def unwrap_share(
    packet_bytes: bytes,
    recipient_private_key: mlkem.MLKEM768PrivateKey,
    binding: CryptoBinding,
) -> RecoveredShare:
    """Decapsulate and authenticate a wrapped share; no plaintext fallback."""
    _guard("decapsulate", KEM_ALGORITHM)
    _guard("decrypt", AES_ALGORITHM)
    _require_pqc_key(recipient_private_key, mlkem, "MLKEM768PrivateKey", "OpenSSLMLKEM768PrivateKey")
    if not isinstance(binding, CryptoBinding):
        raise _deny("trusted ObjectSpace binding required")
    packet = _parse_canonical_json(packet_bytes, max_bytes=8192)
    required = {
        "schema", "suite", "kem", "aead", "envelope_id", "index", "recipient",
        "binding_sha256", "kem_ciphertext", "nonce", "ciphertext",
    }
    if (
        not _is_record(packet)
        or set(packet) != required
        or packet.get("schema") != SHARE_PACKET_SCHEMA
        or packet.get("suite") != PRODUCTION_SUITE_ID
        or packet.get("kem") != KEM_ALGORITHM
        or packet.get("aead") != AES_ALGORITHM
        or packet.get("index") not in (1, 2, 3)
        or type(packet.get("index")) is not int
        or packet.get("binding_sha256") != binding.digest().hex()
    ):
        raise _deny("invalid or downgraded share packet")
    envelope_id = _unb64url(packet["envelope_id"], minimum=32, maximum=32)
    kem_ciphertext = _unb64url(
        packet["kem_ciphertext"],
        minimum=MLKEM768_CIPHERTEXT_BYTES,
        maximum=MLKEM768_CIPHERTEXT_BYTES,
    )
    nonce = _unb64url(packet["nonce"], minimum=GCM_NONCE_BYTES, maximum=GCM_NONCE_BYTES)
    ciphertext = _unb64url(packet["ciphertext"], minimum=SHARE_BYTES + GCM_TAG_BYTES, maximum=SHARE_BYTES + GCM_TAG_BYTES)
    try:
        public_bytes = recipient_private_key.public_key().public_bytes_raw()
        _require_bytes(public_bytes, MLKEM768_PUBLIC_BYTES, "ML-KEM-768 public key")
        expected_recipient = hashlib.sha256(public_bytes).digest()
        if packet["recipient"] != expected_recipient.hex():
            raise _deny("share recipient key mismatch")
        recipient = expected_recipient
        aad = _share_aad(
            envelope_id, packet["index"], recipient, kem_ciphertext, binding
        )
        shared_secret = recipient_private_key.decapsulate(kem_ciphertext)
        wrapping_key = _share_wrapping_key(shared_secret, envelope_id, aad)
        plaintext = AESGCM(wrapping_key).decrypt(nonce, ciphertext, aad)
    except CryptoError:
        raise
    except (InvalidTag, UnsupportedAlgorithm, ValueError):
        raise _deny("share transport authentication failed") from None
    _require_bytes(plaintext, SHARE_BYTES, "recovered share")
    return RecoveredShare(envelope_id, packet["index"], plaintext)


__all__ = [
    "AES_ALGORITHM",
    "CryptoBinding",
    "CryptoError",
    "HybridSigningPrivateKeys",
    "HybridSigningPublicKeys",
    "PRODUCTION_SUITE_ID",
    "RecoveredShare",
    "SIGNATURE_ALGORITHM",
    "SuiteNegotiationError",
    "TLS_HYBRID_GROUP",
    "TLS_VERSION",
    "decrypt_payload",
    "encode_suite_selection_statement",
    "encode_versioned_statement",
    "encrypt_payload",
    "generate_hybrid_signing_keys",
    "generate_mlkem768_keypair",
    "public_signing_keys",
    "select_production_suite",
    "sign_versioned_statement",
    "unwrap_share",
    "validate_tls13_hybrid_metadata",
    "verify_versioned_statement",
    "wrap_share",
]
