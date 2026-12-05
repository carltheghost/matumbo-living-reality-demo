"""Exercise the actual encrypted gateway and compartment permission wrapper together.

Production ML-DSA-65/P-256 signatures and AES-256-GCM are used without crypto
mocks. Session, grant, canonical custody and pending-record services below are
explicitly synthetic test fixtures. This does not certify deployed identity,
independent custody, durable persistence, a TLS connection or a hosted route.

From the repository root:
  PYTHONPATH=. python -m unittest discover -s tests \
      -p 'test_quantum_gateway_composition.py' -v
"""
from __future__ import annotations

import asyncio
import copy
import json
import secrets
import unittest
from dataclasses import replace
from types import SimpleNamespace

from cryptography.hazmat.primitives.asymmetric import mldsa

from crypto_lab.production_crypto import (
    encrypt_payload,
    generate_hybrid_signing_keys,
    public_signing_keys,
    sign_versioned_statement,
)
from services.vivo.server.compartment_permissions import (
    COMPARTMENT_GRANT_SCHEMA,
    CompartmentPermissionAuthority,
    PermissionEnforcingCanonicalAuthority,
)
from services.vivo.server.contextual_content import (
    AuthorizedEncryptedContent,
    ContentGateway,
    Denied,
    PAYLOAD_PURPOSE,
    Scope,
    Session,
    VisibleRef,
    contextual_content_statement,
    contextual_crypto_binding,
)


SESSION = Session("synthetic-owner", "synthetic-session", "synthetic-epoch-1")
SCOPE = Scope("synthetic-world", "v1", "synthetic-object", 8, 4, "seal:ring:outer")
CONTENT_ID = "synthetic-canonical-private-source"
SECRET = "synthetic-protected-value-never-in-manifest-or-pending-record"


class SyntheticPendingStore:
    TEST_ONLY = True

    def __init__(self):
        self.records = {}

    async def record_pending_binding(self, record, *, pending_id=None):
        pending_id = pending_id or "synthetic-pending-" + str(len(self.records) + 1)
        self.records[pending_id] = copy.deepcopy(dict(record))
        return pending_id

    async def resolve_pending_binding(self, pending_id, resolution):
        self.records[pending_id].update(copy.deepcopy(dict(resolution)))


class SyntheticEncryptedAuthority:
    """A test canonical store; its keys and identities have no production standing."""

    TEST_ONLY = True

    def __init__(self):
        self.calls = []
        self.on_confirm = None
        self.confirm_result = True
        self.confirm_error = None
        self.private = generate_hybrid_signing_keys()
        # Require the real native implementation, never a permissive test adapter.
        if not isinstance(self.private.mldsa, mldsa.MLDSA65PrivateKey):
            raise TypeError("native ML-DSA-65 required for gateway composition test")
        self.key = secrets.token_bytes(32)
        self.sealed = self.make_envelope()

    def make_envelope(self, value=None):
        binding = contextual_crypto_binding(SCOPE, CONTENT_ID)
        plaintext = json.dumps(
            {"secret": SECRET} if value is None else value,
            sort_keys=True, separators=(",", ":"),
        ).encode("utf-8")
        ciphertext = encrypt_payload(self.key, plaintext, binding, purpose=PAYLOAD_PURPOSE)
        signature = sign_versioned_statement(
            contextual_content_statement(binding, "evidence", ciphertext), self.private,
        )
        return AuthorizedEncryptedContent(
            ciphertext, signature, self.key, public_signing_keys(self.private),
        )

    @staticmethod
    def require_binding(session, scope, canonical_content_id=CONTENT_ID):
        if session != SESSION or scope != SCOPE or canonical_content_id != CONTENT_ID:
            raise Denied()

    async def list_allowed(self, session, scope, *, limit):
        self.calls.append("list")
        self.require_binding(session, scope)
        return (VisibleRef(CONTENT_ID, "evidence"),)

    async def read_allowed(self, session, scope, canonical_content_id):
        self.calls.append("read")
        self.require_binding(session, scope, canonical_content_id)
        return self.sealed

    async def confirm_allowed(self, session, scope, canonical_content_id, expected):
        self.calls.append("confirm")
        self.require_binding(session, scope, canonical_content_id)
        if self.on_confirm is not None:
            self.on_confirm()
        # Model an actual asynchronous backend confirmation boundary.
        await asyncio.sleep(0)
        if self.confirm_error is not None:
            raise self.confirm_error
        if expected is not self.sealed:
            return False
        return self.confirm_result


class SyntheticFixture:
    TEST_ONLY = True

    def __init__(self, *, with_gateway=True):
        self.request = {
            "world_id": SCOPE.world_id,
            "world_version": SCOPE.world_version,
            "object_id": SCOPE.object_id,
            "compartment_id": "synthetic-private-studio",
            "region_id": SCOPE.region_id,
            "resource_class": "personal-content",
            "action": "view",
            "audience": "synthetic-owner-device",
            "object_revision": SCOPE.object_revision,
            "source_revision": SCOPE.source_revision,
            "policy_epoch": 3,
        }
        self.session = {
            "authenticated": True, "revoked": False,
            "session_id": SESSION.session_id,
            "authorization_epoch": SESSION.authorization_epoch,
            "principal_id": SESSION.principal_id,
            "device_id": "synthetic-device",
            "world_id": SCOPE.world_id, "world_version": SCOPE.world_version,
            "expires_at": 2000.0,
        }
        self.compartment = {
            **self.request, "active": True, "deleted": False,
            "delegation_allowed": False, "delegation_authorized_by": None,
        }
        self.grant = {
            "schema": COMPARTMENT_GRANT_SCHEMA,
            "grant_id": "synthetic-grant",
            "recipient_id": SESSION.principal_id,
            "device_id": "synthetic-device",
            **self.request,
            "valid_from": 900.0, "expires_at": 1500.0,
            "active": True, "revoked": False,
            "delegation": False, "delegation_authorized_by": None,
        }
        self.pending = SyntheticPendingStore()
        self.backend = SyntheticEncryptedAuthority()
        self.permission = CompartmentPermissionAuthority(
            resolve_session=self.resolve_session,
            resolve_compartment=lambda request: copy.deepcopy(self.compartment),
            resolve_grant=lambda session, request: copy.deepcopy(self.grant),
            pending_store=self.pending,
            now=lambda: 1000.0,
            permit_clock=lambda: 1000.0,
        )
        self.wrapper = self.make_wrapper(self.backend)
        self.gateway = ContentGateway(self.wrapper) if with_gateway else None

    def resolve_session(self, session_id):
        return copy.deepcopy(self.session) if session_id == self.session["session_id"] else None

    def make_wrapper(self, backend):
        return PermissionEnforcingCanonicalAuthority(
            backend, self.permission,
            request_for_scope=lambda session, scope: copy.deepcopy(self.request),
            denied_error=Denied,
        )

    async def handle(self):
        manifest = await self.gateway.manifest(SESSION, SCOPE)
        return manifest["entries"][0]["id"], manifest


class QuantumGatewayCompositionTests(unittest.IsolatedAsyncioTestCase):
    def assert_pending_is_safe(self, fixture):
        self.assertTrue(fixture.pending.records, "denial must retain a pending binding")
        serialized = json.dumps(fixture.pending.records, sort_keys=True)
        self.assertNotIn(SECRET, serialized)
        self.assertNotIn(CONTENT_ID, serialized)
        self.assertNotIn("payload_key", serialized)
        self.assertNotIn("ciphertext", serialized)
        for record in fixture.pending.records.values():
            self.assertEqual(record["status"], "pending")
            self.assertEqual(record["visibility"], "owner-authority")
            self.assertIs(record["recoverable"], True)

    async def test_authorized_native_envelope_resolves_through_permission_wrapper(self):
        fixture = SyntheticFixture()
        handle, manifest = await fixture.handle()
        self.assertNotIn(SECRET, json.dumps(manifest))
        self.assertNotIn(CONTENT_ID, json.dumps(manifest))
        resolved = await fixture.gateway.resolve(SESSION, SCOPE, handle)
        self.assertEqual(resolved["content"]["value"], {"secret": SECRET})
        self.assertEqual(resolved["content"]["id"], handle)
        self.assertIs(resolved["readOnly"], True)
        self.assertEqual(fixture.backend.calls, ["list", "read", "confirm"])
        self.assertFalse(fixture.pending.records)

    async def test_revocation_during_canonical_confirmation_prevents_release(self):
        for subject, field, value in (
            ("grant", "revoked", True),
            ("session", "revoked", True),
            ("compartment", "active", False),
            ("session", "authorization_epoch", "synthetic-epoch-2"),
            ("session", "principal_id", "synthetic-new-owner"),
        ):
            with self.subTest(subject=subject, field=field):
                fixture = SyntheticFixture()
                handle, _ = await fixture.handle()
                fixture.backend.on_confirm = lambda: getattr(fixture, subject).__setitem__(field, value)
                with self.assertRaises(Denied):
                    await fixture.gateway.resolve(SESSION, SCOPE, handle)
                self.assertEqual(fixture.backend.calls, ["list", "read", "confirm"])
                self.assert_pending_is_safe(fixture)

    async def test_policy_epoch_change_during_confirmation_prevents_release(self):
        fixture = SyntheticFixture()
        handle, _ = await fixture.handle()

        def advance_policy():
            # Even a newly consistent policy cannot validate the already issued
            # release permit for the previous epoch.
            for record in (fixture.request, fixture.compartment, fixture.grant):
                record["policy_epoch"] += 1

        fixture.backend.on_confirm = advance_policy
        with self.assertRaises(Denied):
            await fixture.gateway.resolve(SESSION, SCOPE, handle)
        self.assert_pending_is_safe(fixture)

    async def test_backend_confirmation_requires_exact_true_and_records_denial(self):
        for result in (False, None, 1, {"authorized": True}):
            with self.subTest(result=result):
                fixture = SyntheticFixture()
                handle, _ = await fixture.handle()
                fixture.backend.confirm_result = result
                with self.assertRaises(Denied):
                    await fixture.gateway.resolve(SESSION, SCOPE, handle)
                self.assert_pending_is_safe(fixture)

    async def test_backend_confirmation_error_preserves_pending_record(self):
        fixture = SyntheticFixture()
        handle, _ = await fixture.handle()
        fixture.backend.confirm_error = RuntimeError("synthetic-canonical-outage")
        # The direct gateway preserves the backend error; the HTTP adapter maps
        # it to a generic 503. No resolved content may escape either boundary.
        with self.assertRaises(RuntimeError):
            await fixture.gateway.resolve(SESSION, SCOPE, handle)
        self.assert_pending_is_safe(fixture)

    async def test_record_replaced_during_confirmation_prevents_release(self):
        fixture = SyntheticFixture()
        handle, _ = await fixture.handle()
        replacement = fixture.backend.make_envelope({"secret": "synthetic-new-revision"})
        fixture.backend.on_confirm = lambda: setattr(fixture.backend, "sealed", replacement)
        with self.assertRaises(Denied):
            await fixture.gateway.resolve(SESSION, SCOPE, handle)
        self.assert_pending_is_safe(fixture)

    async def test_session_substitution_is_denied_before_manifest_backend_read(self):
        for field, value in (
            ("principal_id", "synthetic-other-owner"),
            ("session_id", "synthetic-other-session"),
            ("authorization_epoch", "synthetic-other-epoch"),
        ):
            with self.subTest(field=field):
                fixture = SyntheticFixture()
                with self.assertRaises(Denied):
                    await fixture.gateway.manifest(replace(SESSION, **{field: value}), SCOPE)
                self.assertFalse(fixture.backend.calls)
                self.assert_pending_is_safe(fixture)

    async def test_scope_substitution_is_denied_before_manifest_backend_read(self):
        for field, value in (
            ("world_id", "synthetic-other-world"),
            ("world_version", "v2"),
            ("object_id", "synthetic-other-object"),
            ("object_revision", 9),
            ("source_revision", 5),
            ("region_id", "seal:core"),
        ):
            with self.subTest(field=field):
                fixture = SyntheticFixture()
                with self.assertRaises(Denied):
                    await fixture.gateway.manifest(SESSION, replace(SCOPE, **{field: value}))
                self.assertFalse(fixture.backend.calls)
                self.assert_pending_is_safe(fixture)

    async def test_stale_policy_or_compartment_is_denied_before_content_read(self):
        for field, value in (("policy_epoch", 4), ("compartment_id", "synthetic-other-compartment")):
            with self.subTest(field=field):
                fixture = SyntheticFixture()
                handle, _ = await fixture.handle()
                fixture.compartment[field] = value
                fixture.grant[field] = value
                with self.assertRaises(Denied):
                    await fixture.gateway.resolve(SESSION, SCOPE, handle)
                self.assertEqual(fixture.backend.calls, ["list"])
                self.assert_pending_is_safe(fixture)

    async def test_signature_components_and_authenticated_ciphertext_tamper_deny(self):
        for mode in ("mldsa", "classical", "ciphertext"):
            with self.subTest(mode=mode):
                fixture = SyntheticFixture()
                handle, _ = await fixture.handle()
                original = fixture.backend.sealed
                if mode == "ciphertext":
                    packet = json.loads(original.ciphertext)
                    text = packet["ciphertext"]
                    packet["ciphertext"] = ("A" if text[0] != "A" else "B") + text[1:]
                    altered = json.dumps(packet, sort_keys=True, separators=(",", ":")).encode()
                    # Re-sign the modified ciphertext so AES authentication,
                    # independently of the outer signatures, must reject it.
                    signature = sign_versioned_statement(
                        contextual_content_statement(
                            contextual_crypto_binding(SCOPE, CONTENT_ID), "evidence", altered,
                        ), fixture.backend.private,
                    )
                    fixture.backend.sealed = replace(
                        original, ciphertext=altered, signature_envelope=signature,
                    )
                else:
                    signature = json.loads(original.signature_envelope)
                    text = signature["signatures"][mode]
                    signature["signatures"][mode] = ("A" if text[0] != "A" else "B") + text[1:]
                    fixture.backend.sealed = replace(
                        original,
                        signature_envelope=json.dumps(signature, sort_keys=True, separators=(",", ":")).encode(),
                    )
                with self.assertRaises(Denied):
                    await fixture.gateway.resolve(SESSION, SCOPE, handle)
                self.assertEqual(fixture.backend.calls, ["list", "read"])

    def test_wrapper_requires_canonical_exact_record_confirmation(self):
        fixture = SyntheticFixture(with_gateway=False)
        incomplete = SimpleNamespace(
            list_allowed=fixture.backend.list_allowed,
            read_allowed=fixture.backend.read_allowed,
        )
        with self.assertRaises(TypeError):
            fixture.make_wrapper(incomplete)


if __name__ == "__main__":
    unittest.main()
