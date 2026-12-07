"""Offline contract and actual loopback HTTP tests for the shared inference pilot."""
import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from services.vivo.server import free_ai_gateway as f

NOW = 1796600000
ORIGIN = "https://vivo.example"
TOKEN = "fixture-bearer-not-a-real-token-123"
MODELS = {
    "nvidia": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    "groq": "openai/gpt-oss-20b", "google": "gemini-3.1-flash-lite",
    "openrouter": "google/gemma-4-31b-it:free", "cloudflare": "@cf/meta/llama-3.1-8b-instruct",
}


def environment(*providers, user=5, global_daily=50, daily=10, minute=5):
    rows = []
    env = {"VIVO_FREE_AI_USER_DAILY": str(user), "VIVO_FREE_AI_GLOBAL_DAILY": str(global_daily)}
    for p in providers:
        rows.append({"provider": p, "model": MODELS[p], "dailyRequests": daily, "minuteRequests": minute,
                     "freeOnlyConfirmed": True, "sharedUseApproved": True, "reviewUntil": NOW + 86400})
        if p == "nvidia":
            rows[-1]["nvidiaProductionEntitlementConfirmed"] = True
        env["VIVO_FREE_AI_" + p.upper() + "_KEY"] = "synthetic-account-fixture-" + p
    env["VIVO_FREE_AI_CLOUDFLARE_ACCOUNT_ID"] = "a" * 32
    env["VIVO_FREE_AI_ACCOUNTS"] = json.dumps(rows)
    return env


def request(n=1, p="groq", prompt="Explain a public science fact."):
    return {"provider": p, "requestId": f"fixture_request_{n:08d}", "prompt": prompt, "externalSend": True}


def answer(text="Fixture result."):
    return {"choices": [{"message": {"content": text}}]}


class GatewayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "usage.sqlite"
        self.now = NOW
        self.transport = AsyncMock(return_value=answer())
        self.gateways = []

    def gateway(self, env=None):
        gateway = f.FreeAIGateway(self.path, env=env if env is not None else {},
                                  clock=lambda: self.now, transport=self.transport)
        self.gateways.append(gateway)
        return gateway

    async def asyncTearDown(self):
        for g in self.gateways:
            g.close()
        self.tmp.cleanup()

    async def rejected(self, g, body, code, actor="alice"):
        with self.assertRaises(f.FreeAIError) as caught:
            await g.respond(actor, body)
        self.assertEqual(caught.exception.code, code)

    async def test_disabled_default(self):
        g = self.gateway()
        self.assertFalse(g.status("alice")["enabled"])
        await self.rejected(g, request(), "PROVIDER_DISABLED")
        self.transport.assert_not_called()

    async def test_all_five_explicit_routes_and_no_private_context(self):
        env = environment(*MODELS, user=10)
        g = self.gateway(env)
        self.assertEqual(set(g.lanes), set(MODELS))
        for n, p in enumerate(MODELS):
            self.now += 61
            reply = await g.respond("alice", request(n, p))
            self.assertEqual(reply["provider"], p)
            lane, payload = self.transport.call_args.args
            self.assertEqual(lane.model, MODELS[p])
            self.assertEqual(payload["messages"], [{"role": "user", "content": request(n,p)["prompt"]}])
            self.assertEqual(payload["max_tokens"], 256)
            self.assertFalse(payload["stream"])
            self.assertNotIn(lane.key, json.dumps(reply))
            self.assertNotIn(lane.key, repr(lane))
            if p == "openrouter":
                self.assertEqual(payload["provider"]["max_price"], {"prompt": 0, "completion": 0})
                self.assertFalse(payload["provider"]["allow_fallbacks"])
            if p == "cloudflare":
                self.assertEqual(lane.url, "https://api.cloudflare.com/client/v4/accounts/" + "a" * 32 + "/ai/v1/chat/completions")
        self.assertEqual(self.transport.await_count, 5)
        self.assertFalse(g.status("alice")["providerBillingVerified"])

    async def test_no_duplicate_provider_or_unapproved_model_or_account(self):
        for change in (lambda rows: rows.append(rows[0]),
                       lambda rows: rows[0].update(model="google/gemma-4-31b-it"),
                       lambda rows: rows[0].update(sharedUseApproved=False),
                       lambda rows: rows[0].update(freeOnlyConfirmed=False),
                       lambda rows: rows[0].update(reviewUntil=NOW),
                       lambda rows: rows[0].update(url="https://evil.example"),
                       lambda rows: rows[0].update(apiKey="not-allowed-in-json")):
            env = environment("openrouter")
            rows = json.loads(env["VIVO_FREE_AI_ACCOUNTS"])
            change(rows)
            env["VIVO_FREE_AI_ACCOUNTS"] = json.dumps(rows)
            g = self.gateway(env)
            self.assertTrue(g.config_error)
            self.assertFalse(g.status("alice")["enabled"])
        env = environment("nvidia")
        rows = json.loads(env["VIVO_FREE_AI_ACCOUNTS"])
        rows[0]["model"] = "nvidia/nvclip"
        env["VIVO_FREE_AI_ACCOUNTS"] = json.dumps(rows)
        self.assertFalse(self.gateway(env).lanes)
        self.transport.assert_not_called()

    async def test_nvidia_trial_cannot_be_installed_as_shared_access(self):
        env = environment("nvidia")
        rows = json.loads(env["VIVO_FREE_AI_ACCOUNTS"])
        rows[0]["nvidiaProductionEntitlementConfirmed"] = False
        env["VIVO_FREE_AI_ACCOUNTS"] = json.dumps(rows)
        g = self.gateway(env)
        await self.rejected(g, request(p="nvidia"), "PROVIDER_DISABLED")
        self.transport.assert_not_called()

    async def test_user_daily_shared_across_providers_and_restart(self):
        env = environment("groq", "nvidia", user=2)
        a = self.gateway(env)
        await a.respond("alice", request(1))
        await a.respond("alice", request(2, "nvidia"))
        b = self.gateway(env)
        self.now += 61
        await self.rejected(b, request(3), "USER_DAILY_LIMIT")
        await b.respond("bob", request(3))
        self.assertEqual(self.transport.await_count, 3)
        self.assertEqual(b.status("alice")["userRemainingToday"], 0)

    async def test_global_daily_and_provider_daily(self):
        env = environment("groq", "nvidia", global_daily=2, daily=1)
        g = self.gateway(env)
        await g.respond("alice", request(1))
        await self.rejected(g, request(2), "PROVIDER_DAILY_LIMIT", "bob")
        await g.respond("bob", request(2, "nvidia"))
        await self.rejected(g, request(3), "GATEWAY_DAILY_LIMIT", "charlie")
        self.assertEqual(self.transport.await_count, 2)

    async def test_duplicate_attempt_cannot_move_to_another_provider(self):
        g = self.gateway(environment("groq", "nvidia"))
        await g.respond("alice", request(1))
        await self.rejected(g, request(1, "nvidia"), "REQUEST_ALREADY_ATTEMPTED")
        self.assertEqual(self.transport.await_count, 1)

    async def test_minute_limits(self):
        g = self.gateway(environment("groq", "nvidia", minute=2))
        await g.respond("alice", request(1))
        await g.respond("bob", request(2))
        await self.rejected(g, request(3), "PROVIDER_MINUTE_LIMIT", "charlie")
        await g.respond("alice", request(4, "nvidia"))
        await self.rejected(g, request(5, "nvidia"), "USER_MINUTE_LIMIT")
        self.now += 61
        await g.respond("alice", request(6, "nvidia"))
        self.assertEqual(self.transport.await_count, 4)

    async def test_review_expiry_blocks_send(self):
        g = self.gateway(environment("groq"))
        self.now += 86400
        await self.rejected(g, request(), "PROVIDER_DISABLED")
        self.transport.assert_not_called()

    async def test_explicit_consent_and_client_cannot_supply_key_url_model_or_context(self):
        g = self.gateway(environment("groq"))
        for field, value in (("apiKey", "bad"), ("url", "https://evil.example"), ("model", "paid"), ("world", {"private": True}), ("identity", "bob")):
            await self.rejected(g, {**request(), field: value}, "REQUEST_INVALID")
        await self.rejected(g, {**request(), "externalSend": False}, "EXTERNAL_SEND_REQUIRED")
        await self.rejected(g, request(prompt="password: example-secret"), "SECRET_LIKE_INPUT")
        await self.rejected(g, request(prompt=g.lanes["groq"].key), "SECRET_LIKE_INPUT")
        self.transport.assert_not_called()
        self.assertEqual(g.ledger.count(0), 0)

    async def test_upstream_429_persists_no_fallback(self):
        env = environment("groq", "nvidia")
        g = self.gateway(env)
        self.transport.side_effect = f.FreeAIError("UPSTREAM_LIMIT", 429, 120)
        await self.rejected(g, request(), "UPSTREAM_LIMIT")
        b = self.gateway(env)
        await self.rejected(b, request(2), "PROVIDER_PAUSED", "bob")
        self.assertEqual(self.transport.await_count, 1)
        self.assertEqual(b.ledger.count(0), 1)
        self.now += 121
        self.transport.side_effect = None
        await b.respond("bob", request(2))
        self.assertEqual(self.transport.await_count, 2)

    async def test_billing_failure_pauses_persistently(self):
        env = environment("groq")
        g = self.gateway(env)
        self.transport.side_effect = f.FreeAIError("UPSTREAM_ACCOUNT_REVIEW", 503)
        await self.rejected(g, request(), "UPSTREAM_ACCOUNT_REVIEW")
        self.now += 3600
        b = self.gateway(env)
        await self.rejected(b, request(2), "PROVIDER_PAUSED")
        self.assertEqual(self.transport.await_count, 1)

    async def test_secret_echo_and_bad_answer_not_returned(self):
        g = self.gateway(environment("groq"))
        self.transport.return_value = answer(g.lanes["groq"].key)
        await self.rejected(g, request(), "UPSTREAM_INVALID")
        self.transport.return_value = {"choices": [{"message": {"content": "text", "tool_calls": [{}]}}]}
        await self.rejected(g, request(2), "UPSTREAM_INVALID")
        self.assertFalse(g.status("alice")["providers"][1]["observedResponse"])
        self.assertEqual(g.ledger.count(0), 2)

    async def test_concurrent_lane_and_cancellation_consume_once(self):
        started, release = asyncio.Event(), asyncio.Event()
        async def stall(*args):
            started.set()
            await release.wait()
            return answer()
        self.transport.side_effect = stall
        g = self.gateway(environment("groq"))
        task = asyncio.create_task(g.respond("alice", request()))
        await started.wait()
        await self.rejected(g, request(2), "GATEWAY_BUSY", "bob")
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertEqual(g.ledger.count(0), 1)
        self.assertFalse(g.in_flight)
        await self.rejected(g, request(), "REQUEST_ALREADY_ATTEMPTED")

    async def test_midnight_reset_not_duplicate_nonce_reset(self):
        env = environment("groq", user=1)
        g = self.gateway(env)
        await g.respond("alice", request())
        self.now = f._day(self.now) + 86400
        self.assertEqual(g.status("alice")["userRemainingToday"], 1)
        await self.rejected(g, request(), "REQUEST_ALREADY_ATTEMPTED")
        await g.respond("alice", request(2))


class RouteTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.valid = True
        self.role = "editor"
        self.transport = AsyncMock(return_value=answer())
        self.gateway = f.FreeAIGateway(Path(self.tmp.name) / "usage.sqlite", env=environment("groq"),
                                        clock=lambda: NOW, transport=self.transport)
        def auth(token):
            if token != TOKEN or not self.valid:
                raise ValueError("invalid fixture token")
            return SimpleNamespace(actor_id="fixture-alice", role=self.role)
        app = web.Application()
        f.attach_free_ai_routes(app, gateway=self.gateway, origin=ORIGIN, authenticate=auth)
        self.client = TestClient(TestServer(app))
        await self.client.start_server()
        self.headers = {"Origin": ORIGIN, "Authorization": "Bearer " + TOKEN}

    async def asyncTearDown(self):
        await self.client.close()
        self.gateway.close()
        self.tmp.cleanup()

    async def test_authenticated_status_and_post(self):
        response = await self.client.get("/api/ai/free/status", headers=self.headers)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertNotIn(self.gateway.lanes["groq"].key, await response.text())
        response = await self.client.post("/api/ai/free/respond", headers=self.headers, json=request())
        self.assertEqual(response.status, 200)
        self.assertEqual((await response.json())["text"], "Fixture result.")
        self.transport.assert_awaited_once()

    async def test_reject_origin_auth_and_invalid_body_without_call(self):
        for headers, status in (({}, 403), ({"Origin": ORIGIN}, 401), ({**self.headers, "Origin": "https://evil.example"}, 403)):
            response = await self.client.post("/api/ai/free/respond", headers=headers, json=request())
            self.assertEqual(response.status, status)
        response = await self.client.post("/api/ai/free/respond", headers=self.headers, data="not json")
        self.assertEqual(response.status, 415)
        response = await self.client.post("/api/ai/free/respond", headers={**self.headers,"Content-Type":"application/json"}, data='{"provider":"groq","provider":"nvidia"}')
        self.assertEqual(response.status, 400)
        response = await self.client.post("/api/ai/free/respond", headers=self.headers, json={"prompt":"x" * 13000})
        self.assertEqual(response.status, 413)
        self.transport.assert_not_called()

    async def test_owner_usage_overview_is_role_gated(self):
        response = await self.client.get("/api/ai/free/admin/status", headers=self.headers)
        self.assertEqual(response.status, 403)
        self.role = "owner"
        await self.client.post("/api/ai/free/respond", headers=self.headers, json=request())
        response = await self.client.get("/api/ai/free/admin/status", headers=self.headers)
        self.assertEqual(response.status, 200)
        raw = await response.text()
        data = json.loads(raw)
        self.assertEqual(data["globalAttemptsToday"], 1)
        self.assertEqual(next(x for x in data["accounts"] if x["provider"] == "groq")["attemptsToday"], 1)
        self.assertNotIn(self.gateway.lanes["groq"].key, raw)
        self.assertNotIn(TOKEN, raw)

    async def test_revoke_while_reading_body_blocks_upstream(self):
        async def body():
            data = json.dumps(request()).encode()
            yield data[:12]
            await asyncio.sleep(0.03)
            self.valid = False
            yield data[12:]
        response = await self.client.post("/api/ai/free/respond", headers={**self.headers, "Content-Type":"application/json"}, data=body())
        self.assertEqual(response.status, 401)
        self.transport.assert_not_called()

    async def test_revoke_during_inference_withholds_answer(self):
        async def revoke(*args):
            self.valid = False
            return answer("must not be returned")
        self.transport.side_effect = revoke
        response = await self.client.post("/api/ai/free/respond", headers=self.headers, json=request())
        self.assertEqual(response.status, 401)
        self.assertNotIn("must not be returned", await response.text())
        self.assertEqual(self.gateway.ledger.count(0), 1)


class TransportTests(unittest.IsolatedAsyncioTestCase):
    def lane(self):
        return f.load_lanes(environment("openrouter"), NOW)["openrouter"]

    def mock_http(self, *, status=200, content_type="application/json", headers=None, chunks=None):
        class Response:
            def __init__(self):
                self.status, self.content_type, self.headers = status, content_type, headers or {}
                self.content = self
            async def iter_chunked(self, _size):
                for chunk in chunks if chunks is not None else [json.dumps(answer()).encode()]:
                    yield chunk
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
        class Session:
            def __init__(self): self.calls = []
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            def post(self, url, **kwargs):
                self.calls.append((url, kwargs))
                return Response()
        return Session()

    async def test_transport_pins_tls_destination_and_no_redirect_or_proxy(self):
        lane, session = self.lane(), self.mock_http()
        with patch.object(f, "ClientSession", return_value=session) as client:
            result = await f.upstream(lane, f.make_payload(lane, "public test"))
        self.assertEqual(result, answer())
        self.assertFalse(client.call_args.kwargs["trust_env"])
        url, kwargs = session.calls[0]
        self.assertEqual(url, "https://openrouter.ai/api/v1/chat/completions")
        self.assertFalse(kwargs["allow_redirects"])
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer " + lane.key)
        self.assertNotIn(lane.key, json.dumps(kwargs["json"]))

    async def test_provider_errors_never_read_or_echo_raw_bodies(self):
        lane = self.lane()
        for status, code in ((302, "UPSTREAM_UNAVAILABLE"), (401, "UPSTREAM_ACCOUNT_REVIEW"),
                             (402, "UPSTREAM_ACCOUNT_REVIEW"), (403, "UPSTREAM_ACCOUNT_REVIEW"),
                             (429, "UPSTREAM_LIMIT"), (500, "UPSTREAM_UNAVAILABLE")):
            session = self.mock_http(status=status, headers={"Retry-After":"90"}, chunks=[lane.key.encode()])
            with patch.object(f, "ClientSession", return_value=session):
                with self.assertRaises(f.FreeAIError) as caught:
                    await f.upstream(lane, f.make_payload(lane, "public test"))
            self.assertEqual(caught.exception.code, code)
            self.assertNotIn(lane.key, str(caught.exception))
            if status == 429: self.assertEqual(caught.exception.retry_after, 90)
            self.assertEqual(len(session.calls), 1)

    async def test_bad_content_and_oversized_response(self):
        lane = self.lane()
        for session, code in ((self.mock_http(content_type="text/html"), "UPSTREAM_INVALID"),
                              (self.mock_http(headers={"Content-Encoding":"gzip"}), "UPSTREAM_INVALID"),
                              (self.mock_http(chunks=[b"x" * (f.MAX_RESPONSE + 1)]), "UPSTREAM_TOO_LARGE"),
                              (self.mock_http(chunks=[b'{"choices":NaN}']), "UPSTREAM_UNAVAILABLE")):
            with patch.object(f, "ClientSession", return_value=session):
                with self.assertRaises(f.FreeAIError) as caught:
                    await f.upstream(lane, f.make_payload(lane, "public test"))
            self.assertEqual(caught.exception.code, code)


if __name__ == "__main__":
    unittest.main()
