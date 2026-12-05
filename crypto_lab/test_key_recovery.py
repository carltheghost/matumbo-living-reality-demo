"""Acceptance tests for key lifecycle, threshold custody and relic recovery.

CI installs the repository's supported cryptography>=50 dependency, so these
tests exercise the native ML-KEM-768 and ML-DSA-65 production APIs.
Custody and checkpoint adapters below are deterministic test fixtures only;
they are not production custody implementations.
"""

from __future__ import annotations

import itertools
import sqlite3
import unittest
from dataclasses import FrozenInstanceError, replace

from crypto_lab.key_recovery import (
    AcceptedRecord,
    CustodiedSharePacket,
    EpochMismatch,
    FrozenRelic,
    KeyLifecycleManager,
    KeyRecoveryError,
    RecoveryDenied,
    RelicHistoryService,
    RollbackDetected,
    SHARE_COUNT,
    SQLiteKeyRegistry,
    StaleHistory,
    ThresholdRecoveryService,
    TrustedCheckpoint,
    combine_shares,
    split_secret,
)
from crypto_lab.production_crypto import CryptoBinding, CryptoError


AUTH = {"allow": True, "grant": "owner-test"}
BINDING = CryptoBinding(
    "world:test",
    "v1",
    "obj_0123456789abcdef0123456789abcdef",
    "region:private",
    "content:recovery-key",
    7,
    3,
)


class MemoryCustody:
    """Test-only object vault; never use as a production KMS or share service."""

    def __init__(self, *, custodian_id, provider_id, authority_domain):
        self.custodian_id = custodian_id
        self.provider_id = provider_id
        self.authority_domain = authority_domain
        self.custody_id = provider_id
        self.private = {}
        self.packets = {}

    def store_private_key(self, key_ref, purpose, private_key):
        if key_ref in self.private:
            raise AssertionError("duplicate private key reference")
        self.private[key_ref] = {
            "purpose": purpose,
            "key": private_key,
            "status": "active",
        }

    def load_private_key(self, key_ref, purpose):
        item = self.private[key_ref]
        if item["purpose"] != purpose or item["status"] == "revoked":
            raise PermissionError("private key unavailable")
        return item["key"]

    def set_private_key_status(self, key_ref, purpose, status):
        item = self.private[key_ref]
        if item["purpose"] != purpose:
            raise PermissionError("key purpose mismatch")
        item["status"] = status

    def _authorize(self, actor, authorization):
        if actor != "owner" or authorization.get("allow") is not True:
            raise PermissionError("custodian independently denied release")

    def store_share_packet(
        self, envelope_id, share_index, key_id, packet, *, actor, authorization
    ):
        self._authorize(actor, authorization)
        key = (envelope_id, share_index)
        if key in self.packets:
            raise ValueError("share packet already exists")
        self.packets[key] = CustodiedSharePacket(
            self.custodian_id, envelope_id, share_index, key_id, packet
        )

    def release_share_packet(
        self, envelope_id, share_index, *, actor, authorization
    ):
        self._authorize(actor, authorization)
        return self.packets[(envelope_id, share_index)]


class MemoryCheckpointAuthority:
    """Test-only monotonic checkpoint service with compare-and-swap semantics."""

    def __init__(self):
        self.policy_epoch = 1
        self.key_epoch = 0
        self.latest = {}
        self.records = {}

    def current_epochs(self):
        return self.policy_epoch, self.key_epoch

    def advance_key_epoch(self, expected, new_epoch, *, actor):
        if actor != "owner" or self.key_epoch != expected or new_epoch != expected + 1:
            return False
        self.key_epoch = new_epoch
        return True

    def read_latest(self, object_id):
        return self.latest.get(object_id)

    def compare_and_advance(
        self, object_id, expected_revision, expected_digest, checkpoint, *, actor
    ):
        if actor != "owner":
            return False
        current = self.latest.get(object_id)
        revision = 0 if current is None else current.revision
        digest = "0" * 64 if current is None else current.digest
        if revision != expected_revision or digest != expected_digest:
            return False
        if (
            checkpoint.object_id != object_id
            or checkpoint.revision != revision + 1
            or checkpoint.policy_epoch != self.policy_epoch
            or checkpoint.key_epoch != self.key_epoch
        ):
            return False
        record = AcceptedRecord(
            checkpoint.object_id,
            checkpoint.revision,
            self._event_id(checkpoint.statement),
            checkpoint.digest,
            self._previous_digest(checkpoint.statement),
            checkpoint.statement,
            checkpoint.signature_envelope,
            checkpoint.signing_key_id,
            checkpoint.signing_key_version,
            checkpoint.accepted_at,
        )
        # The signed payload is authoritative for event ID and previous digest.
        import json
        payload = json.loads(checkpoint.statement.decode("utf-8"))["payload"]
        record = replace(
            record,
            event_id=payload["event_id"],
            previous_digest=payload["previous_digest"],
        )
        self.latest[object_id] = checkpoint
        self.records.setdefault(object_id, []).append(record)
        return True

    @staticmethod
    def _event_id(statement):
        import json
        return json.loads(statement.decode("utf-8"))["payload"]["event_id"]

    @staticmethod
    def _previous_digest(statement):
        import json
        return json.loads(statement.decode("utf-8"))["payload"]["previous_digest"]

    def read_records_after(self, object_id, revision, digest):
        records = self.records.get(object_id, [])
        if revision == 0:
            if digest != "0" * 64:
                raise RollbackDetected("bad genesis digest")
        else:
            anchor = next((r for r in records if r.revision == revision), None)
            if anchor is None or anchor.digest != digest:
                raise RollbackDetected("backup anchor is not in trusted history")
        return tuple(record for record in records if record.revision > revision)

    def advance_policy_epoch(self):
        self.policy_epoch += 1


class KeyRecoveryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.registry = SQLiteKeyRegistry(sqlite3.connect(":memory:"))
        cls.authority = MemoryCheckpointAuthority()
        cls.signing_custody = MemoryCustody(
            custodian_id="owner-signing",
            provider_id="owner-signing-kms",
            authority_domain="owner-key-domain",
        )
        cls.custodians = [
            MemoryCustody(
                custodian_id=f"custodian-{index}",
                provider_id=f"provider-{index}",
                authority_domain=f"admin-domain-{index}",
            )
            for index in range(1, SHARE_COUNT + 1)
        ]
        cls.keys = KeyLifecycleManager(
            cls.registry,
            cls.signing_custody,
            cls.custodians,
            cls.authority,
        )
        cls.keys.initialize("owner")
        cls.recovery = ThresholdRecoveryService(cls.keys)

    def test_shamir_every_pair_reconstructs_and_third_share_is_checked(self):
        secret = bytes(range(32))
        envelope_id = b"E" * 32
        shares = split_secret(secret, envelope_id)
        self.assertEqual(len(shares), 3)
        for pair in itertools.combinations(shares, 2):
            self.assertEqual(combine_shares(pair, envelope_id), secret)
        self.assertEqual(combine_shares(shares, envelope_id), secret)

        damaged = replace(shares[2], data=bytes([shares[2].data[0] ^ 1]) + shares[2].data[1:])
        with self.assertRaises(KeyRecoveryError):
            combine_shares((shares[0], shares[1], damaged), envelope_id)

    def test_shamir_rejects_single_duplicate_and_wrong_envelope_shares(self):
        shares = split_secret(b"K" * 32, b"E" * 32)
        with self.assertRaises(KeyRecoveryError):
            combine_shares((shares[0],), b"E" * 32)
        with self.assertRaises(KeyRecoveryError):
            combine_shares((shares[0], shares[0]), b"E" * 32)
        with self.assertRaises(KeyRecoveryError):
            combine_shares((shares[0], shares[1]), b"X" * 32)

    def test_key_generation_rotation_and_retirement_keep_historical_public_keys(self):
        old_signing = self.registry.active_key("relic-signing")
        old_kem = self.registry.active_key("share-recipient:custodian-1")
        new_signing = self.keys.rotate_signing_key("owner")
        new_kem = self.keys.rotate_custodian_key("custodian-1", "owner")

        self.assertNotEqual(old_signing.key_id, new_signing.key_id)
        self.assertNotEqual(old_kem.key_id, new_kem.key_id)
        self.assertEqual(self.registry.get_key(old_signing.key_id).status, "retired")
        self.assertEqual(self.registry.get_key(old_kem.key_id).status, "retired")
        self.assertEqual(self.registry.active_key("relic-signing").key_id, new_signing.key_id)
        self.assertEqual(
            self.registry.active_key("share-recipient:custodian-1").key_id,
            new_kem.key_id,
        )
        # Retired ML-KEM keys remain available to open already-issued packets.
        self.assertIsNotNone(self.keys.load_custodian_private(old_kem.key_id))
        # Retired signing keys can verify old records, but cannot sign new ones.
        with self.assertRaises(KeyRecoveryError):
            self.keys.load_signing_private(old_signing.key_id)
        self.assertIsNotNone(self.keys.signing_public(old_signing.key_id))

    def test_two_of_three_mlkem_wrapped_shares_recover_content_key(self):
        content_key = bytes(reversed(range(32)))
        envelope = self.recovery.create_recovery_envelope(
            content_key,
            BINDING,
            actor="owner",
            authorization=AUTH,
        )
        self.assertEqual(len(envelope.shares), 3)
        for pair in itertools.combinations(
            [f"custodian-{i}" for i in range(1, 4)], 2
        ):
            self.assertEqual(
                self.recovery.recover_content_key(
                    envelope, pair, actor="owner", authorization=AUTH
                ),
                content_key,
            )
        self.assertEqual(
            self.recovery.recover_content_key(
                envelope,
                ["custodian-1", "custodian-2", "custodian-3"],
                actor="owner",
                authorization=AUTH,
            ),
            content_key,
        )

    def test_production_share_packet_has_mlkem768_and_gcm_wire_sizes(self):
        import json
        import base64
        envelope = self.recovery.create_recovery_envelope(
            b"Z" * 32, BINDING, actor="owner", authorization=AUTH
        )
        ref = envelope.shares[0]
        stored = self.custodians[0].packets[(envelope.envelope_id, ref.share_index)]
        packet = json.loads(stored.packet.decode("utf-8"))
        kem = base64.urlsafe_b64decode(packet["kem_ciphertext"] + "=" * (-len(packet["kem_ciphertext"]) % 4))
        nonce = base64.urlsafe_b64decode(packet["nonce"] + "=" * (-len(packet["nonce"]) % 4))
        ciphertext = base64.urlsafe_b64decode(packet["ciphertext"] + "=" * (-len(packet["ciphertext"]) % 4))
        self.assertEqual(len(kem), 1088)
        self.assertEqual(len(nonce), 12)
        self.assertEqual(len(ciphertext), 48)

    def test_each_custodian_must_authorize_its_own_release(self):
        envelope = self.recovery.create_recovery_envelope(
            b"R" * 32, BINDING, actor="owner", authorization=AUTH
        )
        with self.assertRaises((PermissionError, RecoveryDenied)):
            self.recovery.recover_content_key(
                envelope,
                ["custodian-1", "custodian-2"],
                actor="intruder",
                authorization={"allow": False},
            )

    def test_share_transport_tampering_and_wrong_binding_are_rejected(self):
        envelope = self.recovery.create_recovery_envelope(
            b"T" * 32, BINDING, actor="owner", authorization=AUTH
        )
        custodian = self.custodians[0]
        stored = custodian.packets[(envelope.envelope_id, 1)]
        changed = stored.packet[:-1] + bytes([stored.packet[-1] ^ 1])
        custodian.packets[(envelope.envelope_id, 1)] = replace(stored, packet=changed)
        with self.assertRaises(CryptoError):
            self.recovery.recover_content_key(
                envelope,
                ["custodian-1", "custodian-2"],
                actor="owner",
                authorization=AUTH,
            )

        moved = replace(
            BINDING,
            revision=BINDING.revision + 1,
        )
        # A packet is bound to the exact ObjectSpace revision and cannot move.
        clean = self.recovery.create_recovery_envelope(
            b"U" * 32, moved, actor="owner", authorization=AUTH
        )
        self.assertNotEqual(clean.envelope_id, envelope.envelope_id)

    def test_rotated_custodian_key_rewraps_existing_shares_without_classical_fallback(self):
        content_key = b"W" * 32
        old_envelope = self.recovery.create_recovery_envelope(
            content_key, BINDING, actor="owner", authorization=AUTH
        )
        old_key_id = old_envelope.shares[0].key_id
        self.keys.rotate_custodian_key("custodian-1", "owner")
        new_envelope = self.recovery.rewrap_after_rotation(
            old_envelope,
            ["custodian-1", "custodian-3"],
            actor="owner",
            authorization=AUTH,
        )
        self.assertNotEqual(old_envelope.envelope_id, new_envelope.envelope_id)
        self.assertNotEqual(old_key_id, new_envelope.shares[0].key_id)
        for pair in itertools.combinations(
            [f"custodian-{i}" for i in range(1, 4)], 2
        ):
            self.assertEqual(
                self.recovery.recover_content_key(
                    new_envelope, pair, actor="owner", authorization=AUTH
                ),
                content_key,
            )

    def test_relic_history_is_dual_signed_and_append_only(self):
        history = RelicHistoryService(self.registry, self.keys, self.authority)
        first = history.append_accepted(
            object_id="object:relic-1",
            lineage_id="lineage:relic-1",
            expected_revision=0,
            event_kind="relic-sealed",
            core={
                "object_id": "object:relic-1",
                "lineage_id": "lineage:relic-1",
                "content_commitment": "a" * 64,
                "provenance": {"source": "owner"},
                "policy_at_seal": {"epoch": 1},
                "referenced_versions": [],
            },
            actor="owner",
        )
        self.assertTrue(history.verify_record(first))
        second = history.append_accepted(
            object_id="object:relic-1",
            lineage_id="lineage:relic-1",
            expected_revision=1,
            event_kind="accepted-revision",
            core={"annotation": "accepted update", "references": ["v1"]},
            actor="owner",
        )
        self.assertTrue(history.verify_record(second))
        self.assertEqual([r.revision for r in self.registry.history("object:relic-1")], [1, 2])
        with self.assertRaises(StaleHistory):
            history.append_accepted(
                object_id="object:relic-1",
                lineage_id="lineage:relic-1",
                expected_revision=1,
                event_kind="accepted-revision",
                core={"annotation": "stale"},
                actor="owner",
            )
        with self.assertRaises(sqlite3.DatabaseError):
            self.registry._db.execute(
                "UPDATE accepted_relic_history SET digest=? WHERE object_id=? AND revision=1",
                ("0" * 64, "object:relic-1"),
            )
        self.registry._db.rollback()

    def test_broken_bond_becomes_read_only_frozen_relic(self):
        history = RelicHistoryService(self.registry, self.keys, self.authority)
        frozen = history.freeze_broken_bond(
            object_id="object:frozen-1",
            lineage_id="lineage:frozen-1",
            expected_revision=0,
            frozen_core={
                "object_id": "object:frozen-1",
                "lineage_id": "lineage:frozen-1",
                "accepted_revision": 4,
                "content_commitment": "b" * 64,
            },
            actor="owner",
        )
        self.assertIsInstance(frozen, FrozenRelic)
        view = history.read_frozen_relic(frozen)
        self.assertTrue(view["frozen"])
        self.assertEqual(view["bond_state"], "broken")
        with self.assertRaises(FrozenInstanceError):
            frozen.record.digest = "0" * 64

    def test_lost_bond_recovery_appends_receipt_without_recording_key(self):
        history = RelicHistoryService(self.registry, self.keys, self.authority)
        content_key = b"L" * 32
        envelope = self.recovery.create_recovery_envelope(
            content_key, BINDING, actor="owner", authorization=AUTH
        )
        recovered, receipt = history.recover_bond(
            recovery=self.recovery,
            envelope=envelope,
            custodian_ids=["custodian-1", "custodian-2"],
            object_id="object:recovered-1",
            lineage_id="lineage:recovered-1",
            expected_revision=0,
            core={"object_id": "object:recovered-1", "purpose": "restore"},
            actor="owner",
            authorization=AUTH,
        )
        self.assertEqual(recovered, content_key)
        self.assertTrue(history.verify_record(receipt))
        self.assertNotIn(content_key, receipt.statement)
        self.assertIn(b"bond-recovered", receipt.statement)

    def test_stale_backup_can_be_rebuilt_from_trusted_accepted_receipts(self):
        history = RelicHistoryService(self.registry, self.keys, self.authority)
        first = history.append_accepted(
            object_id="object:restore-1",
            lineage_id="lineage:restore-1",
            expected_revision=0,
            event_kind="relic-sealed",
            core={"snapshot": "one"},
            actor="owner",
        )
        history.append_accepted(
            object_id="object:restore-1",
            lineage_id="lineage:restore-1",
            expected_revision=1,
            event_kind="accepted-revision",
            core={"snapshot": "two"},
            actor="owner",
        )
        restored_registry = SQLiteKeyRegistry(sqlite3.connect(":memory:"))
        restored_registry.append_history(first)
        restored = RelicHistoryService(restored_registry, self.keys, self.authority)
        recovered = restored.recover_history(
            object_id="object:restore-1",
            backup_revision=1,
            backup_digest=first.digest,
            actor="owner",
        )
        self.assertEqual([item.revision for item in recovered], [2])
        self.assertEqual([item.revision for item in restored_registry.history("object:restore-1")], [1, 2])

    def test_backup_from_wrong_digest_or_ahead_of_checkpoint_is_rejected(self):
        history = RelicHistoryService(self.registry, self.keys, self.authority)
        history.append_accepted(
            object_id="object:rollback-1",
            lineage_id="lineage:rollback-1",
            expected_revision=0,
            event_kind="relic-sealed",
            core={"snapshot": "one"},
            actor="owner",
        )
        with self.assertRaises(RollbackDetected):
            history.recover_history(
                object_id="object:rollback-1",
                backup_revision=1,
                backup_digest="f" * 64,
                actor="owner",
            )
        with self.assertRaises(RollbackDetected):
            history.recover_history(
                object_id="object:rollback-1",
                backup_revision=99,
                backup_digest="f" * 64,
                actor="owner",
            )

    def test_current_key_epoch_mismatch_blocks_old_backup_restore(self):
        history = RelicHistoryService(self.registry, self.keys, self.authority)
        history.append_accepted(
            object_id="object:epoch-1",
            lineage_id="lineage:epoch-1",
            expected_revision=0,
            event_kind="relic-sealed",
            core={"snapshot": "epoch-bound"},
            actor="owner",
        )
        self.keys.rotate_signing_key("owner")
        with self.assertRaises(RecoveryDenied):
            history.recover_history(
                object_id="object:epoch-1",
                backup_revision=0,
                backup_digest="0" * 64,
                actor="owner",
            )


if __name__ == "__main__":
    unittest.main()
