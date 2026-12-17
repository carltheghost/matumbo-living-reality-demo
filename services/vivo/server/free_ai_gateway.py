"""Operator-installed, default-deny free text inference pilot for Vivo.

No browser credentials, private context, provider fallback or billing bypass.
A configured lane is not proof of provider entitlement or zero cost.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import time
from urllib.parse import urlsplit

from aiohttp import ClientSession, ClientTimeout, web

# These are reviewed text-chat candidates, not a promise of free entitlement.
# NVIDIA specialist IDs stay on their separate #235/#245 path.
SPECS = {
    "nvidia": ("https://integrate.api.nvidia.com/v1/chat/completions", {
        "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
        "nvidia/nemotron-3.5-lightning-30b-a3b",
    }),
    "groq": ("https://api.groq.com/openai/v1/chat/completions", {
        "openai/gpt-oss-20b", "qwen/qwen3.8-27b",
    }),
    "google": ("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
        "gemini-3.1-flash-lite", "gemini-3.6-flash",
    }),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", {
        "google/gemma-4-31b-it:free",
    }),
    "cloudflare": (None, {"@cf/meta/llama-3.1-8b-instruct", "@cf/openai/gpt-oss-20b"}),
}
MAX_BODY = 12000
MAX_PROMPT = 2000
MAX_OUTPUT = 4000
MAX_RESPONSE = 128 * 1024
MAX_TOKENS = 256
TIMEOUT = 25
USER_PER_MINUTE = 2
ID_RE = re.compile(r"[A-Za-z0-9_-]{16,80}\Z")
SECRET_RE = re.compile(r"(?i)(?:\b(?:api[_ -]?key|authorization|secret|password)\s*[:=]\s*\S+|\b(?:sk-|nvapi-|gsk_)[A-Za-z0-9_-]{12,})")


class FreeAIError(Exception):
    def __init__(self, code, status=400, retry_after=None):
        super().__init__(code)
        self.code, self.status, self.retry_after = code, status, retry_after


def _need(ok, code="FREE_AI_CONFIG_INVALID", status=400):
    if not ok:
        raise FreeAIError(code, status)


def _json(raw):
    def pairs(items):
        result = {}
        for k, v in items:
            if k in result:
                raise ValueError("duplicate key")
            result[k] = v
        return result
    def invalid(_):
        raise ValueError("invalid constant")
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=invalid)


def _int(value, low, high):
    _need(type(value) is int and low <= value <= high)
    return value


@dataclass(frozen=True)
class Lane:
    provider: str
    model: str
    url: str = field(repr=False)
    key: str = field(repr=False)
    daily: int
    minute: int
    review_until: int


def load_lanes(env, now):
    """Only trusted environment installation; never accept key/URL via JSON."""
    raw = env.get("VIVO_FREE_AI_ACCOUNTS", "[]")
    _need(isinstance(raw, str) and len(raw) <= 16000)
    rows = _json(raw)
    _need(isinstance(rows, list) and len(rows) <= len(SPECS))
    lanes = {}
    keys = set()
    expected = {"provider", "model", "dailyRequests", "minuteRequests",
                "freeOnlyConfirmed", "sharedUseApproved", "reviewUntil"}
    for row in rows:
        _need(isinstance(row, dict) and "provider" in row)
        # NVIDIA developer trial terms are internal evaluation only, not public access.
        # A separate production-authorized entitlement is required for the shared lane.
        required = expected | {"nvidiaProductionEntitlementConfirmed"} if row["provider"] == "nvidia" else expected
        _need(set(row) == required)
        provider, model = row["provider"], row["model"]
        _need(isinstance(provider, str) and provider in SPECS and provider not in lanes)
        url, models = SPECS[provider]
        _need(isinstance(model, str) and model in models)
        _need(row["freeOnlyConfirmed"] is True and row["sharedUseApproved"] is True)
        if provider == "nvidia":
            _need(row["nvidiaProductionEntitlementConfirmed"] is True)
        # Short-lived attestation requires operator re-review when terms change.
        review = _int(row["reviewUntil"], int(now) + 1, int(now) + 30 * 86400)
        daily = _int(row["dailyRequests"], 1, 50 if provider == "openrouter" else 100)
        minute = _int(row["minuteRequests"], 1, 20)
        key = env.get("VIVO_FREE_AI_" + provider.upper() + "_KEY", "")
        _need(isinstance(key, str) and 16 <= len(key) <= 2048 and
              all(33 <= ord(c) <= 126 for c in key) and key not in keys)
        # A key reserved for private evaluation must never enter the shared lane.
        if provider == "nvidia":
            _need(key != env.get("VIVO_NV_INTERNAL_KEY"), "NVIDIA_ENTITLEMENT_COLLISION")
        if provider == "cloudflare":
            account = env.get("VIVO_FREE_AI_CLOUDFLARE_ACCOUNT_ID", "")
            _need(isinstance(account, str) and re.fullmatch(r"[a-fA-F0-9]{32}", account) is not None)
            url = f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions"
        keys.add(key)
        lanes[provider] = Lane(provider, model, url, key, daily, minute, review)
    return lanes


def _digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _day(now):
    return int(now) // 86400 * 86400


class UsageLedger:
    """Atomic persisted attempt accounting; no prompts, answers or bearer keys."""
    def __init__(self, path):
        self.db = sqlite3.connect(str(path), isolation_level=None, timeout=2)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS attempts(actor TEXT NOT NULL, nonce TEXT NOT NULL,
                provider TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(actor,nonce));
            CREATE INDEX IF NOT EXISTS attempts_time ON attempts(at);
            CREATE INDEX IF NOT EXISTS attempts_actor_time ON attempts(actor,at);
            CREATE INDEX IF NOT EXISTS attempts_provider_time ON attempts(provider,at);
            CREATE TABLE IF NOT EXISTS pauses(provider TEXT PRIMARY KEY, until_at INTEGER NOT NULL);
        """)

    def count(self, since, actor=None, provider=None):
        sql, args = "SELECT COUNT(*) FROM attempts WHERE at>=?", [since]
        if actor is not None:
            sql += " AND actor=?"; args.append(actor)
        if provider is not None:
            sql += " AND provider=?"; args.append(provider)
        return self.db.execute(sql, args).fetchone()[0]

    def pause_until(self, provider):
        row = self.db.execute("SELECT until_at FROM pauses WHERE provider=?", (provider,)).fetchone()
        return row[0] if row else 0

    def pause(self, provider, until):
        self.db.execute("INSERT INTO pauses VALUES(?,?) ON CONFLICT(provider) DO UPDATE SET "
                        "until_at=MAX(pauses.until_at,excluded.until_at)", (provider, until))

    def reserve(self, actor, nonce, lane, now, user_daily, global_daily):
        now, day = int(now), _day(now)
        self.db.execute("BEGIN IMMEDIATE")
        try:
            self.db.execute("DELETE FROM attempts WHERE at<?", (day - 30 * 86400,))
            _need(self.db.execute("SELECT 1 FROM attempts WHERE actor=? AND nonce=?", (actor, nonce)).fetchone() is None,
                  "REQUEST_ALREADY_ATTEMPTED", 409)
            until = self.pause_until(lane.provider)
            if until > now:
                raise FreeAIError("PROVIDER_PAUSED", 429, min(until - now, 86400))
            for count, cap, code in (
                (self.count(day, actor=actor), user_daily, "USER_DAILY_LIMIT"),
                (self.count(day), global_daily, "GATEWAY_DAILY_LIMIT"),
                (self.count(day, provider=lane.provider), lane.daily, "PROVIDER_DAILY_LIMIT"),
            ):
                if count >= cap:
                    raise FreeAIError(code, 429, day + 86400 - now)
            if self.count(now - 59, actor=actor) >= USER_PER_MINUTE:
                raise FreeAIError("USER_MINUTE_LIMIT", 429, 60)
            if self.count(now - 59, provider=lane.provider) >= lane.minute:
                raise FreeAIError("PROVIDER_MINUTE_LIMIT", 429, 60)
            self.db.execute("INSERT INTO attempts VALUES(?,?,?,?)", (actor, nonce, lane.provider, now))
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    def close(self):
        self.db.close()


def make_payload(lane, prompt):
    payload = {"model": lane.model, "messages": [{"role": "user", "content": prompt}],
               "stream": False, "max_tokens": MAX_TOKENS}
    if lane.provider == "openrouter":
        payload["provider"] = {"allow_fallbacks": False, "data_collection": "deny",
                               "max_price": {"prompt": 0, "completion": 0}}
    return payload


async def upstream(lane, payload, *, strict_status=False):
    """Fixed TLS destinations; do not forward headers, redirects or raw errors."""
    headers = {"Authorization": f"Bearer {lane.key}", "Accept": "application/json",
               "Accept-Encoding": "identity"}
    try:
        async with ClientSession(timeout=ClientTimeout(total=TIMEOUT), trust_env=False,
                                 auto_decompress=False) as client:
            async with client.post(lane.url, json=payload, headers=headers, allow_redirects=False) as response:
                if response.status == 429:
                    raw = response.headers.get("Retry-After", "")
                    retry = min(max(int(raw), 1), 86400) if raw.isascii() and raw.isdigit() and len(raw) <= 6 else None
                    raise FreeAIError("UPSTREAM_LIMIT", 429, retry)
                if response.status in (401, 402, 403):
                    raise FreeAIError("UPSTREAM_ACCOUNT_REVIEW", 503)
                if response.status != 200:
                    if strict_status and not (response.status in (408, 404) or 500 <= response.status <= 599):
                        raise FreeAIError("UPSTREAM_INVALID", 502)
                    raise FreeAIError("UPSTREAM_UNAVAILABLE", 502)
                if response.content_type != "application/json" or response.headers.get("Content-Encoding", "identity") != "identity":
                    raise FreeAIError("UPSTREAM_INVALID", 502)
                data = bytearray()
                async for chunk in response.content.iter_chunked(8192):
                    data.extend(chunk)
                    if len(data) > MAX_RESPONSE:
                        raise FreeAIError("UPSTREAM_TOO_LARGE", 502)
                return _json(data.decode("utf-8"))
    except (FreeAIError, asyncio.CancelledError):
        raise
    except Exception:
        raise FreeAIError("UPSTREAM_UNAVAILABLE", 502) from None


def answer_text(lane, raw, keys):
    try:
        choices = raw["choices"]
        if not isinstance(choices, list) or len(choices) != 1:
            raise ValueError()
        message = choices[0]["message"]
        text = message["content"]
        if message.get("tool_calls") or not isinstance(text, str) or not text.strip():
            raise ValueError()
        if any(k in text for k in keys) or SECRET_RE.search(text):
            raise ValueError()
        return text[:MAX_OUTPUT]
    except (KeyError, TypeError, ValueError, AttributeError):
        raise FreeAIError("UPSTREAM_INVALID", 502) from None


class FreeAIGateway:
    def __init__(self, path, *, env=None, clock=time.time, transport=upstream):
        self.clock, self.transport = clock, transport
        self.ledger = UsageLedger(path)
        self.in_flight = set()
        self.verified = set()
        self.config_error = False
        env = os.environ if env is None else env
        try:
            self.user_daily = _int(int(env.get("VIVO_FREE_AI_USER_DAILY", "5")), 1, 20)
            self.global_daily = _int(int(env.get("VIVO_FREE_AI_GLOBAL_DAILY", "50")), 1, 200)
            self.lanes = load_lanes(env, clock())
        except (FreeAIError, ValueError, TypeError, OverflowError, RecursionError):
            self.lanes, self.config_error = {}, True
            self.user_daily, self.global_daily = 5, 50

    def status(self, actor):
        now, day = int(self.clock()), _day(self.clock())
        who = _digest(actor)
        user_left = max(0, self.user_daily - self.ledger.count(day, actor=who))
        shared_left = max(0, self.global_daily - self.ledger.count(day))
        providers = []
        for name in SPECS:
            lane = self.lanes.get(name)
            available = bool(lane and lane.review_until > now and self.ledger.pause_until(name) <= now)
            remaining = max(0, min(user_left, shared_left, lane.daily - self.ledger.count(day, provider=name))) if available else 0
            providers.append({"provider": name, "model": lane.model if lane else None,
                              "state": "configured" if available else "disabled", "remainingToday": remaining,
                              "observedResponse": name in self.verified and available})
        return {"enabled": any(p["state"] == "configured" for p in providers),
                "configurationError": self.config_error, "userRemainingToday": user_left,
                "resetAt": day + 86400, "providers": providers, "advisory": True,
                "externalTextOnly": True, "providerBillingVerified": False}

    def owner_status(self):
        now = int(self.clock())
        day = _day(now)
        rows = []
        for name in SPECS:
            lane = self.lanes.get(name)
            pause = self.ledger.pause_until(name)
            state = ("not-installed" if lane is None else "review-expired" if lane.review_until <= now
                     else "account-review-required" if pause >= 253402300799 else "paused" if pause > now else "configured")
            rows.append({"provider": name, "model": lane.model if lane else None, "state": state,
                         "dailyLimit": lane.daily if lane else 0, "attemptsToday": self.ledger.count(day, provider=name),
                         "minuteLimit": lane.minute if lane else 0, "reviewUntil": lane.review_until if lane else None,
                         "observedResponse": name in self.verified})
        return {"configurationError": self.config_error, "providerBillingVerified": False,
                "globalDailyLimit": self.global_daily, "globalAttemptsToday": self.ledger.count(day),
                "perUserDailyLimit": self.user_daily, "resetAt": day + 86400, "accounts": rows}

    async def respond(self, actor, value):
        _need(isinstance(value, dict) and set(value) == {"provider", "requestId", "prompt", "externalSend"}, "REQUEST_INVALID")
        provider, nonce, prompt = value["provider"], value["requestId"], value["prompt"]
        _need(value["externalSend"] is True, "EXTERNAL_SEND_REQUIRED")
        _need(isinstance(nonce, str) and ID_RE.fullmatch(nonce) is not None, "REQUEST_ID_INVALID")
        _need(isinstance(provider, str) and provider in SPECS, "PROVIDER_INVALID")
        _need(isinstance(prompt, str) and 0 < len(prompt.strip()) <= MAX_PROMPT and len(prompt) <= MAX_PROMPT, "PROMPT_INVALID")
        try:
            _need(len(prompt.encode("utf-8")) <= 8000, "PROMPT_INVALID")
        except UnicodeError:
            raise FreeAIError("PROMPT_INVALID") from None
        lane = self.lanes.get(provider)
        _need(lane is not None and lane.review_until > self.clock(), "PROVIDER_DISABLED", 503)
        keys = tuple(item.key for item in self.lanes.values())
        _need(not SECRET_RE.search(prompt) and not any(key in prompt for key in keys), "SECRET_LIKE_INPUT")
        _need(provider not in self.in_flight and len(self.in_flight) < 2, "GATEWAY_BUSY", 429)
        # Reserve once, before any network call; errors/cancellation consume the attempt.
        self.ledger.reserve(_digest(actor), _digest(nonce), lane, self.clock(), self.user_daily, self.global_daily)
        self.in_flight.add(provider)
        try:
            raw = await asyncio.wait_for(self.transport(lane, make_payload(lane, prompt)), timeout=TIMEOUT)
            result = answer_text(lane, raw, keys)
            self.verified.add(provider)
            return {"provider": provider, "model": lane.model, "text": result,
                    "requestId": nonce, "advisory": True, "usage": self.status(actor)}
        except FreeAIError as exc:
            now = int(self.clock())
            if exc.code == "UPSTREAM_LIMIT":
                self.ledger.pause(provider, now + exc.retry_after if exc.retry_after else _day(now) + 86400)
            elif exc.code == "UPSTREAM_ACCOUNT_REVIEW":
                # Manual operator review required; never retry with a different key.
                self.ledger.pause(provider, 253402300799)
            raise
        except asyncio.CancelledError:
            raise
        except Exception:
            raise FreeAIError("UPSTREAM_UNAVAILABLE", 502) from None
        finally:
            self.in_flight.discard(provider)

    def close(self):
        self.ledger.close()


def attach_free_ai_routes(app, *, gateway, origin, authenticate):
    """Use existing Vivo bearer authorization. No independent sign-up or identity."""
    host = urlsplit(origin).netloc.lower()

    def principal(request):
        allowed = request.headers.get("Origin") == origin or (
            request.method == "GET" and request.headers.get("Origin") is None and
            request.headers.get("Sec-Fetch-Site") == "same-origin" and request.host.lower() == host)
        _need(allowed, "ORIGIN_NOT_ALLOWED", 403)
        header = request.headers.get("Authorization", "")
        _need(header.startswith("Bearer ") and 20 <= len(header[7:]) <= 256, "AUTH_REQUIRED", 401)
        try:
            admitted = authenticate(header[7:])
            actor = admitted.actor_id
            _need(isinstance(actor, str) and 1 <= len(actor) <= 128, "AUTH_REQUIRED", 401)
            return actor, getattr(admitted, "role", None)
        except Exception:
            raise FreeAIError("AUTH_REQUIRED", 401) from None

    def reply(value, status=200, retry_after=None):
        headers = {"Cache-Control": "no-store"}
        if retry_after:
            headers["Retry-After"] = str(retry_after)
        return web.json_response(value, status=status, headers=headers)

    async def handle(request):
        try:
            actor, role = principal(request)
            if request.path == "/api/ai/free/admin/status":
                _need(role == "owner", "OWNER_REQUIRED", 403)
                return reply(gateway.owner_status())
            if request.method == "GET":
                return reply(gateway.status(actor))
            _need(request.content_type == "application/json", "REQUEST_INVALID", 415)
            _need(request.content_length is None or request.content_length <= MAX_BODY, "REQUEST_TOO_LARGE", 413)
            raw = bytearray()
            try:
                async with asyncio.timeout(10):
                    async for chunk in request.content.iter_chunked(4096):
                        raw.extend(chunk)
                        _need(len(raw) <= MAX_BODY, "REQUEST_TOO_LARGE", 413)
            except TimeoutError:
                raise FreeAIError("REQUEST_TIMEOUT", 408) from None
            try:
                value = _json(raw.decode("utf-8"))
            except (ValueError, UnicodeError):
                raise FreeAIError("REQUEST_INVALID") from None
            # Revalidate after the body read and after the external send.
            _need(principal(request)[0] == actor, "AUTH_REQUIRED", 401)
            result = await gateway.respond(actor, value)
            _need(principal(request)[0] == actor, "AUTH_REQUIRED", 401)
            return reply(result)
        except FreeAIError as exc:
            return reply({"error": {"code": exc.code}}, exc.status, exc.retry_after)
        except asyncio.CancelledError:
            raise
        except Exception:
            return reply({"error": {"code": "GATEWAY_UNAVAILABLE"}}, 503)

    app.router.add_get("/api/ai/free/status", handle)
    app.router.add_get("/api/ai/free/admin/status", handle)
    app.router.add_post("/api/ai/free/respond", handle)
