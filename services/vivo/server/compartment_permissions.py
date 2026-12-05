"""Fail-closed server-side authorization for maTumbo compartments.

This module is a policy gate, not a content store, decryptor, identity provider,
KMS, or renderer. It never accepts, returns, logs, or persists protected content.
The host must call authorize() before reading/decrypting content and
confirm_release() immediately before releasing plaintext.

All authority ports are injected by the host and must read the current canonical
records. Browser-provided IDs, coordinates, doors, regions, or session claims are
never sufficient authority.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import inspect
import math
import secrets
import time
from typing import Any, Mapping, Protocol
from .production_crypto_policy import assert_production_operation

COMPARTMENT_GRANT_SCHEMA = "matumbo.compartment-grant/1"
PENDING_BINDING_SCHEMA = "matumbo.pending-binding/1"
PERMIT_SCHEMA = "matumbo.compartment-release-permit/1"

RESOURCE_CLASSES = frozenset({
    "public-appearance",
    "personal-content",
    "shared-workspace",
    "executable-behavior",
    "sealed-history",
})
ACTIONS = frozenset({"view", "edit", "run", "share", "transfer-control", "seal"})
MAX_IDENTIFIER_LENGTH = 256
MAX_REVISION = 2**53 - 1
RELEASE_PERMIT_TTL_SECONDS = 30.0
MAX_ACTIVE_PERMITS = 4096


class PendingBindingPersistenceError(RuntimeError):
    """The protected item remains sealed because the pending record was not saved."""


class PendingBindingStore(Protocol):
    async def record_pending_binding(
        self, record: Mapping[str, Any], *, pending_id: str | None = None
    ) -> str: ...

    async def resolve_pending_binding(
        self, pending_id: str, resolution: Mapping[str, Any]
    ) -> None: ...


@dataclass(frozen=True, slots=True)
class CompartmentRequest:
    world_id: str
    world_version: str
    object_id: str
    compartment_id: str
    region_id: str
    resource_class: str
    action: str
    audience: str
    object_revision: int
    source_revision: int
    policy_epoch: int

    @classmethod
    def parse(cls, value: Mapping[str, Any]) -> "CompartmentRequest":
        required = {
            "world_id", "world_version", "object_id", "compartment_id", "region_id",
            "resource_class", "action", "audience", "object_revision",
            "source_revision", "policy_epoch",
        }
        if not isinstance(value, Mapping) or set(value) != required:
            raise ValueError("COMPARTMENT_REQUEST_SHAPE_INVALID")
        for name in ("world_id", "world_version", "object_id", "compartment_id", "region_id", "audience"):
            _identifier(value[name], name)
        if value["resource_class"] not in RESOURCE_CLASSES:
            raise ValueError("COMPARTMENT_RESOURCE_CLASS_INVALID")
        if value["action"] not in ACTIONS:
            raise ValueError("COMPARTMENT_ACTION_INVALID")
        for name in ("object_revision", "source_revision", "policy_epoch"):
            _revision(value[name], name)
        return cls(**{name: value[name] for name in required})

    def as_dict(self) -> dict[str, Any]:
        return {
            "world_id": self.world_id,
            "world_version": self.world_version,
            "object_id": self.object_id,
            "compartment_id": self.compartment_id,
            "region_id": self.region_id,
            "resource_class": self.resource_class,
            "action": self.action,
            "audience": self.audience,
            "object_revision": self.object_revision,
            "source_revision": self.source_revision,
            "policy_epoch": self.policy_epoch,
        }


@dataclass(frozen=True, slots=True)
class ReleasePermit:
    """Process-local, one-use permit. Never serialize it to a browser or log."""

    schema: str
    permit_id: str
    _token: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class AuthorizationDecision:
    authorized: bool
    status: str
    permit: ReleasePermit | None = None
    pending_binding: Mapping[str, Any] | None = None
    reason_code: str | None = None


@dataclass(frozen=True, slots=True)
class _PermitState:
    permit: ReleasePermit
    request: CompartmentRequest
    session_id: str
    session_authorization_epoch: str
    principal_id: str
    device_id: str
    grant_id: str
    expires_at: float


def _identifier(value: Any, label: str) -> str:
    if (not isinstance(value, str) or not 1 <= len(value) <= MAX_IDENTIFIER_LENGTH
            or value != value.strip() or any(ord(c) < 32 or ord(c) == 127 for c in value)):
        raise ValueError(label + "_INVALID")
    return value


def _revision(value: Any, label: str) -> int:
    if type(value) is not int or not 0 <= value <= MAX_REVISION:
        raise ValueError(label + "_INVALID")
    return value


def _timestamp(value: Any, label: str) -> float:
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError(label + "_INVALID")
    return float(value)


async def _call(port, *args, **kwargs):
    value = port(*args, **kwargs)
    if inspect.isawaitable(value):
        value = await value
    return value


class CompartmentPermissionAuthority:
    """Checks current grants twice and issues a one-use release permit.

    Required trusted ports:
      resolve_session(session_id) -> authenticated server session mapping, including authorization_epoch
      resolve_compartment(request) -> current canonical compartment mapping
      resolve_grant(session, request) -> current grant mapping or None
      pending_store -> durable owner-visible pending-binding store

    The callbacks must not trust browser-supplied principal, device, owner,
    policy-epoch, revision, or grant data.
    """

    def __init__(self, *, resolve_session, resolve_compartment, resolve_grant,
                 pending_store: PendingBindingStore, now=time.time, permit_clock=time.monotonic):
        for name, port in (("resolve_session", resolve_session),
                           ("resolve_compartment", resolve_compartment),
                           ("resolve_grant", resolve_grant)):
            if not callable(port):
                raise TypeError(name + " trusted authority port required")
        if not callable(getattr(pending_store, "record_pending_binding", None)) or not callable(
                getattr(pending_store, "resolve_pending_binding", None)):
            raise TypeError("durable pending-binding store required")
        if not callable(now) or not callable(permit_clock):
            raise TypeError("wall and monotonic clocks required")
        self._resolve_session = resolve_session
        self._resolve_compartment = resolve_compartment
        self._resolve_grant = resolve_grant
        self._pending_store = pending_store
        self._now = now
        self._permit_clock = permit_clock
        self._permits: dict[str, _PermitState] = {}

    def _validate_session(self, session: Any, session_id: str, session_authorization_epoch: str,
                          session_principal_id: str, request: CompartmentRequest) -> tuple[str, str]:
        if not isinstance(session, Mapping):
            raise ValueError("SESSION_NOT_AUTHENTICATED")
        if session.get("authenticated") is not True or session.get("revoked") is not False:
            raise ValueError("SESSION_NOT_AUTHENTICATED")
        if session.get("session_id") != session_id:
            raise ValueError("SESSION_BINDING_MISMATCH")
        expected_epoch = _identifier(session_authorization_epoch, "expected_authorization_epoch")
        actual_epoch = _identifier(session.get("authorization_epoch"), "authorization_epoch")
        if actual_epoch != expected_epoch:
            raise ValueError("SESSION_AUTHORIZATION_EPOCH_MISMATCH")
        principal_id = _identifier(session.get("principal_id"), "principal_id")
        if principal_id != _identifier(session_principal_id, "expected_principal_id"):
            raise ValueError("SESSION_PRINCIPAL_MISMATCH")
        device_id = _identifier(session.get("device_id"), "device_id")
        if session.get("world_id") != request.world_id or session.get("world_version") != request.world_version:
            raise ValueError("SESSION_WORLD_MISMATCH")
        if _timestamp(session.get("expires_at"), "session_expires_at") <= self._now():
            raise ValueError("SESSION_EXPIRED")
        return principal_id, device_id

    @staticmethod
    def _validate_compartment(canonical: Any, request: CompartmentRequest) -> None:
        if not isinstance(canonical, Mapping):
            raise ValueError("COMPARTMENT_NOT_CURRENT")
        canonical_fields = (
            "world_id", "world_version", "object_id", "compartment_id", "region_id",
            "resource_class", "object_revision", "source_revision", "policy_epoch",
        )
        for key in canonical_fields:
            if canonical.get(key) != getattr(request, key):
                raise ValueError("COMPARTMENT_BINDING_MISMATCH")
        if canonical.get("active") is not True or canonical.get("deleted") is not False:
            raise ValueError("COMPARTMENT_NOT_ACTIVE")
        if type(canonical.get("delegation_allowed")) is not bool:
            raise ValueError("COMPARTMENT_DELEGATION_POLICY_INVALID")
        canonical_delegator = canonical.get("delegation_authorized_by")
        if canonical_delegator is not None:
            _identifier(canonical_delegator, "canonical_delegation_authorized_by")
        if canonical.get("delegation_allowed") is not True and canonical_delegator is not None:
            raise ValueError("COMPARTMENT_DELEGATION_POLICY_INVALID")

    def _validate_grant(self, grant: Any, session: Mapping[str, Any],
                        request: CompartmentRequest, canonical: Mapping[str, Any]) -> str:
        required = {
            "schema", "grant_id", "recipient_id", "device_id", "world_id", "world_version",
            "object_id", "compartment_id", "region_id", "resource_class", "action", "audience",
            "object_revision", "source_revision", "policy_epoch", "valid_from", "expires_at",
            "active", "revoked", "delegation", "delegation_authorized_by",
        }
        if not isinstance(grant, Mapping) or not required.issubset(grant):
            raise ValueError("GRANT_INVALID")
        if grant.get("schema") != COMPARTMENT_GRANT_SCHEMA:
            raise ValueError("GRANT_SCHEMA_INVALID")
        if set(grant) - required:
            raise ValueError("GRANT_FIELDS_INVALID")
        principal_id = session["principal_id"]
        device_id = session["device_id"]
        expected = request.as_dict()
        for key, value in expected.items():
            if grant.get(key) != value:
                raise ValueError("GRANT_BINDING_MISMATCH")
        if grant.get("recipient_id") != principal_id or grant.get("device_id") != device_id:
            raise ValueError("GRANT_RECIPIENT_MISMATCH")
        if grant.get("active") is not True or grant.get("revoked") is not False:
            raise ValueError("GRANT_REVOKED_OR_INACTIVE")
        valid_from = _timestamp(grant.get("valid_from"), "grant_valid_from")
        expires_at = _timestamp(grant.get("expires_at"), "grant_expires_at")
        if not valid_from <= self._now() < expires_at:
            raise ValueError("GRANT_OUTSIDE_VALIDITY_WINDOW")
        if type(grant.get("delegation")) is not bool:
            raise ValueError("GRANT_DELEGATION_INVALID")
        if grant["delegation"]:
            delegated_by = grant.get("delegation_authorized_by")
            if (canonical.get("delegation_allowed") is not True
                    or not isinstance(delegated_by, str) or not delegated_by.strip()
                    or delegated_by != canonical.get("delegation_authorized_by")):
                raise ValueError("GRANT_DELEGATION_NOT_EXPLICITLY_AUTHORIZED")
        elif grant.get("delegation_authorized_by") is not None:
            raise ValueError("GRANT_DELEGATION_METADATA_INVALID")
        return _identifier(grant.get("grant_id"), "grant_id")

    async def _current_binding(self, request: CompartmentRequest, session_id: str,
                              session_authorization_epoch: str, session_principal_id: str):
        session = await _call(self._resolve_session, session_id)
        principal_id, device_id = self._validate_session(
            session, session_id, session_authorization_epoch, session_principal_id, request
        )
        canonical = await _call(self._resolve_compartment, request.as_dict())
        self._validate_compartment(canonical, request)
        grant = await _call(self._resolve_grant, session, request.as_dict())
        grant_id = self._validate_grant(grant, session, request, canonical)
        return session, canonical, grant, principal_id, device_id, grant_id

    @staticmethod
    def _security_snapshot(session, canonical, grant, grant_id):
        return (
            session.get("session_id"), session.get("authorization_epoch"),
            session.get("principal_id"), session.get("device_id"),
            session.get("world_id"), session.get("world_version"), session.get("expires_at"),
            canonical.get("object_id"), canonical.get("compartment_id"), canonical.get("region_id"),
            canonical.get("policy_epoch"),
            canonical.get("object_revision"), canonical.get("source_revision"),
            canonical.get("delegation_authorized_by"),
            grant_id, grant.get("valid_from"), grant.get("expires_at"),
            grant.get("active"), grant.get("revoked"), grant.get("delegation"),
            grant.get("delegation_authorized_by"),
        )

    @staticmethod
    def _safe_hint(raw: Any) -> dict[str, Any]:
        if not isinstance(raw, Mapping):
            return {}
        fields = ("world_id", "world_version", "object_id", "compartment_id", "region_id", "resource_class", "action", "audience")
        hint = {}
        for key in fields:
            value = raw.get(key)
            if isinstance(value, str) and 1 <= len(value) <= MAX_IDENTIFIER_LENGTH and value == value.strip():
                hint[key] = value
        for key in ("object_revision", "source_revision", "policy_epoch"):
            value = raw.get(key)
            if type(value) is int and 0 <= value <= MAX_REVISION:
                hint[key] = value
        return hint

    async def _record_pending(self, raw_request: Any, *, pending_id: str | None = None):
        record = {
            "schema": PENDING_BINDING_SCHEMA,
            "status": "pending",
            "created_at": float(self._now()),
            "reason_code": "AUTHORIZATION_NOT_CONFIRMED",
            "recoverable": True,
            "visibility": "owner-authority",
            "scope_hint": self._safe_hint(raw_request),
        }
        try:
            stored_id = await _call(self._pending_store.record_pending_binding, record, pending_id=pending_id)
        except Exception as error:
            raise PendingBindingPersistenceError(
                "PENDING_BINDING_PERSISTENCE_UNAVAILABLE; protected content remains sealed"
            ) from error
        if not isinstance(stored_id, str) or not stored_id.strip():
            raise PendingBindingPersistenceError(
                "PENDING_BINDING_ID_MISSING; protected content remains sealed"
            )
        return {
            "schema": PENDING_BINDING_SCHEMA,
            "pending_id": stored_id,
            "status": "pending",
            "reason_code": "AUTHORIZATION_NOT_CONFIRMED",
            "recoverable": True,
        }

    async def record_pending_binding(self, raw_request: Any) -> AuthorizationDecision:
        """Persist a fail-closed record for an adapter-level scope/session mismatch."""
        pending = await self._record_pending(raw_request)
        return AuthorizationDecision(
            False, "pending-binding", pending_binding=pending,
            reason_code="AUTHORIZATION_NOT_CONFIRMED",
        )

    async def authorize(self, request: Mapping[str, Any], *, session_id: str,
                        session_authorization_epoch: str, session_principal_id: str,
                        pending_id: str | None = None) -> AuthorizationDecision:
        """Authorize scope only; no protected bytes are fetched or returned."""
        try:
            assert_production_operation("authorize", authority="canonical-compartment-acl")
            normalized = CompartmentRequest.parse(request)
            session, canonical, grant, principal_id, device_id, grant_id = await self._current_binding(
                normalized, session_id, session_authorization_epoch, session_principal_id
            )
            first = self._security_snapshot(session, canonical, grant, grant_id)
            # Re-read all authorities after the first grant check. A stale or
            # revoked binding cannot survive the asynchronous permission boundary.
            session2, canonical2, grant2, principal2, device2, grant_id2 = await self._current_binding(
                normalized, session_id, session_authorization_epoch, session_principal_id
            )
            second = self._security_snapshot(session2, canonical2, grant2, grant_id2)
            if first != second or principal_id != principal2 or device_id != device2:
                raise ValueError("AUTHORITY_CHANGED_DURING_CHECK")
            issued_at = _timestamp(self._permit_clock(), "permit_issued_at")
            for old_token, old_state in tuple(self._permits.items()):
                if old_state.expires_at <= issued_at:
                    self._permits.pop(old_token, None)
            if len(self._permits) >= MAX_ACTIVE_PERMITS:
                raise ValueError("RELEASE_PERMIT_CAPACITY_EXCEEDED")
            token = secrets.token_urlsafe(32)
            permit = ReleasePermit(PERMIT_SCHEMA, secrets.token_urlsafe(12), token)
            self._permits[token] = _PermitState(
                permit, normalized, session_id, session_authorization_epoch,
                principal_id, device_id, grant_id, issued_at + RELEASE_PERMIT_TTL_SECONDS,
            )
            return AuthorizationDecision(True, "authorized", permit=permit)
        except PendingBindingPersistenceError:
            raise
        except Exception:
            pending = await self._record_pending(request, pending_id=pending_id)
            return AuthorizationDecision(False, "pending-binding", pending_binding=pending,
                                          reason_code="AUTHORIZATION_NOT_CONFIRMED")

    async def confirm_release(self, permit: ReleasePermit) -> AuthorizationDecision:
        """Recheck immediately before plaintext release and consume the permit once."""
        state = None
        if (isinstance(permit, ReleasePermit) and permit.schema == PERMIT_SCHEMA
                and isinstance(permit._token, str)):
            state = self._permits.get(permit._token)
            if state is not None and state.permit is permit:
                # Consume synchronously before any await so concurrent confirmations
                # cannot both pass the one-use permit check.
                self._permits.pop(permit._token, None)
            else:
                state = None
        if state is None:
            pending = await self._record_pending({})
            return AuthorizationDecision(False, "pending-binding", pending_binding=pending,
                                          reason_code="AUTHORIZATION_NOT_CONFIRMED")
        if state.expires_at <= self._permit_clock():
            pending = await self._record_pending(state.request.as_dict())
            return AuthorizationDecision(False, "pending-binding", pending_binding=pending,
                                          reason_code="AUTHORIZATION_NOT_CONFIRMED")
        try:
            assert_production_operation("authorize", authority="canonical-compartment-acl")
            session, canonical, grant, principal_id, device_id, grant_id = await self._current_binding(
                state.request, state.session_id, state.session_authorization_epoch, state.principal_id
            )
            if principal_id != state.principal_id or device_id != state.device_id or grant_id != state.grant_id:
                raise ValueError("AUTHORITY_CHANGED_BEFORE_RELEASE")
            return AuthorizationDecision(True, "release-confirmed")
        except PendingBindingPersistenceError:
            raise
        except Exception:
            pending = await self._record_pending(state.request.as_dict())
            return AuthorizationDecision(False, "pending-binding", pending_binding=pending,
                                          reason_code="AUTHORIZATION_NOT_CONFIRMED")

    async def retry_pending(self, pending_id: str, request: Mapping[str, Any], *, session_id: str,
                            session_authorization_epoch: str, session_principal_id: str) -> AuthorizationDecision:
        """Re-evaluate a pending binding after an owner repairs its grant/binding."""
        _identifier(pending_id, "pending_id")
        decision = await self.authorize(
            request, session_id=session_id,
            session_authorization_epoch=session_authorization_epoch,
            session_principal_id=session_principal_id, pending_id=pending_id
        )
        if not decision.authorized:
            return decision
        try:
            await _call(self._pending_store.resolve_pending_binding, pending_id, {
                "status": "resolved",
                "resolved_at": float(self._now()),
                "resolution": "CURRENT_AUTHORITY_RECHECKED",
            })
        except Exception as error:
            if decision.permit is not None:
                self._permits.pop(decision.permit._token, None)
            raise PendingBindingPersistenceError(
                "PENDING_BINDING_RESOLUTION_PERSISTENCE_FAILED; release remains denied"
            ) from error
        return decision

    async def deny_permit(self, permit: ReleasePermit) -> bool:
        """Consume an uncompleted permit and persist a pending binding."""
        if (not isinstance(permit, ReleasePermit) or permit.schema != PERMIT_SCHEMA
                or not isinstance(permit._token, str)):
            return False
        state = self._permits.get(permit._token)
        if state is None or state.permit is not permit:
            return False
        self._permits.pop(permit._token, None)
        await self._record_pending(state.request.as_dict())
        return True


class PermissionEnforcingCanonicalAuthority:
    """Adapter for the existing contextual-content CanonicalAuthority protocol.

    It wraps an existing canonical repository; it is not a new content store. The
    trusted request_for_scope callback maps the gateway's world/version/object/
    revision/region to a compartment request, including canonical resource class
    and audience. The adapter only supports read-only `view` for this gateway.
    """

    def __init__(self, canonical_authority, permission_authority: CompartmentPermissionAuthority,
                 *, request_for_scope, denied_error):
        if not all(callable(getattr(canonical_authority, method, None)) for method in
                   ("list_allowed", "read_allowed", "confirm_allowed")):
            raise TypeError("current encrypted canonical content authority required")
        if not isinstance(permission_authority, CompartmentPermissionAuthority):
            raise TypeError("CompartmentPermissionAuthority required")
        if not callable(request_for_scope) or not callable(denied_error):
            raise TypeError("trusted scope mapper and denial factory required")
        self._canonical = canonical_authority
        self._permission = permission_authority
        self._request_for_scope = request_for_scope
        self._denied_error = denied_error

    @staticmethod
    def _scope_value(scope, name):
        if isinstance(scope, Mapping):
            return scope.get(name)
        return getattr(scope, name, None)

    @classmethod
    def _scope_hint(cls, scope) -> dict[str, Any]:
        return {
            "world_id": cls._scope_value(scope, "world_id"),
            "world_version": cls._scope_value(scope, "world_version"),
            "object_id": cls._scope_value(scope, "object_id"),
            "region_id": cls._scope_value(scope, "region_id"),
            "object_revision": cls._scope_value(scope, "object_revision"),
            "source_revision": cls._scope_value(scope, "source_revision"),
        }

    async def _authorize_scope(self, session, scope):
        try:
            raw_request = await _call(self._request_for_scope, session, scope)
        except Exception:
            await self._permission.record_pending_binding(self._scope_hint(scope))
            raise self._denied_error()
        try:
            request = CompartmentRequest.parse(raw_request)
        except Exception:
            await self._permission.record_pending_binding(raw_request)
            raise self._denied_error()
        expected = {
            "world_id": self._scope_value(scope, "world_id"),
            "world_version": self._scope_value(scope, "world_version"),
            "object_id": self._scope_value(scope, "object_id"),
            "region_id": self._scope_value(scope, "region_id"),
            "object_revision": self._scope_value(scope, "object_revision"),
            "source_revision": self._scope_value(scope, "source_revision"),
        }
        if any(getattr(request, key) != value for key, value in expected.items()) or request.action != "view":
            await self._permission.record_pending_binding(raw_request)
            raise self._denied_error()
        session_id = self._scope_value(session, "session_id")
        session_authorization_epoch = self._scope_value(session, "authorization_epoch")
        session_principal_id = self._scope_value(session, "principal_id")
        if (not isinstance(session_id, str) or not session_id
                or not isinstance(session_authorization_epoch, str) or not session_authorization_epoch
                or not isinstance(session_principal_id, str) or not session_principal_id):
            await self._permission.record_pending_binding(raw_request)
            raise self._denied_error()
        decision = await self._permission.authorize(
            request.as_dict(), session_id=session_id,
            session_authorization_epoch=session_authorization_epoch,
            session_principal_id=session_principal_id,
        )
        if not decision.authorized or decision.permit is None:
            raise self._denied_error()
        return decision.permit

    async def _authorized_read(self, session, scope, operation):
        permit = await self._authorize_scope(session, scope)
        try:
            value = await operation()
            final = await self._permission.confirm_release(permit)
            if not final.authorized:
                raise self._denied_error()
            return value
        finally:
            # If the canonical item ACL or repository read fails, consume the
            # permit and preserve a recoverable pending-binding record. If the
            # final check already consumed it, this is a harmless no-op.
            await self._permission.deny_permit(permit)

    async def list_allowed(self, session, scope, *, limit: int):
        return await self._authorized_read(
            session, scope, lambda: self._canonical.list_allowed(session, scope, limit=limit)
        )

    async def read_allowed(self, session, scope, canonical_content_id: str):
        return await self._authorized_read(
            session, scope, lambda: self._canonical.read_allowed(session, scope, canonical_content_id)
        )

    async def confirm_allowed(self, session, scope, canonical_content_id: str, expected):
        """Bind final plaintext release to current permission and the exact sealed record.

        The gateway calls this after native signature and payload verification.
        A false/failed canonical confirmation denies before the permit is consumed,
        so _authorized_read also preserves its pending-binding recovery record.
        """
        async def confirm_current_record():
            confirmed = await self._canonical.confirm_allowed(
                session, scope, canonical_content_id, expected
            )
            if confirmed is not True:
                raise self._denied_error()
            return True

        return await self._authorized_read(session, scope, confirm_current_record)
