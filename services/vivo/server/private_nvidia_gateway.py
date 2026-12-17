"""Private NVIDIA development gateway. One entitlement and one quota domain."""
from __future__ import annotations

import asyncio
from collections import OrderedDict
from hmac import compare_digest
import os
import re
import time
from urllib.parse import urlsplit

from aiohttp import web

from .free_ai_gateway import (
    FreeAIError, ID_RE, Lane, MAX_BODY, MAX_PROMPT, SECRET_RE, SPECS,
    UsageLedger, _day, _digest, _json, _need, answer_text, make_payload, upstream,
)

from .native420_inspect import Native420Inspect

TRIAL = "nvidia"
ACCOUNT_REVIEW = 253402300799
APP_ID = re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
DIGEST = re.compile(r"[a-f0-9]{64}\Z")
APP_DAILY, TOTAL_DAILY, TOTAL_MINUTE = 8, 24, 4
MAX_JOBS, MAX_QUEUE_WAIT, MODEL_TIMEOUT = 5, 15, 10
CACHE_MAX, CACHE_TTL = 32, 60
CODES = {"UPSTREAM_UNAVAILABLE", "UPSTREAM_INVALID", "UPSTREAM_TOO_LARGE",
         "UPSTREAM_LIMIT", "UPSTREAM_ACCOUNT_REVIEW"}


async def _private_transport(lane, payload):
    return await upstream(lane, payload, strict_status=True)


class PrivateNvidia:
    def __init__(self, path, *, env=None, transport=_private_transport, clock=time.time):
        self.clock, self.transport = clock, transport
        self.ledger = UsageLedger(path)
        self.serial = asyncio.Lock()
        self.pending = 0
        self.cache = OrderedDict()
        self.apps, self.lanes = {}, ()
        self.config_error = False
        self.local, self.local_apps = None, frozenset()
        self.local_busy = False
        self.review_until = 0
        self.local_ledger = UsageLedger(str(path) + '.native420') if str(path) != ':memory:' else UsageLedger(':memory:')
        env = os.environ if env is None else env
        manifest = env.get("VIVO_NV_INTERNAL_POLICY", "")
        if not manifest:
            return
        try:
            _need(isinstance(manifest, str) and len(manifest) <= 8192)
            row = _json(manifest)
            _need(isinstance(row, dict) and set(row) == {"internalTestingConfirmed", "reviewUntil", "models", "apps"})
            _need(row["internalTestingConfirmed"] is True)
            until = row["reviewUntil"]
            _need(type(until) is int and int(clock()) < until <= int(clock()) + 30 * 86400)
            url, allow = SPECS[TRIAL]
            models = row["models"]
            _need(isinstance(models, list) and 1 <= len(models) <= 2 and
                  all(isinstance(m, str) and m in allow for m in models) and len(set(models)) == len(models))
            apps = row["apps"]
            _need(isinstance(apps, dict) and 1 <= len(apps) <= 16 and
                  all(APP_ID.fullmatch(a) and isinstance(d, str) and DIGEST.fullmatch(d)
                      for a, d in apps.items()) and len(set(apps.values())) == len(apps))
            key = env.get("VIVO_NV_INTERNAL_KEY", "")
            _need(key == "" or (isinstance(key, str) and 16 <= len(key) <= 2048 and
                  all(33 <= ord(c) <= 126 for c in key) and
                  key != env.get("VIVO_FREE_AI_NVIDIA_KEY") and _digest(key) not in apps.values()))
            self.apps, self.review_until = apps, until
            if key:
                self.lanes = tuple(Lane(TRIAL, m, url, key, TOTAL_DAILY, TOTAL_MINUTE, until) for m in models)
        except (ValueError, TypeError, OverflowError, RecursionError, FreeAIError):
            self.config_error = True
        if env.get('VIVO_NV_420_POLICY'):
            try:
                local_raw = env['VIVO_NV_420_POLICY']
                _need(len(local_raw) <= 4096)
                local = _json(local_raw)
                _need(isinstance(local, dict) and set(local) == {'port', 'checkpoint', 'apps'})
                identities = local['apps']
                _need(isinstance(identities, list) and 1 <= len(identities) <= 16 and
                      all(isinstance(n,str) and n in self.apps for n in identities))
                self.local = Native420Inspect(local['port'], local['checkpoint'])
                self.local_apps = frozenset(identities)
            except (ValueError, TypeError, OverflowError, RecursionError, FreeAIError):
                self.config_error = True

    def bind_app(self, token):
        _need(isinstance(token, str) and re.fullmatch(r"[A-Za-z0-9_-]{43,128}", token) is not None,
              "AUTH_REQUIRED", 401)
        digest = _digest(token)
        app = next((app for app, d in self.apps.items() if compare_digest(d, digest)), None)
        _need(app is not None, "AUTH_REQUIRED", 401)
        return app

    def status(self):
        until, now = self.ledger.pause_until(TRIAL), int(self.clock())
        enabled = bool(self.lanes and self.lanes[0].review_until > now)
        state = ("disabled" if not enabled else "account-review" if until >= ACCOUNT_REVIEW else
                 "quota-paused" if until > now else "configured")
        return {"mode": "private-internal-testing", "state": state, "configurationError": self.config_error,
                "publicTrialDoor": "locked", "attemptsToday": self.ledger.count(_day(now), provider=TRIAL),
                "dailyLimit": TOTAL_DAILY, "perAppDailyLimit": APP_DAILY, "pending": self.pending,
                "triBrain": "inspect-configured" if self.local else "disabled", "realProviderVerified": False}

    async def respond(self, app, body):
        _need(app in self.apps, "AUTH_REQUIRED", 401)
        if isinstance(body, dict) and 'task' in body:
            return await self.respond_local(app, body)
        _need(isinstance(body, dict) and set(body) == {"requestId", "prompt", "externalSend"}, "REQUEST_INVALID")
        nonce, prompt = body["requestId"], body["prompt"]
        _need(body["externalSend"] is True, "EXTERNAL_SEND_REQUIRED")
        _need(isinstance(nonce, str) and ID_RE.fullmatch(nonce) is not None, "REQUEST_ID_INVALID")
        _need(isinstance(prompt, str) and 0 < len(prompt.strip()) <= len(prompt) <= MAX_PROMPT, "PROMPT_INVALID")
        try:
            prompt_hash = _digest(prompt)
        except UnicodeError:
            raise FreeAIError("PROMPT_INVALID") from None
        _need(self.lanes and self.lanes[0].review_until > self.clock(), "PRIVATE_NVIDIA_DISABLED", 503)
        keys = tuple(lane.key for lane in self.lanes)
        _need(not SECRET_RE.search(prompt) and not any(k in prompt for k in keys), "SECRET_LIKE_INPUT")
        _need(self.pending < MAX_JOBS, "GATEWAY_BUSY", 429)
        self.pending += 1
        acquired = False
        try:
            try:
                async with asyncio.timeout(MAX_QUEUE_WAIT):
                    await self.serial.acquire()
                    acquired = True
            except TimeoutError:
                raise FreeAIError("GATEWAY_BUSY", 429) from None
            now = self.clock()
            _need(self.lanes[0].review_until > now, "PRIVATE_NVIDIA_DISABLED", 503)
            cache_id = (app, nonce)
            item = self.cache.get(cache_id)
            if item and item[0] > now:
                _need(item[1] == prompt_hash, "REQUEST_ID_CONFLICT", 409)
                return {**item[2], "cached": True}
            if item:
                self.cache.pop(cache_id)
            for index, lane in enumerate(self.lanes):
                # Every model attempt charges the same account and app budget.
                attempt = _digest(f"{index}:{nonce}")
                self.ledger.reserve(_digest(app), attempt, lane, self.clock(), APP_DAILY, TOTAL_DAILY)
                try:
                    raw = await asyncio.wait_for(self.transport(lane, make_payload(lane, prompt)), timeout=MODEL_TIMEOUT)
                    answer = answer_text(lane, raw, keys)
                except TimeoutError:
                    exc = FreeAIError("UPSTREAM_UNAVAILABLE", 502)
                except FreeAIError as err:
                    exc = err if err.code in CODES else FreeAIError("UPSTREAM_INVALID", 502)
                else:
                    result = {"requestId": nonce, "text": answer, "model": lane.model, "cached": False}
                    self.cache[cache_id] = (self.clock() + CACHE_TTL, prompt_hash, result.copy())
                    while len(self.cache) > CACHE_MAX:
                        self.cache.popitem(last=False)
                    return result
                if exc.code == "UPSTREAM_LIMIT":
                    self.ledger.pause(TRIAL, int(self.clock()) + exc.retry_after if exc.retry_after else _day(self.clock()) + 86400)
                elif exc.code == "UPSTREAM_ACCOUNT_REVIEW":
                    self.ledger.pause(TRIAL, ACCOUNT_REVIEW)
                if exc.code != "UPSTREAM_UNAVAILABLE" or index + 1 == len(self.lanes):
                    raise exc from None
        finally:
            if acquired:
                self.serial.release()
            self.pending -= 1

    async def respond_local(self, app, body):
        _need(set(body) == {'requestId', 'task'} and isinstance(body['requestId'], str) and
              ID_RE.fullmatch(body['requestId']), 'REQUEST_INVALID')
        _need(self.local and self.review_until > self.clock(), 'LOCAL_420_DISABLED', 503)
        _need(app in self.local_apps, 'LOCAL_TASK_DENIED', 403)
        _need(not self.local_busy, 'LOCAL_420_BUSY', 429)
        task = body['task']
        _need(isinstance(task, dict) and set(task) == {'tool','value'} and task['tool'] == 'inspect'
              and isinstance(task['value'],str) and re.fullmatch(r'[A-Za-z0-9._-]{1,64}',task['value']), 'LOCAL_TASK_INVALID')
        _need(not SECRET_RE.search(task['value']) and not any(k.key in task['value'] for k in self.lanes), 'SECRET_LIKE_INPUT')
        budget = Lane('native420-inspect', 'native420', '', '', 24, 4, 0)
        self.local_ledger.reserve(_digest(app), _digest(body['requestId']), budget, self.clock(), 8, 24)
        self.local_busy = True
        try:
            return {**await self.local.run(task), 'requestId': body['requestId']}
        finally:
            self.local_busy = False

    def close(self):
        self.local_ledger.close()
        self.cache.clear()
        self.ledger.close()


def attach_private_nvidia(app, *, service, origin, authenticate):
    host = urlsplit(origin).netloc.lower()

    async def handle(request):
        try:
            auth = request.headers.get("Authorization", "")
            _need(auth.startswith("Bearer ") and 20 <= len(auth[7:]) <= 256, "AUTH_REQUIRED", 401)
            if request.method == "GET":
                allowed = request.headers.get("Origin") == origin or (
                    request.headers.get("Origin") is None and request.host.lower() == host and
                    request.headers.get("Sec-Fetch-Site") == "same-origin")
                _need(allowed, "ORIGIN_NOT_ALLOWED", 403)
                try:
                    identity = authenticate(auth[7:])
                except Exception:
                    raise FreeAIError("AUTH_REQUIRED", 401) from None
                _need(getattr(identity, "role", None) == "owner", "OWNER_REQUIRED", 403)
                result = service.status()
            else:
                # App credentials are server-side. Do not allow a browser-origin request.
                _need("Origin" not in request.headers and "Sec-Fetch-Site" not in request.headers,
                      "SERVER_APP_REQUIRED", 403)
                scope = service.bind_app(auth[7:])
                _need(request.content_type == "application/json", "REQUEST_INVALID", 415)
                _need(request.content_length is None or request.content_length <= MAX_BODY, "REQUEST_TOO_LARGE", 413)
                raw = bytearray()
                async with asyncio.timeout(10):
                    async for chunk in request.content.iter_chunked(4096):
                        raw.extend(chunk)
                        _need(len(raw) <= MAX_BODY, "REQUEST_TOO_LARGE", 413)
                try:
                    body = _json(raw.decode("utf-8"))
                except (ValueError, UnicodeError, RecursionError):
                    raise FreeAIError("REQUEST_INVALID") from None
                result = await service.respond(scope, body)
            return web.json_response(result, headers={"Cache-Control": "no-store"})
        except FreeAIError as err:
            headers = {"Cache-Control": "no-store"}
            if err.retry_after:
                headers["Retry-After"] = str(err.retry_after)
            return web.json_response({"error": {"code": err.code}}, status=err.status, headers=headers)
        except TimeoutError:
            return web.json_response({"error": {"code": "REQUEST_TIMEOUT"}}, status=408,
                                     headers={"Cache-Control": "no-store"})
        except asyncio.CancelledError:
            raise
        except Exception:
            return web.json_response({"error": {"code": "GATEWAY_UNAVAILABLE"}}, status=503,
                                     headers={"Cache-Control": "no-store"})

    app.router.add_get("/api/ai/internal/nvidia/status", handle)
    app.router.add_post("/api/ai/internal/nvidia/respond", handle)

