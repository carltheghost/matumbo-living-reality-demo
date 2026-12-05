"""Key lifecycle, threshold recovery, and signed relic history for maTumbo.

This module orchestrates crypto_lab.production_crypto. It does not implement
ML-KEM, ML-DSA, ECDSA, AES-GCM, HKDF, or the Ω research graph.

Production deployments MUST supply:
- a private-key custody adapter (KMS/HSM or equivalent) for signing keys;
- three separately administered custody adapters for recipient private keys
  and encrypted share packets;
- a trusted, monotonic checkpoint authority for accepted history and epochs.

Three adapter objects or three files do not prove three independent
organizations. The host must provision separate operators, credentials,
storage, authentication and release authorization.

Two-of-three Shamir is a custody/availability rule, not three times the
cipher strength. It splits one 32-byte content key into three shares; any two
reconstruct it. It does not strengthen AES-256-GCM.

Morphogenic Cipher Ω and Ω-Shield remain experimental research. They are
never imported here and never become the production lock.
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Mapping, Protocol, Sequence

from cryptography.hazmat.primitives import serialization

from .production_crypto import (
    AES_KEY_BYTES,
    CryptoBinding,
    CryptoError,
    HybridSigningPrivateKeys,
    HybridSigningPublicKeys,
    PRODUCTION_SUITE_ID,
    RecoveredShare,
    decrypt_payload,
    encode_versioned_statement,
    encrypt_payload,
    MLKEM768_PUBLIC_BYTES,
    sign_versioned_statement,
    unwrap_share,
    verify_versioned_statement,
    wrap_share,
)


ZERO_DIGEST = "0" * 64
KEY_STATUS_ACTIVE = "active"
KEY_STATUS_RETIRED = "retired"
KEY_STATUS_REVOKED = "revoked"
KEY_STATUSES = frozenset((KEY_STATUS_ACTIVE, KEY_STATUS_RETIRED, KEY_STATUS_REVOKED))
SHARE_COUNT = 3
SHARE_THRESHOLD = 2
CONTENT_KEY_BYTES = 32
HISTORY_KINDS = frozenset((
    "relic-sealed",
    "accepted-revision",
    "bond-recovered",
    "bond-frozen",
))


class KeyRecoveryError(ValueError):
    """Uniform fail-closed error for key lifecycle and recovery operations."""


class CustodyError(KeyRecoveryError):
    """A host custody service failed or denied an operation."""


class EpochMismatch(KeyRecoveryError):
    """Local key state and the independently trusted key epoch disagree."""


class StaleHistory(KeyRecoveryError):
    """The expected accepted-history revision is no longer current."""


class RollbackDetected(KeyRecoveryError):
    """A backup is older than, or conflicts with, the trusted latest checkpoint."""


class RecoveryDenied(KeyRecoveryError):
    """Current policy/key epochs or custody authorization do not permit recovery."""


def _deny(message: str = "key recovery request rejected") -> KeyRecoveryError:
    return KeyRecoveryError(message)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _identifier(value: Any, field: str) -> str:
    if (
        type(value) is not str
        or not 1 <= len(value) <= 160
        or value != value.strip()
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in value)
    ):
        raise _deny("invalid " + field)
    return value


def _canonical_json(value: Any) -> bytes:
    try:
        return json.dumps(
            value,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        ).encode("utf-8")
    except (TypeError, ValueError, UnicodeError, RecursionError):
        raise _deny("invalid canonical record") from None


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(value: str) -> bytes:
    if type(value) is not str:
        raise _deny("invalid public-key encoding")
    try:
        result = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (ValueError, UnicodeError):
        raise _deny("invalid public-key encoding") from None
    if _b64(result) != value:
        raise _deny("non-canonical public-key encoding")
    return result


def _public_der(key: Any) -> bytes:
    try:
        return key.public_bytes(
            serialization.Encoding.DER,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    except (AttributeError, TypeError, ValueError):
        raise _deny("unsupported public key") from None


def _load_public_der(data: bytes) -> Any:
    try:
        return serialization.load_der_public_key(data)
    except (TypeError, ValueError):
        raise _deny("invalid stored public key") from None


def _digest_record(statement: bytes, signature_envelope: bytes) -> str:
    return hashlib.sha256(statement + b"\x00" + signature_envelope).hexdigest()


@dataclass(frozen=True, slots=True)
class KeyRecord:
    key_id: str
    purpose: str
    algorithm: str
    version: int
    custody_id: str
    key_ref: str
    public_material: Mapping[str, str]
    status: str
    created_at: str
    custodian_id: str | None = None


@dataclass(frozen=True, slots=True)
class Share:
    envelope_id: bytes
    index: int
    data: bytes

    def __post_init__(self) -> None:
        if (
            type(self.envelope_id) is not bytes
            or len(self.envelope_id) != 32
            or type(self.index) is not int
            or self.index not in (1, 2, 3)
            or type(self.data) is not bytes
            or len(self.data) != CONTENT_KEY_BYTES
        ):
            raise _deny("malformed Shamir share")


@dataclass(frozen=True, slots=True)
class CustodiedSharePacket:
    custodian_id: str
    envelope_id: bytes
    share_index: int
    key_id: str
    packet: bytes


@dataclass(frozen=True, slots=True)
class CustodyShareRef:
    custodian_id: str
    share_index: int
    key_id: str


@dataclass(frozen=True, slots=True)
class RecoveryEnvelope:
    envelope_id: bytes
    binding: CryptoBinding
    shares: tuple[CustodyShareRef, ...]

    def __post_init__(self) -> None:
        if type(self.envelope_id) is not bytes or len(self.envelope_id) != 32:
            raise _deny("invalid recovery envelope ID")
        if not isinstance(self.binding, CryptoBinding):
            raise _deny("trusted ObjectSpace binding required")
        if len(self.shares) != SHARE_COUNT:
            raise _deny("a recovery envelope requires exactly three shares")
        if {item.share_index for item in self.shares} != {1, 2, 3}:
            raise _deny("recovery share indices must be exactly 1, 2 and 3")
        if len({item.custodian_id for item in self.shares}) != SHARE_COUNT:
            raise _deny("recovery shares require three distinct custodians")


@dataclass(frozen=True, slots=True)
class AcceptedRecord:
    object_id: str
    revision: int
    event_id: str
    digest: str
    previous_digest: str
    statement: bytes
    signature_envelope: bytes
    signing_key_id: str
    signing_key_version: int
    accepted_at: str


@dataclass(frozen=True, slots=True)
class TrustedCheckpoint:
    object_id: str
    revision: int
    digest: str
    policy_epoch: int
    key_epoch: int
    statement: bytes
    signature_envelope: bytes
    signing_key_id: str
    signing_key_version: int
    accepted_at: str


@dataclass(frozen=True, slots=True)
class FrozenRelic:
    """Immutable reference to an accepted, signed frozen-bond record."""

    record: AcceptedRecord


class PrivateKeyCustody(Protocol):
    """KMS/HSM boundary. Private material is generated and retained inside custody.

    load_private_key must return a non-exportable signing/decapsulation handle,
    not serialized private-key bytes.
    """

    custody_id: str

    def load_private_key(self, key_ref: str, purpose: str) -> Any: ...
    def set_private_key_status(self, key_ref: str, purpose: str, status: str) -> None: ...


class SigningKeyCustody(PrivateKeyCustody, Protocol):
    """Owner signing-key service; generates ML-DSA-65 and P-256 inside the KMS/HSM."""

    def generate_signing_keypair(
        self, key_ref: str, purpose: str
    ) -> HybridSigningPublicKeys: ...


class ShareCustodian(PrivateKeyCustody, Protocol):
    """One independently administered ML-KEM key and encrypted-share service.

    Production store/release/delete implementations receive only the grant
    scoped to their own custodian ID. They must verify its issuer/signature,
    object and compartment, recipient, action, audience, current policy epoch
    and validity window using that service's own credentials and policy.
    A shared caller-supplied boolean is not an authorization service.
    """

    custodian_id: str
    provider_id: str
    authority_domain: str

    def generate_mlkem768_keypair(self, key_ref: str, purpose: str) -> Any: ...

    def store_share_packet(
        self,
        envelope_id: bytes,
        share_index: int,
        key_id: str,
        packet: bytes,
        *,
        actor: str,
        authorization: Mapping[str, Any],
    ) -> None: ...

    def release_share_packet(
        self,
        envelope_id: bytes,
        share_index: int,
        *,
        actor: str,
        authorization: Mapping[str, Any],
    ) -> CustodiedSharePacket: ...

    def delete_share_packet(
        self,
        envelope_id: bytes,
        share_index: int,
        *,
        actor: str,
        authorization: Mapping[str, Any],
    ) -> None:
        """Idempotently abort one staged packet; raise if deletion is unconfirmed."""
        ...


class TrustedCheckpointAuthority(Protocol):
    """External monotonic authority, not the application SQLite database.

    Implementations must authenticate callers, enforce compare-and-swap,
    persist accepted signed records, and protect the latest pointer from
    rollback. It must expose the current policy and key epochs independently
    of the backup being restored.
    """

    def current_epochs(self) -> tuple[int, int]: ...
    def advance_key_epoch(self, expected: int, new_epoch: int, *, actor: str) -> bool: ...
    def read_latest(self, object_id: str) -> TrustedCheckpoint | None: ...
    # Production implementations must authenticate the actor, verify the
    # registered signing-key identity and both signatures, then perform a
    # linearizable monotonic compare-and-swap.
    def compare_and_advance(
        self,
        object_id: str,
        expected_revision: int,
        expected_digest: str,
        checkpoint: TrustedCheckpoint,
        *,
        actor: str,
    ) -> bool: ...
    def read_records_after(
        self,
        object_id: str,
        revision: int,
        digest: str,
    ) -> Sequence[AcceptedRecord]: ...


class SQLiteKeyRegistry:
    """Local metadata and append-only journal; never stores private key bytes.

    This registry is not the trusted checkpoint authority and is not a KMS.
    Restores must be checked against TrustedCheckpointAuthority before use.
    """

    def __init__(self, connection: sqlite3.Connection):
        if not isinstance(connection, sqlite3.Connection):
            raise TypeError("SQLite connection required")
        self._db = connection
        self._lock = threading.RLock()
        self._db.execute("PRAGMA foreign_keys=ON")
        self._db.executescript(
            """
            CREATE TABLE IF NOT EXISTS crypto_meta (
                name TEXT PRIMARY KEY,
                value INTEGER NOT NULL
            );
            INSERT OR IGNORE INTO crypto_meta(name, value) VALUES ('key_epoch', 0);

            CREATE TABLE IF NOT EXISTS crypto_key_records (
                key_id TEXT PRIMARY KEY,
                purpose TEXT NOT NULL,
                algorithm TEXT NOT NULL,
                version INTEGER NOT NULL,
                custody_id TEXT NOT NULL,
                custodian_id TEXT,
                key_ref TEXT NOT NULL,
                public_material TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('active','retired','revoked')),
                created_at TEXT NOT NULL,
                UNIQUE(purpose, version)
            );
            CREATE UNIQUE INDEX IF NOT EXISTS crypto_one_active_key_per_purpose
                ON crypto_key_records(purpose) WHERE status='active';

            CREATE TABLE IF NOT EXISTS crypto_key_events (
                sequence INTEGER PRIMARY KEY AUTOINCREMENT,
                event_id TEXT NOT NULL UNIQUE,
                key_id TEXT NOT NULL,
                purpose TEXT NOT NULL,
                action TEXT NOT NULL,
                actor TEXT NOT NULL,
                at TEXT NOT NULL,
                details TEXT NOT NULL
            );
            CREATE TRIGGER IF NOT EXISTS crypto_key_events_no_update
                BEFORE UPDATE ON crypto_key_events
                BEGIN SELECT RAISE(ABORT, 'key events are append-only'); END;
            CREATE TRIGGER IF NOT EXISTS crypto_key_events_no_delete
                BEFORE DELETE ON crypto_key_events
                BEGIN SELECT RAISE(ABORT, 'key events are append-only'); END;
            CREATE TRIGGER IF NOT EXISTS crypto_key_records_no_delete
                BEFORE DELETE ON crypto_key_records
                BEGIN SELECT RAISE(ABORT, 'key records are retained'); END;
            CREATE TRIGGER IF NOT EXISTS crypto_key_records_immutable
                BEFORE UPDATE OF key_id,purpose,algorithm,version,custody_id,
                                 custodian_id,key_ref,public_material,created_at
                ON crypto_key_records
                BEGIN SELECT RAISE(ABORT, 'key metadata is immutable'); END;

            CREATE TABLE IF NOT EXISTS accepted_relic_history (
                object_id TEXT NOT NULL,
                revision INTEGER NOT NULL,
                event_id TEXT NOT NULL UNIQUE,
                digest TEXT NOT NULL,
                previous_digest TEXT NOT NULL,
                statement BLOB NOT NULL,
                signature_envelope BLOB NOT NULL,
                signing_key_id TEXT NOT NULL,
                signing_key_version INTEGER NOT NULL,
                accepted_at TEXT NOT NULL,
                PRIMARY KEY(object_id, revision)
            );
            CREATE TRIGGER IF NOT EXISTS accepted_relic_history_no_update
                BEFORE UPDATE ON accepted_relic_history
                BEGIN SELECT RAISE(ABORT, 'accepted relic history is append-only'); END;
            CREATE TRIGGER IF NOT EXISTS accepted_relic_history_no_delete
                BEFORE DELETE ON accepted_relic_history
                BEGIN SELECT RAISE(ABORT, 'accepted relic history is append-only'); END;
            """
        )

    @contextmanager
    def _transaction(self):
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                yield
                self._db.commit()
            except Exception:
                self._db.rollback()
                raise

    @property
    def key_epoch(self) -> int:
        row = self._db.execute(
            "SELECT value FROM crypto_meta WHERE name='key_epoch'"
        ).fetchone()
        return int(row[0])

    def _bump_epoch(self) -> tuple[int, int]:
        before = self.key_epoch
        after = before + 1
        self._db.execute(
            "UPDATE crypto_meta SET value=? WHERE name='key_epoch'", (after,)
        )
        return before, after

    def _event(self, key_id: str, purpose: str, action: str, actor: str, details: Mapping[str, Any]) -> None:
        self._db.execute(
            """INSERT INTO crypto_key_events
               (event_id,key_id,purpose,action,actor,at,details)
               VALUES (?,?,?,?,?,?,?)""",
            (
                "kev_" + secrets.token_hex(16),
                key_id,
                purpose,
                actor,
                action,
                _utc_now(),
                _canonical_json(dict(details)).decode("utf-8"),
            ),
        )

    def register_rotated_key(
        self,
        *,
        key_id: str,
        purpose: str,
        algorithm: str,
        custody_id: str,
        custodian_id: str | None,
        key_ref: str,
        public_material: Mapping[str, str],
        actor: str,
    ) -> tuple[KeyRecord, int, int]:
        for name, value in (
            ("key ID", key_id),
            ("key purpose", purpose),
            ("key algorithm", algorithm),
            ("custody ID", custody_id),
            ("key reference", key_ref),
            ("actor", actor),
        ):
            _identifier(value, name)
        if custodian_id is not None:
            _identifier(custodian_id, "custodian ID")
        encoded_public = _canonical_json(dict(public_material)).decode("utf-8")
        with self._transaction():
            row = self._db.execute(
                "SELECT COALESCE(MAX(version),0) FROM crypto_key_records WHERE purpose=?",
                (purpose,),
            ).fetchone()
            version = int(row[0]) + 1
            old = self._db.execute(
                "SELECT key_id FROM crypto_key_records WHERE purpose=? AND status='active'",
                (purpose,),
            ).fetchone()
            if old:
                old_id = old[0]
                self._db.execute(
                    "UPDATE crypto_key_records SET status='retired' WHERE key_id=?",
                    (old_id,),
                )
                self._event(old_id, purpose, "retired-by-rotation", actor, {"replacement": key_id})
            created = _utc_now()
            self._db.execute(
                """INSERT INTO crypto_key_records
                   (key_id,purpose,algorithm,version,custody_id,custodian_id,
                    key_ref,public_material,status,created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (
                    key_id, purpose, algorithm, version, custody_id, custodian_id,
                    key_ref, encoded_public, KEY_STATUS_ACTIVE, created,
                ),
            )
            self._event(key_id, purpose, "generated-and-activated", actor, {"version": version})
            before, after = self._bump_epoch()
        return self.get_key(key_id), before, after

    def get_key(self, key_id: str) -> KeyRecord:
        row = self._db.execute(
            """SELECT key_id,purpose,algorithm,version,custody_id,custodian_id,
                      key_ref,public_material,status,created_at
               FROM crypto_key_records WHERE key_id=?""",
            (key_id,),
        ).fetchone()
        if row is None:
            raise _deny("unknown key ID")
        return KeyRecord(
            row[0], row[1], row[2], int(row[3]), row[4], row[6],
            json.loads(row[7]), row[8], row[9], row[5],
        )

    def active_key(self, purpose: str) -> KeyRecord:
        row = self._db.execute(
            "SELECT key_id FROM crypto_key_records WHERE purpose=? AND status='active'",
            (purpose,),
        ).fetchone()
        if row is None:
            raise _deny("no active key for purpose")
        return self.get_key(row[0])

    def list_keys(self, purpose: str | None = None) -> tuple[KeyRecord, ...]:
        if purpose is None:
            rows = self._db.execute(
                "SELECT key_id FROM crypto_key_records ORDER BY purpose,version"
            ).fetchall()
        else:
            rows = self._db.execute(
                "SELECT key_id FROM crypto_key_records WHERE purpose=? ORDER BY version",
                (purpose,),
            ).fetchall()
        return tuple(self.get_key(row[0]) for row in rows)

    def transition_key(self, key_id: str, status: str, actor: str, reason: str) -> tuple[KeyRecord, int, int]:
        if status not in (KEY_STATUS_RETIRED, KEY_STATUS_REVOKED):
            raise _deny("unsupported key lifecycle transition")
        _identifier(actor, "actor")
        _identifier(reason, "transition reason")
        with self._transaction():
            row = self._db.execute(
                "SELECT purpose,status FROM crypto_key_records WHERE key_id=?",
                (key_id,),
            ).fetchone()
            if row is None:
                raise _deny("unknown key ID")
            purpose, current = row
            if current == status:
                raise _deny("key already has requested status")
            if current == KEY_STATUS_REVOKED or (current == KEY_STATUS_RETIRED and status == KEY_STATUS_RETIRED):
                raise _deny("invalid key lifecycle transition")
            self._db.execute(
                "UPDATE crypto_key_records SET status=? WHERE key_id=?",
                (status, key_id),
            )
            self._event(key_id, purpose, status, actor, {"reason": reason, "previous_status": current})
            before, after = self._bump_epoch()
        return self.get_key(key_id), before, after

    def append_history(self, record: AcceptedRecord) -> None:
        with self._transaction():
            existing = self._db.execute(
                "SELECT digest FROM accepted_relic_history WHERE event_id=?",
                (record.event_id,),
            ).fetchone()
            if existing:
                if existing[0] == record.digest:
                    return
                raise _deny("history event ID collision")
            head = self._db.execute(
                """SELECT revision,digest FROM accepted_relic_history
                   WHERE object_id=? ORDER BY revision DESC LIMIT 1""",
                (record.object_id,),
            ).fetchone()
            expected_revision = 0 if head is None else int(head[0])
            expected_digest = ZERO_DIGEST if head is None else head[1]
            if record.revision != expected_revision + 1 or record.previous_digest != expected_digest:
                raise StaleHistory("local accepted history is not at the trusted predecessor")
            self._db.execute(
                """INSERT INTO accepted_relic_history
                   (object_id,revision,event_id,digest,previous_digest,statement,
                    signature_envelope,signing_key_id,signing_key_version,accepted_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (
                    record.object_id, record.revision, record.event_id, record.digest,
                    record.previous_digest, record.statement, record.signature_envelope,
                    record.signing_key_id, record.signing_key_version, record.accepted_at,
                ),
            )

    def history(self, object_id: str) -> tuple[AcceptedRecord, ...]:
        rows = self._db.execute(
            """SELECT object_id,revision,event_id,digest,previous_digest,statement,
                      signature_envelope,signing_key_id,signing_key_version,accepted_at
               FROM accepted_relic_history WHERE object_id=? ORDER BY revision""",
            (object_id,),
        ).fetchall()
        return tuple(AcceptedRecord(*row[:5], bytes(row[5]), bytes(row[6]), row[7], int(row[8]), row[9]) for row in rows)


class KeyLifecycleManager:
    """Generates/rotates metadata while private key custody stays host-controlled."""

    def __init__(
        self,
        registry: SQLiteKeyRegistry,
        signing_custody: SigningKeyCustody,
        custodians: Sequence[ShareCustodian],
        epoch_authority: TrustedCheckpointAuthority,
        *,
        allow_test_adapters: bool = False,
    ):
        if not isinstance(registry, SQLiteKeyRegistry):
            raise CustodyError("a local SQLite key registry is required")
        if signing_custody is None or custodians is None or epoch_authority is None:
            raise CustodyError(
                "owner KMS/HSM, all three share custodians, and trusted checkpoint authority are required"
            )
        try:
            custodians = tuple(custodians)
        except TypeError:
            raise CustodyError("three explicit share-custody services are required") from None
        if len(custodians) != SHARE_COUNT or any(item is None for item in custodians):
            raise CustodyError("exactly three configured share-custody services are required")
        if type(allow_test_adapters) is not bool:
            raise CustodyError("test-adapter opt-in must be an explicit boolean")

        services = (signing_custody, *custodians, epoch_authority)
        if len({id(service) for service in services}) != len(services):
            raise CustodyError("signing, share-custody, and checkpoint services must be distinct instances")
        if allow_test_adapters:
            if any(getattr(service, "TEST_ONLY", False) is not True for service in services):
                raise CustodyError("test mode accepts only explicitly test-only adapters")
        elif any(
            getattr(service, "TEST_ONLY", False) is True
            or getattr(service, "PRODUCTION_READY", False) is not True
            for service in services
        ):
            raise CustodyError(
                "production mode requires explicitly provisioned KMS/HSM, three production custodians, and a production checkpoint authority; test adapters are disabled"
            )

        required_methods = (
            (signing_custody, ("generate_signing_keypair", "load_private_key", "set_private_key_status"), "signing KMS/HSM"),
            *(
                (custodian, ("generate_mlkem768_keypair", "load_private_key", "set_private_key_status", "store_share_packet", "release_share_packet", "delete_share_packet"), "share custodian")
                for custodian in custodians
            ),
            (epoch_authority, ("current_epochs", "advance_key_epoch", "read_latest", "compare_and_advance", "read_records_after"), "trusted checkpoint authority"),
        )
        for service, methods, label in required_methods:
            for method in methods:
                if not callable(getattr(service, method, None)):
                    raise CustodyError(label + " is missing required operation: " + method)

        for name in ("custodian_id", "provider_id", "authority_domain"):
            values = [_identifier(getattr(c, name, None), name) for c in custodians]
            if len(set(values)) != SHARE_COUNT:
                raise CustodyError("three distinct " + name + " values are required")
        _identifier(getattr(signing_custody, "custody_id", None), "signing custody ID")

        self.registry = registry
        self.signing_custody = signing_custody
        self.custodians = {c.custodian_id: c for c in custodians}
        self.epoch_authority = epoch_authority
        self.allow_test_adapters = allow_test_adapters

    def _sync_epoch(self, before: int, after: int, actor: str) -> None:
        try:
            advanced = self.epoch_authority.advance_key_epoch(before, after, actor=actor)
        except Exception:
            raise EpochMismatch("trusted key epoch service is unavailable; key operations are frozen") from None
        if not advanced:
            raise EpochMismatch("trusted key epoch did not advance; key operations are frozen")
        self.assert_epoch_synced()

    def assert_epoch_synced(self) -> None:
        try:
            _policy_epoch, trusted_key_epoch = self.epoch_authority.current_epochs()
        except Exception:
            raise EpochMismatch("trusted checkpoint authority is unavailable; key operations are frozen") from None
        if trusted_key_epoch != self.registry.key_epoch:
            raise EpochMismatch("local key registry differs from trusted key epoch")

    @staticmethod
    def _quarantine_unregistered_key(
        custody: PrivateKeyCustody, key_ref: str, purpose: str, label: str
    ) -> None:
        try:
            custody.set_private_key_status(key_ref, purpose, KEY_STATUS_REVOKED)
        except Exception:
            raise CustodyError(
                label + " created an unregistered key that could not be revoked; manual quarantine is required"
            ) from None

    def initialize(self, actor: str) -> tuple[KeyRecord, ...]:
        created: list[KeyRecord] = []
        try:
            self.registry.active_key("relic-signing")
        except KeyRecoveryError:
            created.append(self.create_signing_key(actor))
        for custodian_id in self.custodians:
            try:
                self.registry.active_key("share-recipient:" + custodian_id)
            except KeyRecoveryError:
                created.append(self.create_custodian_key(custodian_id, actor))
        self.assert_epoch_synced()
        return tuple(created)

    def create_signing_key(self, actor: str) -> KeyRecord:
        _identifier(actor, "actor")
        self.assert_epoch_synced()
        try:
            previous = self.registry.active_key("relic-signing")
        except KeyRecoveryError:
            previous = None
        key_id = "key_" + secrets.token_hex(16)
        key_ref = "ref_" + secrets.token_urlsafe(24)
        purpose = "relic-signing"
        try:
            public = self.signing_custody.generate_signing_keypair(key_ref, purpose)
        except Exception:
            raise CustodyError("signing KMS/HSM failed to generate and retain the key") from None
        try:
            if (
                not isinstance(public, HybridSigningPublicKeys)
                or not callable(getattr(public.mldsa, "verify", None))
                or not callable(getattr(public.classical, "verify", None))
                or getattr(getattr(public.classical, "curve", None), "name", None) != "secp256r1"
            ):
                raise CustodyError("signing KMS/HSM returned invalid ML-DSA-65/P-256 public keys")
            material = {
                "mldsa_spki": _b64(_public_der(public.mldsa)),
                "classical_spki": _b64(_public_der(public.classical)),
            }
            record, before, after = self.registry.register_rotated_key(
                key_id=key_id,
                purpose=purpose,
                algorithm="ML-DSA-65+ECDSA-P256-SHA256",
                custody_id=self.signing_custody.custody_id,
                custodian_id=None,
                key_ref=key_ref,
                public_material=material,
                actor=actor,
            )
        except Exception:
            self._quarantine_unregistered_key(
                self.signing_custody, key_ref, purpose, "signing KMS/HSM"
            )
            raise CustodyError(
                "signing KMS/HSM key could not be registered; generated key was revoked"
            ) from None
        if previous is not None:
            try:
                self.signing_custody.set_private_key_status(
                    previous.key_ref, previous.purpose, KEY_STATUS_RETIRED
                )
            except Exception:
                raise EpochMismatch(
                    "new signing key is registered but prior-key retirement is unconfirmed; key operations are frozen"
                ) from None
        self._sync_epoch(before, after, actor)
        return record

    def rotate_signing_key(self, actor: str) -> KeyRecord:
        return self.create_signing_key(actor)

    def create_custodian_key(self, custodian_id: str, actor: str) -> KeyRecord:
        _identifier(actor, "actor")
        custodian = self._custodian(custodian_id)
        self.assert_epoch_synced()
        purpose = "share-recipient:" + custodian_id
        try:
            previous = self.registry.active_key(purpose)
        except KeyRecoveryError:
            previous = None
        key_id = "key_" + secrets.token_hex(16)
        key_ref = "ref_" + secrets.token_urlsafe(24)
        try:
            public = custodian.generate_mlkem768_keypair(key_ref, purpose)
        except Exception:
            raise CustodyError("share custodian failed to generate and retain its ML-KEM-768 key") from None
        try:
            if (
                not callable(getattr(public, "public_bytes_raw", None))
                or not callable(getattr(public, "encapsulate", None))
            ):
                raise CustodyError("share custodian returned an invalid ML-KEM-768 public key")
            if len(public.public_bytes_raw()) != MLKEM768_PUBLIC_BYTES:
                raise CustodyError("share custodian returned an invalid ML-KEM-768 public-key size")
            material = {"public_spki": _b64(_public_der(public))}
            record, before, after = self.registry.register_rotated_key(
                key_id=key_id,
                purpose=purpose,
                algorithm="ML-KEM-768",
                custody_id=custodian.provider_id,
                custodian_id=custodian_id,
                key_ref=key_ref,
                public_material=material,
                actor=actor,
            )
        except Exception:
            self._quarantine_unregistered_key(
                custodian, key_ref, purpose, "share custodian"
            )
            raise CustodyError(
                "share custodian key could not be registered; generated key was revoked"
            ) from None
        if previous is not None:
            try:
                custodian.set_private_key_status(
                    previous.key_ref, previous.purpose, KEY_STATUS_RETIRED
                )
            except Exception:
                raise EpochMismatch(
                    "new custodian key is registered but prior-key retirement is unconfirmed; key operations are frozen"
                ) from None
        self._sync_epoch(before, after, actor)
        return record

    def rotate_custodian_key(self, custodian_id: str, actor: str) -> KeyRecord:
        return self.create_custodian_key(custodian_id, actor)

    def retire_key(self, key_id: str, actor: str, reason: str) -> KeyRecord:
        record = self.registry.get_key(key_id)
        custodian = self._custodian(record.custodian_id) if record.custodian_id else self.signing_custody
        updated, before, after = self.registry.transition_key(
            key_id, KEY_STATUS_RETIRED, actor, reason
        )
        try:
            custodian.set_private_key_status(record.key_ref, record.purpose, KEY_STATUS_RETIRED)
        except Exception:
            raise EpochMismatch(
                "local key retirement is recorded but custody did not confirm it; key operations are frozen"
            ) from None
        self._sync_epoch(before, after, actor)
        return updated

    def revoke_key(self, key_id: str, actor: str, reason: str) -> KeyRecord:
        record = self.registry.get_key(key_id)
        custodian = self._custodian(record.custodian_id) if record.custodian_id else self.signing_custody
        updated, before, after = self.registry.transition_key(
            key_id, KEY_STATUS_REVOKED, actor, reason
        )
        try:
            custodian.set_private_key_status(record.key_ref, record.purpose, KEY_STATUS_REVOKED)
        except Exception:
            raise EpochMismatch(
                "local key revocation is recorded but custody did not confirm it; key operations are frozen"
            ) from None
        self._sync_epoch(before, after, actor)
        return updated

    def active_signing_key(self) -> KeyRecord:
        self.assert_epoch_synced()
        return self.registry.active_key("relic-signing")

    def load_signing_private(self, key_id: str | None = None) -> HybridSigningPrivateKeys:
        self.assert_epoch_synced()
        record = self.registry.active_key("relic-signing") if key_id is None else self.registry.get_key(key_id)
        if record.purpose != "relic-signing" or record.status != KEY_STATUS_ACTIVE:
            raise _deny("only the active signing key may sign new statements")
        value = self.signing_custody.load_private_key(record.key_ref, record.purpose)
        if not isinstance(value, HybridSigningPrivateKeys):
            raise CustodyError("signing custody returned an invalid key handle")
        return value

    def signing_public(self, key_id: str) -> HybridSigningPublicKeys:
        record = self.registry.get_key(key_id)
        if record.purpose != "relic-signing":
            raise _deny("key is not a relic signing key")
        return HybridSigningPublicKeys(
            _load_public_der(_unb64(record.public_material["mldsa_spki"])),
            _load_public_der(_unb64(record.public_material["classical_spki"])),
        )

    def active_custodian_key(self, custodian_id: str) -> KeyRecord:
        self.assert_epoch_synced()
        return self.registry.active_key("share-recipient:" + custodian_id)

    def custodian_public(self, key_id: str) -> Any:
        record = self.registry.get_key(key_id)
        if record.algorithm != "ML-KEM-768" or record.status != KEY_STATUS_ACTIVE:
            raise _deny("an active ML-KEM-768 key is required for new share wrapping")
        return _load_public_der(_unb64(record.public_material["public_spki"]))

    def load_custodian_private(self, key_id: str) -> Any:
        self.assert_epoch_synced()
        record = self.registry.get_key(key_id)
        if (
            record.algorithm != "ML-KEM-768"
            or record.status not in (KEY_STATUS_ACTIVE, KEY_STATUS_RETIRED)
            or not record.custodian_id
        ):
            raise _deny("ML-KEM key is revoked or unavailable")
        custodian = self._custodian(record.custodian_id)
        private_key = custodian.load_private_key(record.key_ref, record.purpose)
        if (
            not callable(getattr(private_key, "public_key", None))
            or not callable(getattr(private_key, "decapsulate", None))
        ):
            raise CustodyError("share custodian returned an invalid ML-KEM-768 private-key handle")
        return private_key

    def _custodian(self, custodian_id: str | None) -> ShareCustodian:
        if custodian_id is None or custodian_id not in self.custodians:
            raise _deny("unknown share custodian")
        return self.custodians[custodian_id]


def _gf_mul(a: int, b: int) -> int:
    """GF(2^8) multiplication using the AES irreducible polynomial 0x11b."""
    result = 0
    for _ in range(8):
        if b & 1:
            result ^= a
        a = ((a << 1) ^ (0x11B if a & 0x80 else 0)) & 0xFF
        b >>= 1
    return result


def _gf_inv(value: int) -> int:
    if value == 0:
        raise _deny("zero has no field inverse")
    result, power, exponent = 1, value, 254
    while exponent:
        if exponent & 1:
            result = _gf_mul(result, power)
        power = _gf_mul(power, power)
        exponent >>= 1
    return result


def split_secret(secret: bytes, envelope_id: bytes) -> tuple[Share, Share, Share]:
    """Split one 32-byte content key into three degree-one Shamir shares."""
    if type(secret) is not bytes or len(secret) != CONTENT_KEY_BYTES:
        raise _deny("the content key must be exactly 32 bytes")
    if type(envelope_id) is not bytes or len(envelope_id) != 32:
        raise _deny("the envelope ID must be exactly 32 bytes")
    # Two-of-three is a custody/availability rule, not additional cipher strength.
    # Each byte gets an independent uniform coefficient, including zero.
    coefficients = secrets.token_bytes(CONTENT_KEY_BYTES)
    return tuple(
        Share(
            envelope_id,
            index,
            bytes(value ^ _gf_mul(coefficient, index) for value, coefficient in zip(secret, coefficients)),
        )
        for index in (1, 2, 3)
    )


def combine_shares(shares: Sequence[Share], envelope_id: bytes) -> bytes:
    """Reconstruct from any two shares; if three are supplied, verify the third."""
    if (
        not isinstance(shares, (tuple, list))
        or len(shares) not in (2, 3)
        or type(envelope_id) is not bytes
        or len(envelope_id) != 32
        or any(type(share) is not Share or share.envelope_id != envelope_id for share in shares)
        or len({share.index for share in shares}) != len(shares)
    ):
        raise _deny("two or three distinct matching shares are required")
    first, second = shares[0], shares[1]
    inverse = _gf_inv(first.index ^ second.index)
    slope = bytes(
        _gf_mul(left ^ right, inverse)
        for left, right in zip(first.data, second.data)
    )
    secret = bytes(
        value ^ _gf_mul(coefficient, first.index)
        for value, coefficient in zip(first.data, slope)
    )
    if len(shares) == 3:
        third = shares[2]
        expected = bytes(
            value ^ _gf_mul(coefficient, third.index)
            for value, coefficient in zip(secret, slope)
        )
        if not secrets.compare_digest(expected, third.data):
            raise _deny("third share disagrees with the reconstructed polynomial")
    return secret


class ThresholdRecoveryService:
    """Wraps each Shamir share to one custodian using Eli's production ML-KEM API."""

    def __init__(self, key_manager: KeyLifecycleManager):
        self.keys = key_manager

    @staticmethod
    def _custodian_grant(
        authorization: Mapping[str, Any], custodian_id: str
    ) -> Mapping[str, Any]:
        grants = authorization.get("custodian_grants")
        if not isinstance(grants, Mapping):
            raise RecoveryDenied("separate custodian-scoped authorization grants are required")
        grant = grants.get(custodian_id)
        if not isinstance(grant, Mapping) or grant.get("custodian_id") != custodian_id:
            raise RecoveryDenied("missing or mismatched authorization grant for custodian " + custodian_id)
        return grant

    def create_recovery_envelope(
        self,
        content_key: bytes,
        binding: CryptoBinding,
        *,
        actor: str,
        authorization: Mapping[str, Any],
    ) -> RecoveryEnvelope:
        if type(content_key) is not bytes or len(content_key) != CONTENT_KEY_BYTES:
            raise _deny("content key must be exactly 32 bytes")
        if not isinstance(binding, CryptoBinding):
            raise _deny("trusted ObjectSpace binding required")
        _identifier(actor, "actor")
        if not isinstance(authorization, Mapping):
            raise _deny("custody write authorization required")
        ordered_custodians = tuple(self.keys.custodians.values())
        custodian_grants = {
            custodian.custodian_id: self._custodian_grant(authorization, custodian.custodian_id)
            for custodian in ordered_custodians
        }
        self.keys.assert_epoch_synced()
        envelope_id = secrets.token_bytes(32)
        shares = split_secret(content_key, envelope_id)
        refs: list[CustodyShareRef] = []
        attempted: list[tuple[ShareCustodian, int, Mapping[str, Any]]] = []
        try:
            for share, custodian in zip(shares, ordered_custodians):
                grant = custodian_grants[custodian.custodian_id]
                key_record = self.keys.active_custodian_key(custodian.custodian_id)
                public_key = self.keys.custodian_public(key_record.key_id)
                # Eli's production wrap_share performs ML-KEM-768 encapsulation,
                # HKDF-SHA256 and AES-256-GCM with its fixed production suite/AAD.
                packet = wrap_share(
                    share.data,
                    public_key,
                    binding,
                    envelope_id=envelope_id,
                    index=share.index,
                )
                # Record the attempted write before the network call: a remote
                # service may persist and then lose its acknowledgement.
                attempted.append((custodian, share.index, grant))
                custodian.store_share_packet(
                    envelope_id,
                    share.index,
                    key_record.key_id,
                    packet,
                    actor=actor,
                    authorization=grant,
                )
                refs.append(CustodyShareRef(custodian.custodian_id, share.index, key_record.key_id))
        except Exception:
            rollback_failed = False
            for custodian, share_index, grant in reversed(attempted):
                try:
                    custodian.delete_share_packet(
                        envelope_id,
                        share_index,
                        actor=actor,
                        authorization=grant,
                    )
                except Exception:
                    rollback_failed = True
            if rollback_failed:
                raise CustodyError(
                    "recovery-envelope storage failed and at least one staged packet could not be deleted; manual quarantine is required for envelope "
                    + envelope_id.hex()
                ) from None
            raise CustodyError(
                "recovery-envelope storage failed; all attempted packet writes were rolled back"
            ) from None
        return RecoveryEnvelope(envelope_id, binding, tuple(refs))

    def recover_content_key(
        self,
        envelope: RecoveryEnvelope,
        custodian_ids: Sequence[str],
        *,
        actor: str,
        authorization: Mapping[str, Any],
    ) -> bytes:
        if not isinstance(envelope, RecoveryEnvelope):
            raise _deny("recovery envelope required")
        if not isinstance(custodian_ids, (tuple, list)) or len(custodian_ids) not in (2, 3):
            raise _deny("select any two or all three distinct custodians")
        normalized_custodian_ids = tuple(
            _identifier(custodian_id, "custodian ID") for custodian_id in custodian_ids
        )
        if len(set(normalized_custodian_ids)) != len(normalized_custodian_ids):
            raise _deny("select distinct custodians")
        _identifier(actor, "actor")
        if not isinstance(authorization, Mapping):
            raise RecoveryDenied("independent custody authorization is required")
        # Each custodian gets only its own scoped grant. Check the trusted key
        # epoch before asking any custodian to release even an encrypted packet.
        custodian_grants = {
            custodian_id: self._custodian_grant(authorization, custodian_id)
            for custodian_id in normalized_custodian_ids
        }
        self.keys.assert_epoch_synced()
        refs = {ref.custodian_id: ref for ref in envelope.shares}
        recovered: list[Share] = []
        for custodian_id in normalized_custodian_ids:
            if custodian_id not in refs:
                raise _deny("custodian is not assigned a share in this envelope")
            ref = refs[custodian_id]
            custodian = self.keys._custodian(custodian_id)
            stored = custodian.release_share_packet(
                envelope.envelope_id,
                ref.share_index,
                actor=actor,
                authorization=custodian_grants[custodian_id],
            )
            if (
                not isinstance(stored, CustodiedSharePacket)
                or stored.custodian_id != custodian_id
                or stored.envelope_id != envelope.envelope_id
                or stored.share_index != ref.share_index
                or stored.key_id != ref.key_id
            ):
                raise CustodyError("custody release did not match the authorized share reference")
            key_record = self.keys.registry.get_key(stored.key_id)
            if key_record.custodian_id != custodian_id or key_record.status == KEY_STATUS_REVOKED:
                raise RecoveryDenied("recipient key is revoked or bound to another custodian")
            private_key = self.keys.load_custodian_private(stored.key_id)
            opened: RecoveredShare = unwrap_share(
                stored.packet,
                private_key,
                envelope.binding,
            )
            if opened.envelope_id != envelope.envelope_id or opened.index != ref.share_index:
                raise CustodyError("recovered share binding mismatch")
            recovered.append(Share(opened.envelope_id, opened.index, opened.data))
        return combine_shares(recovered, envelope.envelope_id)

    def rewrap_after_rotation(
        self,
        old_envelope: RecoveryEnvelope,
        custodian_ids: Sequence[str],
        *,
        actor: str,
        authorization: Mapping[str, Any],
    ) -> RecoveryEnvelope:
        """Recover with old custodians, then issue a fresh envelope to active recipient keys.

        The caller must atomically publish the returned envelope reference only
        after all three custodians have acknowledged storage. Old packets and
        retired private keys remain available until the host's retention policy
        permits revocation.
        """
        content_key = self.recover_content_key(
            old_envelope,
            custodian_ids,
            actor=actor,
            authorization=authorization,
        )
        return self.create_recovery_envelope(
            content_key,
            old_envelope.binding,
            actor=actor,
            authorization=authorization,
        )


class RelicHistoryService:
    """Signs accepted revisions and compares recovery against a trusted checkpoint."""

    def __init__(
        self,
        registry: SQLiteKeyRegistry,
        key_manager: KeyLifecycleManager,
        checkpoint_authority: TrustedCheckpointAuthority,
    ):
        if not isinstance(registry, SQLiteKeyRegistry) or not isinstance(key_manager, KeyLifecycleManager):
            raise CustodyError("a local registry and initialized key lifecycle manager are required")
        if checkpoint_authority is None or checkpoint_authority is not key_manager.epoch_authority:
            raise CustodyError(
                "relic history must use the exact trusted checkpoint authority bound to its key manager"
            )
        self.registry = registry
        self.keys = key_manager
        self.checkpoints = key_manager.epoch_authority

    def append_accepted(
        self,
        *,
        object_id: str,
        lineage_id: str,
        expected_revision: int,
        event_kind: str,
        core: Mapping[str, Any],
        actor: str,
    ) -> AcceptedRecord:
        object_id = _identifier(object_id, "object ID")
        lineage_id = _identifier(lineage_id, "lineage ID")
        actor = _identifier(actor, "actor")
        if event_kind not in HISTORY_KINDS:
            raise _deny("unsupported accepted-history event kind")
        if not isinstance(core, Mapping):
            raise _deny("immutable relic core mapping required")
        if type(expected_revision) is not int or expected_revision < 0:
            raise _deny("invalid expected revision")
        self.keys.assert_epoch_synced()
        try:
            policy_epoch, key_epoch = self.checkpoints.current_epochs()
            latest = self.checkpoints.read_latest(object_id)
        except Exception:
            raise CustodyError("trusted checkpoint authority is unavailable; operation is frozen") from None
        if key_epoch != self.keys.registry.key_epoch:
            raise EpochMismatch("trusted key epoch differs from the authoritative key registry")
        current_revision = 0 if latest is None else latest.revision
        current_digest = ZERO_DIGEST if latest is None else latest.digest
        if expected_revision != current_revision:
            raise StaleHistory("expected revision does not match trusted latest history")
        if latest is not None and (
            latest.policy_epoch > policy_epoch or latest.key_epoch > key_epoch
        ):
            raise RecoveryDenied("trusted checkpoint epoch is ahead of current authority")
        signing_key = self.keys.active_signing_key()
        private_keys = self.keys.load_signing_private(signing_key.key_id)
        public_keys = self.keys.signing_public(signing_key.key_id)
        event_id = "rel_" + secrets.token_hex(16)
        accepted_at = _utc_now()
        payload = {
            "kind": event_kind,
            "event_id": event_id,
            "object_id": object_id,
            "lineage_id": lineage_id,
            "revision": current_revision + 1,
            "previous_digest": current_digest,
            "accepted_at": accepted_at,
            "policy_epoch": policy_epoch,
            "key_epoch": key_epoch,
            "signing_key": {
                "key_id": signing_key.key_id,
                "version": signing_key.version,
                "mldsa_spki": signing_key.public_material["mldsa_spki"],
                "classical_spki": signing_key.public_material["classical_spki"],
            },
            "core": dict(core),
        }
        statement = encode_versioned_statement(payload)
        signature = sign_versioned_statement(statement, private_keys)
        digest = _digest_record(statement, signature)
        record = AcceptedRecord(
            object_id,
            current_revision + 1,
            event_id,
            digest,
            current_digest,
            statement,
            signature,
            signing_key.key_id,
            signing_key.version,
            accepted_at,
        )
        # Verify against the registered signing-key identity, not public keys
        # supplied only by the statement being verified.
        self.verify_record(record)
        checkpoint = TrustedCheckpoint(
            object_id,
            record.revision,
            record.digest,
            policy_epoch,
            key_epoch,
            statement,
            signature,
            signing_key.key_id,
            signing_key.version,
            accepted_at,
        )
        # External monotonic CAS is the acceptance boundary. Local SQLite is a
        # rebuildable mirror and cannot declare a record accepted by itself.
        try:
            accepted = self.checkpoints.compare_and_advance(
                object_id,
                current_revision,
                current_digest,
                checkpoint,
                actor=actor,
            )
        except Exception:
            raise CustodyError("trusted checkpoint CAS failed; acceptance is unconfirmed") from None
        if not accepted:
            raise StaleHistory("trusted checkpoint rejected stale or conflicting revision")
        try:
            confirmed = self.checkpoints.read_latest(object_id)
        except Exception:
            raise CustodyError("trusted checkpoint read-back failed; acceptance is unconfirmed") from None
        if confirmed != checkpoint:
            raise CustodyError("trusted checkpoint did not confirm the exact accepted record")
        self.registry.append_history(record)
        return record

    def verify_record(self, record: AcceptedRecord) -> bool:
        if not isinstance(record, AcceptedRecord):
            raise _deny("accepted history record required")
        if _digest_record(record.statement, record.signature_envelope) != record.digest:
            raise _deny("accepted history digest mismatch")
        try:
            wrapper = json.loads(record.statement.decode("utf-8"))
            payload = wrapper["payload"]
            signing_key = payload["signing_key"]
            if not isinstance(payload, dict) or not isinstance(signing_key, dict):
                raise TypeError("invalid signed record structure")
            registered = self.keys.registry.get_key(record.signing_key_id)
            if (
                registered.purpose != "relic-signing"
                or registered.version != record.signing_key_version
                or signing_key.get("mldsa_spki") != registered.public_material.get("mldsa_spki")
                or signing_key.get("classical_spki") != registered.public_material.get("classical_spki")
            ):
                raise _deny("embedded verification keys do not match the registered signing identity")
            public_keys = self.keys.signing_public(record.signing_key_id)
        except KeyRecoveryError:
            raise
        except (KeyError, TypeError, ValueError, UnicodeError):
            raise _deny("accepted history verification material is malformed") from None
        if (
            payload.get("kind") not in HISTORY_KINDS
            or payload.get("event_id") != record.event_id
            or payload.get("object_id") != record.object_id
            or payload.get("revision") != record.revision
            or payload.get("previous_digest") != record.previous_digest
            or signing_key.get("key_id") != record.signing_key_id
            or signing_key.get("version") != record.signing_key_version
            or payload.get("accepted_at") != record.accepted_at
        ):
            raise _deny("accepted history statement binding mismatch")
        return verify_versioned_statement(
            record.statement,
            record.signature_envelope,
            public_keys,
        )

    def verify_chain(
        self,
        records: Sequence[AcceptedRecord],
        *,
        object_id: str,
        start_revision: int = 0,
        start_digest: str = ZERO_DIGEST,
    ) -> str:
        previous_revision = start_revision
        previous_digest = start_digest
        for record in records:
            if (
                record.object_id != object_id
                or record.revision != previous_revision + 1
                or record.previous_digest != previous_digest
            ):
                raise RollbackDetected("accepted history chain is discontinuous")
            self.verify_record(record)
            previous_revision = record.revision
            previous_digest = record.digest
        return previous_digest

    def recover_history(
        self,
        *,
        object_id: str,
        backup_revision: int,
        backup_digest: str,
        actor: str,
    ) -> tuple[AcceptedRecord, ...]:
        """Restore missing accepted receipts without replaying their side effects."""
        object_id = _identifier(object_id, "object ID")
        actor = _identifier(actor, "actor")
        if type(backup_revision) is not int or backup_revision < 0:
            raise _deny("invalid backup revision")
        if type(backup_digest) is not str or len(backup_digest) != 64:
            raise _deny("invalid backup digest")
        self.keys.assert_epoch_synced()
        try:
            policy_epoch, key_epoch = self.checkpoints.current_epochs()
            latest = self.checkpoints.read_latest(object_id)
        except Exception:
            raise CustodyError("trusted checkpoint authority is unavailable; operation is frozen") from None
        if key_epoch != self.keys.registry.key_epoch:
            raise EpochMismatch("trusted key epoch differs from the authoritative key registry")
        if latest is None:
            if backup_revision == 0 and backup_digest == ZERO_DIGEST:
                return ()
            raise RollbackDetected("trusted checkpoint is missing")
        if latest.policy_epoch != policy_epoch or latest.key_epoch != key_epoch:
            raise RecoveryDenied("backup checkpoint does not match current policy/key epochs")
        if backup_revision > latest.revision:
            raise RollbackDetected("backup is ahead of the trusted latest revision")
        if backup_revision == latest.revision:
            if backup_digest != latest.digest:
                raise RollbackDetected("backup digest conflicts with trusted latest revision")
            return ()
        if backup_revision == 0 and backup_digest != ZERO_DIGEST:
            raise RollbackDetected("invalid genesis backup digest")
        try:
            missing = tuple(
                self.checkpoints.read_records_after(object_id, backup_revision, backup_digest)
            )
        except Exception:
            raise CustodyError("trusted checkpoint forward-history read failed; recovery is frozen") from None
        if not missing:
            raise RollbackDetected("trusted authority supplied no forward recovery records")
        final_digest = self.verify_chain(
            missing,
            object_id=object_id,
            start_revision=backup_revision,
            start_digest=backup_digest,
        )
        if (
            missing[-1].revision != latest.revision
            or final_digest != latest.digest
        ):
            raise RollbackDetected("recovered history does not reach the trusted checkpoint")
        for record in missing:
            self.registry.append_history(record)
        return missing

    def recover_bond(
        self,
        *,
        recovery: ThresholdRecoveryService,
        envelope: RecoveryEnvelope,
        custodian_ids: Sequence[str],
        object_id: str,
        lineage_id: str,
        expected_revision: int,
        core: Mapping[str, Any],
        actor: str,
        authorization: Mapping[str, Any],
    ) -> tuple[bytes, AcceptedRecord]:
        """Recover a lost bond from any two custodians and append a signed receipt.

        The recovered content key is returned only to the authorized caller;
        it is never included in the accepted-history statement or audit log.
        """
        content_key = recovery.recover_content_key(
            envelope,
            custodian_ids,
            actor=actor,
            authorization=authorization,
        )
        recovery_core = dict(core)
        recovery_core["bond_state"] = "recovered"
        recovery_core["recovery_envelope_id"] = _b64(envelope.envelope_id)
        recovery_core["releasing_custodians"] = list(custodian_ids)
        record = self.append_accepted(
            object_id=object_id,
            lineage_id=lineage_id,
            expected_revision=expected_revision,
            event_kind="bond-recovered",
            core=recovery_core,
            actor=actor,
        )
        return content_key, record

    def freeze_broken_bond(
        self,
        *,
        object_id: str,
        lineage_id: str,
        expected_revision: int,
        frozen_core: Mapping[str, Any],
        actor: str,
    ) -> FrozenRelic:
        """Seal the broken bond as a new immutable historical record, never rewrite it."""
        core = dict(frozen_core)
        core["bond_state"] = "broken"
        core["frozen"] = True
        record = self.append_accepted(
            object_id=object_id,
            lineage_id=lineage_id,
            expected_revision=expected_revision,
            event_kind="bond-frozen",
            core=core,
            actor=actor,
        )
        return FrozenRelic(record)

    def read_frozen_relic(self, relic: FrozenRelic) -> Mapping[str, Any]:
        if not isinstance(relic, FrozenRelic):
            raise _deny("Frozen Relic reference required")
        self.verify_record(relic.record)
        try:
            trusted_records = tuple(
                self.checkpoints.read_records_after(
                    relic.record.object_id,
                    relic.record.revision - 1,
                    relic.record.previous_digest,
                )
            )
        except Exception:
            raise CustodyError("trusted checkpoint history read failed; Frozen Relic verification is unavailable") from None
        trusted_match = next(
            (
                item for item in trusted_records
                if item.event_id == relic.record.event_id and item.digest == relic.record.digest
            ),
            None,
        )
        if trusted_match is None:
            raise RecoveryDenied("Frozen Relic is not present in trusted accepted history")
        wrapper = json.loads(relic.record.statement.decode("utf-8"))
        payload = wrapper["payload"]
        if payload.get("kind") != "bond-frozen" or payload.get("core", {}).get("frozen") is not True:
            raise _deny("record is not a Frozen Relic")
        return payload["core"]


def recover_bond_content_key(
    recovery: ThresholdRecoveryService,
    envelope: RecoveryEnvelope,
    custodian_ids: Sequence[str],
    *,
    actor: str,
    authorization: Mapping[str, Any],
) -> bytes:
    """Recover a content key through two separately authorized custodians."""
    return recovery.recover_content_key(
        envelope,
        custodian_ids,
        actor=actor,
        authorization=authorization,
    )


__all__ = [
    "AcceptedRecord",
    "CustodiedSharePacket",
    "CustodyShareRef",
    "EpochMismatch",
    "FrozenRelic",
    "KeyLifecycleManager",
    "KeyRecord",
    "KeyRecoveryError",
    "PrivateKeyCustody",
    "CustodyError",
    "SigningKeyCustody",
    "RecoveryDenied",
    "RecoveryEnvelope",
    "RelicHistoryService",
    "RollbackDetected",
    "SHARE_THRESHOLD",
    "SHARE_COUNT",
    "SQLiteKeyRegistry",
    "Share",
    "ShareCustodian",
    "StaleHistory",
    "ThresholdRecoveryService",
    "TrustedCheckpoint",
    "TrustedCheckpointAuthority",
    "combine_shares",
    "recover_bond_content_key",
    "split_secret",
]
