import asyncio
import copy
import unittest
from dataclasses import dataclass

from services.vivo.server.compartment_permissions import (
    COMPARTMENT_GRANT_SCHEMA,
    CompartmentPermissionAuthority,
    PermissionEnforcingCanonicalAuthority,
    PendingBindingPersistenceError,
)


class MemoryPendingStore:
    def __init__(self):
        self.records = {}
        self.fail_writes = False

    async def record_pending_binding(self, record, *, pending_id=None):
        if self.fail_writes:
            raise OSError("simulated persistence outage")
        key = pending_id or f"pending-{len(self.records) + 1}"
        self.records[key] = copy.deepcopy(dict(record))
        return key

    async def resolve_pending_binding(self, pending_id, resolution):
        if self.fail_writes:
            raise OSError("simulated persistence outage")
        if pending_id not in self.records:
            raise KeyError(pending_id)
        self.records[pending_id].update(copy.deepcopy(dict(resolution)))




class GatewayScope:
    world_id = "world-1"
    world_version = "v7"
    object_id = "obj_0123456789abcdef0123456789abcdef"
    object_revision = 8
    source_revision = 4
    region_id = "seal:ring:outer"


class GatewaySession:
    session_id = "session-1"
    authorization_epoch = "epoch-1"
    principal_id = "owner-1"


@dataclass(frozen=True)
class GatewayVisibleRef:
    canonical_content_id: str
    kind: str


class CompartmentCanonicalAuthority:
    def __init__(self):
        self.calls = []
        self.value = {"private": "value"}
        self.fail_read = False
        self.revoke_during_read = None

    async def list_allowed(self, session, scope, *, limit):
        self.calls.append("list")
        return (GatewayVisibleRef("opaque-ref", "evidence"),)

    async def read_allowed(self, session, scope, canonical_content_id):
        self.calls.append("read")
        if self.fail_read:
            raise PermissionError("canonical item ACL denied")
        value = self.value
        if self.revoke_during_read is not None:
            self.revoke_during_read()
        return value

    async def confirm_allowed(self, session, scope, canonical_content_id, expected):
        self.calls.append("confirm")
        return expected is self.value


class CompartmentDenied(Exception):
    pass


class CompartmentPermissionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.clock = [1000.0]
        self.permit_clock = [1000.0]
        self.request = {
            "world_id": "world-1",
            "world_version": "v7",
            "object_id": "obj_0123456789abcdef0123456789abcdef",
            "compartment_id": "compartment-private-studio",
            "region_id": "seal:ring:outer",
            "resource_class": "personal-content",
            "action": "view",
            "audience": "owner-device",
            "object_revision": 8,
            "source_revision": 4,
            "policy_epoch": 3,
        }
        self.session = {
            "authenticated": True,
            "revoked": False,
            "session_id": "session-1",
            "authorization_epoch": "epoch-1",
            "principal_id": "owner-1",
            "device_id": "device-1",
            "world_id": "world-1",
            "world_version": "v7",
            "expires_at": 2000.0,
        }
        self.canonical = {
            **self.request,
            "active": True,
            "deleted": False,
            "delegation_allowed": False,
            "delegation_authorized_by": None,
        }
        self.grant = {
            "schema": COMPARTMENT_GRANT_SCHEMA,
            "grant_id": "grant-1",
            "recipient_id": "owner-1",
            "device_id": "device-1",
            **self.request,
            "valid_from": 900.0,
            "expires_at": 1500.0,
            "active": True,
            "revoked": False,
            "delegation": False,
            "delegation_authorized_by": None,
        }
        self.pending = MemoryPendingStore()
        self.authority = self.make_authority()

    def make_authority(self):
        async def resolve_session(session_id):
            if session_id != self.session["session_id"]:
                return None
            return copy.deepcopy(self.session)

        async def resolve_compartment(request):
            if self.canonical is None:
                return None
            return copy.deepcopy(self.canonical)

        async def resolve_grant(session, request):
            if self.grant is None:
                return None
            return copy.deepcopy(self.grant)

        return CompartmentPermissionAuthority(
            resolve_session=resolve_session,
            resolve_compartment=resolve_compartment,
            resolve_grant=resolve_grant,
            pending_store=self.pending,
            now=lambda: self.clock[0],
            permit_clock=lambda: self.permit_clock[0],
        )

    async def test_exact_current_grant_authorizes_and_permit_is_one_use(self):
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertTrue(decision.authorized)
        self.assertEqual(decision.status, "authorized")
        self.assertIsNotNone(decision.permit)
        self.assertFalse(hasattr(decision, "content"))

        released = await self.authority.confirm_release(decision.permit)
        self.assertTrue(released.authorized)
        self.assertEqual(released.status, "release-confirmed")

        replay = await self.authority.confirm_release(decision.permit)
        self.assertFalse(replay.authorized)
        self.assertEqual(replay.status, "pending-binding")

    async def test_missing_grant_creates_recoverable_owner_visible_pending_record(self):
        self.grant = None
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        self.assertEqual(decision.status, "pending-binding")
        self.assertTrue(decision.pending_binding["recoverable"])
        self.assertEqual(decision.pending_binding["reason_code"], "AUTHORIZATION_NOT_CONFIRMED")
        stored = self.pending.records[decision.pending_binding["pending_id"]]
        self.assertEqual(stored["visibility"], "owner-authority")
        self.assertEqual(stored["scope_hint"]["object_id"], self.request["object_id"])
        self.assertNotIn("content", stored)
        self.assertNotIn("plaintext", stored)
        self.assertNotIn("key", stored)

    async def test_stale_revision_or_policy_epoch_fails_sealed(self):
        self.request["object_revision"] += 1
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        self.assertEqual(decision.status, "pending-binding")

        self.request["object_revision"] -= 1
        self.request["policy_epoch"] += 1
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        self.assertEqual(decision.status, "pending-binding")

    async def test_wrong_recipient_or_device_is_denied(self):
        self.grant["recipient_id"] = "other-person"
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        self.grant["recipient_id"] = "owner-1"
        self.grant["device_id"] = "other-device"
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)

    async def test_expired_and_revoked_grants_are_denied(self):
        self.grant["expires_at"] = self.clock[0]
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        self.grant["expires_at"] = 1500.0
        self.grant["revoked"] = True
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)

    async def test_delegation_is_disabled_unless_canonical_policy_and_grant_both_allow_it(self):
        self.grant["delegation"] = True
        self.grant["delegation_authorized_by"] = "owner-1"
        denied = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(denied.authorized)

        self.canonical["delegation_allowed"] = True
        self.canonical["delegation_authorized_by"] = "owner-1"
        allowed = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertTrue(allowed.authorized)

    async def test_revocation_between_authorize_and_release_blocks_plaintext_release(self):
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertTrue(decision.authorized)
        self.grant["revoked"] = True
        release = await self.authority.confirm_release(decision.permit)
        self.assertFalse(release.authorized)
        self.assertEqual(release.status, "pending-binding")

    async def test_expired_or_revoked_session_is_denied(self):
        self.session["revoked"] = True
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        self.session["revoked"] = False
        self.session["expires_at"] = self.clock[0]
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)

    async def test_request_cannot_smuggle_content_into_permission_or_pending_record(self):
        forged = {**self.request, "content": "private plaintext", "key": "secret"}
        decision = await self.authority.authorize(forged, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        record = self.pending.records[decision.pending_binding["pending_id"]]
        self.assertNotIn("content", record)
        self.assertNotIn("key", record)
        self.assertNotIn("private plaintext", repr(record))

    async def test_pending_binding_can_be_retried_and_resolved_after_owner_repairs_grant(self):
        self.grant = None
        pending = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        pending_id = pending.pending_binding["pending_id"]
        self.grant = copy.deepcopy(self.grant) if self.grant else {
            "schema": COMPARTMENT_GRANT_SCHEMA,
            "grant_id": "grant-repaired",
            "recipient_id": "owner-1",
            "device_id": "device-1",
            **self.request,
            "valid_from": 900.0,
            "expires_at": 1500.0,
            "active": True,
            "revoked": False,
            "delegation": False,
            "delegation_authorized_by": None,
        }
        retried = await self.authority.retry_pending(pending_id, self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertTrue(retried.authorized)
        self.assertEqual(self.pending.records[pending_id]["status"], "resolved")

    async def test_pending_store_outage_fails_closed(self):
        self.grant = None
        self.pending.fail_writes = True
        with self.assertRaises(PendingBindingPersistenceError):
            await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")



    async def test_release_permit_is_single_use_under_concurrent_confirmation(self):
        entered = asyncio.Event()
        release = asyncio.Event()

        async def resolve_session(session_id):
            entered.set()
            await release.wait()
            return copy.deepcopy(self.session)

        authority = CompartmentPermissionAuthority(
            resolve_session=resolve_session,
            resolve_compartment=lambda request: copy.deepcopy(self.canonical),
            resolve_grant=lambda session, request: copy.deepcopy(self.grant),
            pending_store=self.pending,
            now=lambda: self.clock[0],
            permit_clock=lambda: self.permit_clock[0],
        )
        release.set()
        decision = await authority.authorize(
            self.request, session_id="session-1",
            session_authorization_epoch="epoch-1", session_principal_id="owner-1",
        )
        self.assertTrue(decision.authorized)
        release.clear()
        entered.clear()

        first = asyncio.create_task(authority.confirm_release(decision.permit))
        await entered.wait()
        second = asyncio.create_task(authority.confirm_release(decision.permit))
        second_result = await second
        release.set()
        first_result = await first

        self.assertEqual(sum(result.authorized for result in (first_result, second_result)), 1)
        self.assertEqual(len(self.pending.records), 1)
        self.assertEqual(next(iter(self.pending.records.values()))["status"], "pending")

    async def test_release_permit_expiry_uses_monotonic_clock_not_wall_clock(self):
        decision = await self.authority.authorize(
            self.request, session_id="session-1",
            session_authorization_epoch="epoch-1", session_principal_id="owner-1",
        )
        self.assertTrue(decision.authorized)
        self.clock[0] = 1200.0
        release = await self.authority.confirm_release(decision.permit)
        self.assertTrue(release.authorized)

    async def test_release_permit_secret_is_not_exposed_and_expires(self):
        decision = await self.authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertTrue(decision.authorized)
        permit = decision.permit
        self.assertNotEqual(permit.permit_id, permit._token)
        self.assertNotIn(permit._token, repr(permit))
        self.permit_clock[0] += 31.0
        expired = await self.authority.confirm_release(permit)
        self.assertFalse(expired.authorized)
        self.assertEqual(expired.status, "pending-binding")

    def make_gateway_authority(self, canonical):
        return PermissionEnforcingCanonicalAuthority(
            canonical,
            self.authority,
            request_for_scope=lambda session, scope: copy.deepcopy(self.request),
            denied_error=CompartmentDenied,
        )

    async def test_existing_canonical_authority_protocol_is_wrapped_before_manifest_and_read(self):
        canonical = CompartmentCanonicalAuthority()
        protected = self.make_gateway_authority(canonical)
        refs = await protected.list_allowed(GatewaySession(), GatewayScope(), limit=32)
        self.assertEqual(refs, (GatewayVisibleRef("opaque-ref", "evidence"),))
        value = await protected.read_allowed(GatewaySession(), GatewayScope(), "opaque-ref")
        self.assertEqual(value, {"private": "value"})
        self.assertEqual(canonical.calls, ["list", "read"])
        self.assertEqual(self.pending.records, {})

    async def test_gateway_region_maps_to_a_distinct_canonical_compartment(self):
        canonical = CompartmentCanonicalAuthority()
        protected = self.make_gateway_authority(canonical)
        refs = await protected.list_allowed(GatewaySession(), GatewayScope(), limit=32)
        self.assertEqual(refs, (GatewayVisibleRef("opaque-ref", "evidence"),))
        self.assertEqual(canonical.calls, ["list"])
        self.assertNotEqual(self.request["region_id"], self.request["compartment_id"])

    async def test_gateway_region_substitution_is_denied_and_recorded(self):
        canonical = CompartmentCanonicalAuthority()
        protected = PermissionEnforcingCanonicalAuthority(
            canonical, self.authority,
            request_for_scope=lambda session, scope: {
                **self.request, "region_id": "seal:ring:core"
            },
            denied_error=CompartmentDenied,
        )
        with self.assertRaises(CompartmentDenied):
            await protected.list_allowed(GatewaySession(), GatewayScope(), limit=32)
        self.assertEqual(canonical.calls, [])
        self.assertEqual(len(self.pending.records), 1)
        pending_record = next(iter(self.pending.records.values()))
        self.assertEqual(pending_record["scope_hint"]["region_id"], "seal:ring:core")

    async def test_gateway_authorization_epoch_mismatch_is_denied_before_repository_read(self):
        canonical = CompartmentCanonicalAuthority()
        protected = self.make_gateway_authority(canonical)
        stale_session = GatewaySession()
        stale_session.authorization_epoch = "epoch-stale"
        with self.assertRaises(CompartmentDenied):
            await protected.list_allowed(stale_session, GatewayScope(), limit=32)
        self.assertEqual(canonical.calls, [])
        self.assertEqual(len(self.pending.records), 1)

    async def test_gateway_principal_mismatch_is_denied_before_repository_read(self):
        canonical = CompartmentCanonicalAuthority()
        protected = self.make_gateway_authority(canonical)
        stale_session = GatewaySession()
        stale_session.principal_id = "other-principal"
        with self.assertRaises(CompartmentDenied):
            await protected.list_allowed(stale_session, GatewayScope(), limit=32)
        self.assertEqual(canonical.calls, [])
        self.assertEqual(len(self.pending.records), 1)

    async def test_gateway_authorization_epoch_change_during_read_blocks_release(self):
        canonical = CompartmentCanonicalAuthority()
        canonical.revoke_during_read = lambda: self.session.update({"authorization_epoch": "epoch-2"})
        protected = self.make_gateway_authority(canonical)
        with self.assertRaises(CompartmentDenied):
            await protected.read_allowed(GatewaySession(), GatewayScope(), "opaque-ref")
        self.assertEqual(canonical.calls, ["read"])
        self.assertEqual(len(self.pending.records), 1)

    async def test_gateway_adapter_does_not_release_value_if_grant_is_revoked_during_read(self):
        canonical = CompartmentCanonicalAuthority()
        canonical.revoke_during_read = lambda: self.grant.update({"revoked": True})
        protected = self.make_gateway_authority(canonical)
        with self.assertRaises(CompartmentDenied):
            await protected.read_allowed(GatewaySession(), GatewayScope(), "opaque-ref")
        self.assertEqual(canonical.calls, ["read"])
        self.assertEqual(len(self.pending.records), 1)

    async def test_gateway_item_acl_failure_consumes_permit_and_records_pending_binding(self):
        canonical = CompartmentCanonicalAuthority()
        canonical.fail_read = True
        protected = self.make_gateway_authority(canonical)
        with self.assertRaises(PermissionError):
            await protected.read_allowed(GatewaySession(), GatewayScope(), "opaque-ref")
        self.assertEqual(len(self.pending.records), 1)
        self.assertEqual(next(iter(self.pending.records.values()))["status"], "pending")

    async def test_gateway_adapter_never_calls_canonical_repository_without_compartment_grant(self):
        canonical = CompartmentCanonicalAuthority()
        self.grant = None
        protected = self.make_gateway_authority(canonical)
        with self.assertRaises(CompartmentDenied):
            await protected.list_allowed(GatewaySession(), GatewayScope(), limit=32)
        self.assertEqual(canonical.calls, [])
        self.assertEqual(len(self.pending.records), 1)

    async def test_authority_change_during_double_check_creates_pending_record(self):
        calls = {"count": 0}

        async def resolve_compartment(request):
            calls["count"] += 1
            result = copy.deepcopy(self.canonical)
            if calls["count"] > 1:
                result["policy_epoch"] += 1
            return result

        async def resolve_session(session_id):
            return copy.deepcopy(self.session)

        async def resolve_grant(session, request):
            return copy.deepcopy(self.grant)

        authority = CompartmentPermissionAuthority(
            resolve_session=resolve_session,
            resolve_compartment=resolve_compartment,
            resolve_grant=resolve_grant,
            pending_store=self.pending,
            now=lambda: self.clock[0],
            permit_clock=lambda: self.permit_clock[0],
        )
        decision = await authority.authorize(self.request, session_id="session-1", session_authorization_epoch="epoch-1", session_principal_id="owner-1")
        self.assertFalse(decision.authorized)
        self.assertEqual(decision.status, "pending-binding")


if __name__ == "__main__":
    unittest.main()
