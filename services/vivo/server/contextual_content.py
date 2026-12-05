"""Contextual Reality Fabric: protected region gateway (aiohttp adapter).

This module is not a second canonical store or an identity provider. Mount only
with a real authenticated session resolver and a canonical authority that checks
session, scope, current revisions and per-item ACL atomically on every operation.
No encryption or key management is provided here. Do not send protected records
in world bootstrap, snapshots, renderer metadata, logs or presentation streams.
"""
from __future__ import annotations

from dataclasses import dataclass
from collections import OrderedDict
from typing import Any, Awaitable, Callable, Protocol
import asyncio
import hashlib
import json
import math
import secrets
import time
from aiohttp import web

KINDS = frozenset(("evidence", "history", "object", "information"))
BASE = "/api/v1/object-space/contextual-content"
MAX_REVISION = 2**53 - 1
MAX_VALUE_BYTES = 65536
HEADERS = {"Cache-Control": "no-store, private", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff"}

class Denied(Exception):
    """Uniform denial: do not disclose whether a protected record exists."""

class InvalidRequest(Exception):
    pass


def _identifier(x: Any) -> str:
    if not isinstance(x, str) or not 1 <= len(x) <= 256 or x != x.strip() or any(ord(c) < 32 or ord(c) == 127 for c in x):
        raise InvalidRequest("invalid identifier")
    return x


def _revision(x: Any) -> int:
    if type(x) is not int or not 0 <= x <= MAX_REVISION:
        raise InvalidRequest("invalid revision")
    return x

@dataclass(frozen=True, slots=True)
class Session:
    principal_id: str
    session_id: str
    # Auth provider must change this on logout/re-login, revocation, or grant changes.
    authorization_epoch: str

    def __post_init__(self):
        for v in (self.principal_id, self.session_id, self.authorization_epoch):
            _identifier(v)

@dataclass(frozen=True, slots=True)
class Scope:
    world_id: str
    world_version: str
    object_id: str
    object_revision: int
    source_revision: int
    region_id: str

    def __post_init__(self):
        for v in (self.world_id, self.world_version, self.object_id, self.region_id):
            _identifier(v)
        for v in (self.object_revision, self.source_revision):
            _revision(v)

    def public_binding(self, session: Session) -> dict[str, Any]:
        return {"worldId": self.world_id, "worldVersion": self.world_version,
                "objectId": self.object_id, "objectRevision": self.object_revision,
                "sourceRevision": self.source_revision, "regionId": self.region_id,
                "sessionId": session.session_id}

@dataclass(frozen=True, slots=True)
class VisibleRef:
    """Internal canonical reference. Never serialize this object to the browser."""
    canonical_content_id: str
    kind: str

    def __post_init__(self):
        _identifier(self.canonical_content_id)
        if self.kind not in KINDS:
            raise InvalidRequest("unsupported content kind")

class CanonicalAuthority(Protocol):
    async def list_allowed(self, session: Session, scope: Scope, *, limit: int) -> tuple[VisibleRef, ...]:
        """Current canonical revision + session/region/item authorization in one trusted operation.
        Return only authorized refs, in canonical order; raise Denied otherwise.
        """
        ...

    async def read_allowed(self, session: Session, scope: Scope, canonical_content_id: str) -> Any:
        """Recheck current session, exact revision, object, region and per-item ACL and read
        authorized JSON value in one trusted operation. Raise Denied on any failure.
        """
        ...

@dataclass(frozen=True, slots=True)
class _Handle:
    session: Session
    scope: Scope
    ref: VisibleRef
    expires: float

class ContentGateway:
    """Bounded, short-lived, session-scoped handle broker. Restart invalidates handles.

    Memory is not a persistence authority; a fresh manifest is required after
    restart, expiry or revocation. A handle is never sufficient authorization.
    """
    def __init__(self, authority: CanonicalAuthority, *, ttl_seconds: float = 60,
                 capacity: int = 2048, page_limit: int = 32, clock: Callable[[], float] = time.monotonic):
        if type(capacity) is not int or type(page_limit) is not int or not 1 <= page_limit <= 32 or not page_limit <= capacity <= 65536:
            raise ValueError("invalid handle capacity")
        if not isinstance(ttl_seconds, (int, float)) or not math.isfinite(ttl_seconds) or not 1 <= ttl_seconds <= 300:
            raise ValueError("invalid handle lifetime")
        if not callable(getattr(authority, "list_allowed", None)) or not callable(getattr(authority, "read_allowed", None)):
            raise TypeError("canonical authorization provider required")
        self._authority = authority
        self._ttl, self._capacity, self._page_limit, self._clock = ttl_seconds, capacity, page_limit, clock
        self._handles: OrderedDict[str, _Handle] = OrderedDict()
        self._lock = asyncio.Lock()
        self._revocation_generation = 0

    def _prune(self, now: float) -> None:
        for k, v in list(self._handles.items()):
            if v.expires <= now:
                self._handles.pop(k, None)

    @staticmethod
    def _digest(handle: str) -> str:
        return hashlib.sha256(handle.encode("ascii")).hexdigest()

    async def manifest(self, session: Session, scope: Scope) -> dict[str, Any]:
        if not isinstance(session, Session) or not isinstance(scope, Scope):
            raise Denied()
        async with self._lock:
            generation = self._revocation_generation
        refs = await self._authority.list_allowed(session, scope, limit=self._page_limit)
        # Refuse oversize, duplicate or malformed provider results instead of leaking or truncating silently.
        if not isinstance(refs, tuple) or len(refs) > self._page_limit or any(not isinstance(ref, VisibleRef) for ref in refs):
            raise Denied()
        if len({ref.canonical_content_id for ref in refs}) != len(refs):
            raise Denied()
        async with self._lock:
            if generation != self._revocation_generation:
                raise Denied()
            now = self._clock()
            self._prune(now)
            entries = []
            for ref in refs:
                handle = secrets.token_urlsafe(32)
                key = self._digest(handle)
                while key in self._handles:
                    handle = secrets.token_urlsafe(32)
                    key = self._digest(handle)
                while len(self._handles) >= self._capacity:
                    self._handles.popitem(last=False)
                self._handles[key] = _Handle(session, scope, ref, now + self._ttl)
                # No actual labels, paths, canonical IDs, values, hashes of values or summaries.
                entries.append({"id": handle, "kind": ref.kind, "label": f"Artifact {len(entries) + 1}"})
        return {"schema": "matumbo.contextual-region/v1", **scope.public_binding(session), "entries": entries}

    async def resolve(self, session: Session, scope: Scope, handle: str) -> dict[str, Any]:
        if not isinstance(session, Session) or not isinstance(scope, Scope):
            raise Denied()
        if not isinstance(handle, str) or len(handle) != 43 or not handle.isascii() or any(not (c.isalnum() or c in "_-") for c in handle):
            raise Denied()
        key = self._digest(handle)
        async with self._lock:
            now = self._clock()
            self._prune(now)
            entry = self._handles.get(key)
            if entry is None or entry.session != session or entry.scope != scope:
                raise Denied()
        # Authorization must be rechecked by the canonical authority even for a valid handle.
        value = await self._authority.read_allowed(session, scope, entry.ref.canonical_content_id)
        async with self._lock:
            # Expiry/revocation during an in-flight read must not release its result.
            if self._handles.get(key) is not entry or entry.expires <= self._clock():
                raise Denied()
        try:
            encoded = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            if len(encoded.encode("utf-8")) > MAX_VALUE_BYTES:
                raise Denied()
            value = json.loads(encoded)
        except (ValueError, TypeError, UnicodeError, RecursionError, OverflowError) as exc:
            raise Denied() from exc
        return {"schema": "matumbo.contextual-content/v1", **scope.public_binding(session),
                "contentId": handle, "content": {"id": handle, "kind": entry.ref.kind, "value": value}, "readOnly": True}

    async def revoke_session(self, session_id: str) -> None:
        """Call from the existing authoritative logout/revocation path."""
        _identifier(session_id)
        async with self._lock:
            self._revocation_generation += 1
            for k, v in list(self._handles.items()):
                if v.session.session_id == session_id:
                    self._handles.pop(k, None)

SCOPE_FIELDS = frozenset(("worldId", "worldVersion", "objectId", "objectRevision", "sourceRevision", "regionId"))

def parse_request(body: Any, *, resolve: bool) -> tuple[Scope, str | None]:
    fields = SCOPE_FIELDS | ({"contentId"} if resolve else set())
    if not isinstance(body, dict) or set(body) != fields:
        raise InvalidRequest("invalid request shape")
    scope = Scope(body["worldId"], body["worldVersion"], body["objectId"], body["objectRevision"], body["sourceRevision"], body["regionId"])
    return scope, body.get("contentId")


def install_contextual_content_routes(app: web.Application, gateway: ContentGateway, *,
        authenticate: Callable[[web.Request], Awaitable[Session]], allowed_origins: frozenset[str]) -> None:
    """Attach only behind existing production authentication and HTTPS.

    `authenticate` must use trusted credentials, not JSON fields or browser-supplied
    principal/session IDs. Exact Origin allowlist protects cookie-authenticated
    browser requests; no CORS bypass or public access. Configure request size,
    global/principal rate limits and audit policy in the host app/proxy as well.
    """
    if not callable(authenticate) or not allowed_origins or any(not isinstance(o, str) or not o.startswith("https://") or "*" in o or o.endswith("/") for o in allowed_origins):
        raise ValueError("authenticated exact HTTPS origins required")
    async def handle(request: web.Request, *, resolve: bool) -> web.Response:
        try:
            if request.headers.get("Origin") not in allowed_origins:
                raise Denied()
            session = await authenticate(request)
            if not isinstance(session, Session):
                raise Denied()
            if request.content_type != "application/json":
                raise InvalidRequest("JSON required")
            # Cap streamed bodies as well as Content-Length; do not rely on it alone.
            chunks = bytearray()
            async for chunk in request.content.iter_chunked(4096):
                chunks.extend(chunk)
                if len(chunks) > 8192:
                    raise InvalidRequest("request too large")
            try:
                body = json.loads(chunks)
            except (ValueError, UnicodeError, RecursionError) as exc:
                raise InvalidRequest("invalid JSON") from exc
            scope, handle_id = parse_request(body, resolve=resolve)
            result = await gateway.resolve(session, scope, handle_id) if resolve else await gateway.manifest(session, scope)
            return web.json_response(result, headers=HEADERS)
        except InvalidRequest:
            return web.json_response({"error": "INVALID_CONTEXTUAL_CONTENT_REQUEST"}, status=400, headers=HEADERS)
        except (Denied, web.HTTPUnauthorized, web.HTTPForbidden):
            return web.json_response({"error": "CONTEXTUAL_CONTENT_DENIED"}, status=403, headers=HEADERS)
        except Exception:
            # Never include provider exception strings (may contain private data).
            return web.json_response({"error": "CONTEXTUAL_CONTENT_UNAVAILABLE"}, status=503, headers=HEADERS)
    async def manifest(request: web.Request) -> web.Response:
        return await handle(request, resolve=False)
    async def resolve(request: web.Request) -> web.Response:
        return await handle(request, resolve=True)
    app.router.add_post(BASE + "/manifest", manifest)
    app.router.add_post(BASE + "/resolve", resolve)
