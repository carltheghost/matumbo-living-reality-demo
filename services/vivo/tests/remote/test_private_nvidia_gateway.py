import asyncio
import hashlib
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from services.vivo.server.free_ai_gateway import FreeAIError, SPECS, load_lanes
from services.vivo.server.private_nvidia_gateway import PrivateNvidia, attach_private_nvidia

MODELS = sorted(SPECS["nvidia"][1])
A, B = "fixture_a_" + "a"*43, "fixture_b_" + "b"*43
KEY = "fixture-provider-secret-not-real"
ORIGIN = "https://vivo.example.test"
def H(s):
    return hashlib.sha256(s.encode()).hexdigest()
def payload(i=1, prompt="A short test"):
    return {"requestId": f"test_nonce_{i:010}", "prompt": prompt, "externalSend": True}

class Tests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.calls = []
        self.now = 1800000000
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.env = {"VIVO_NV_INTERNAL_KEY": KEY, "VIVO_NV_INTERNAL_POLICY": json.dumps({
            "internalTestingConfirmed": True, "reviewUntil": self.now+3600,
            "models": MODELS, "apps": {"writer":H(A),"review":H(B)}})}
        self.errors = []
        async def mock(lane, data):
            self.calls.append((lane.model, lane.key))
            if self.errors:
                raise self.errors.pop(0)
            return {"choices":[{"message":{"content":"Mock response"}}]}
        self.mock = mock
        self.path = Path(self.tmp.name)/"audit.sqlite"
        self.g = PrivateNvidia(self.path, env=self.env, clock=lambda:self.now, transport=mock)
        self.addCleanup(self.g.close)

    async def test_disabled_and_public_entitlement(self):
        g = PrivateNvidia(":memory:",env={})
        self.addCleanup(g.close)
        self.assertEqual(g.status()["state"],"disabled")
        self.assertEqual(g.status()["publicTrialDoor"],"locked")
        trial = dict(provider="nvidia",model=MODELS[0],dailyRequests=5,minuteRequests=1,
                     freeOnlyConfirmed=True,sharedUseApproved=True,nvidiaProductionEntitlementConfirmed=False,reviewUntil=self.now+60)
        with self.assertRaises(FreeAIError):
            load_lanes({"VIVO_FREE_AI_ACCOUNTS":json.dumps([trial]),"VIVO_FREE_AI_NVIDIA_KEY":KEY},self.now)

    async def test_private_trial_key_cannot_enable_shared_lane(self):
        production = dict(
            provider="nvidia", model=MODELS[0], dailyRequests=5, minuteRequests=1,
            freeOnlyConfirmed=True, sharedUseApproved=True,
            nvidiaProductionEntitlementConfirmed=True, reviewUntil=self.now + 60,
        )
        env = {**self.env, "VIVO_FREE_AI_ACCOUNTS": json.dumps([production]),
               "VIVO_FREE_AI_NVIDIA_KEY": KEY}
        with self.assertRaisesRegex(FreeAIError, "NVIDIA_ENTITLEMENT_COLLISION"):
            load_lanes(env, self.now)
        private = PrivateNvidia(":memory:", env=env, clock=lambda: self.now, transport=self.mock)
        self.addCleanup(private.close)
        self.assertEqual(private.status()["state"], "disabled")
        self.assertFalse(self.calls)
        env["VIVO_FREE_AI_NVIDIA_KEY"] = "different-fixture-production-key"
        self.assertIn("nvidia", load_lanes(env, self.now))

    async def test_same_key_failover_and_reserve(self):
        self.errors.append(FreeAIError("UPSTREAM_UNAVAILABLE",502))
        r=await self.g.respond("writer",payload())
        self.assertEqual(r["model"],MODELS[1])
        self.assertEqual(self.calls,[(m,KEY) for m in MODELS])
        self.assertEqual(self.g.status()["attemptsToday"],2)

    async def test_429_stops_both_models_and_apps_after_restart(self):
        self.errors.append(FreeAIError("UPSTREAM_LIMIT",429,90))
        with self.assertRaisesRegex(FreeAIError,"UPSTREAM_LIMIT"):
            await self.g.respond("writer",payload())
        other=PrivateNvidia(self.path,env=self.env,clock=lambda:self.now,transport=self.mock)
        self.addCleanup(other.close)
        self.assertEqual(other.status()["state"],"quota-paused")
        with self.assertRaisesRegex(FreeAIError,"PROVIDER_PAUSED"):
            await other.respond("review",payload(2))
        self.assertEqual(len(self.calls),1)

    async def test_account_failure_and_invalid_response_dont_retry(self):
        self.errors.append(FreeAIError("UPSTREAM_INVALID",502))
        with self.assertRaisesRegex(FreeAIError,"UPSTREAM_INVALID"):
            await self.g.respond("review",payload())
        self.errors.append(FreeAIError("UPSTREAM_ACCOUNT_REVIEW",503))
        with self.assertRaisesRegex(FreeAIError,"UPSTREAM_ACCOUNT_REVIEW"):
            await self.g.respond("writer",payload())
        self.assertEqual(self.g.status()["state"],"account-review")
        self.assertEqual(len(self.calls),2)

    async def test_scope_cache_and_replay(self):
        self.assertFalse((await self.g.respond("writer",payload()))["cached"])
        self.assertTrue((await self.g.respond("writer",payload()))["cached"])
        with self.assertRaisesRegex(FreeAIError,"REQUEST_ID_CONFLICT"):
            await self.g.respond("writer",payload(prompt="different"))
        self.assertFalse((await self.g.respond("review",payload()))["cached"])
        self.now += 62
        with self.assertRaisesRegex(FreeAIError,"REQUEST_ALREADY_ATTEMPTED"):
            await self.g.respond("writer",payload())
        self.assertEqual(len(self.calls),2)

    async def test_app_daily_and_minute_limits(self):
        for i in range(8):
            await self.g.respond("writer",payload(i))
            if i==0:
                await self.g.respond("writer",payload(90))
                with self.assertRaisesRegex(FreeAIError,"USER_MINUTE_LIMIT"):
                    await self.g.respond("writer",payload(91))
                self.now += 61
            if i==6:
                self.now += 62
                break
            self.now += 61
        with self.assertRaisesRegex(FreeAIError,"USER_DAILY_LIMIT"):
            await self.g.respond("writer",payload(99))
        self.assertFalse((await self.g.respond("review",payload(99)))["cached"])

    async def test_queue_is_bounded_and_releases_on_cancel(self):
        await self.g.serial.acquire()
        waiting=[asyncio.create_task(self.g.respond("writer",payload(i))) for i in range(5)]
        try:
            await asyncio.sleep(0)
            self.assertEqual(self.g.pending,5)
            with self.assertRaisesRegex(FreeAIError,"GATEWAY_BUSY"):
                await self.g.respond("writer",payload(55))
        finally:
            for t in waiting: t.cancel()
            await asyncio.gather(*waiting,return_exceptions=True)
            self.g.serial.release()
        self.assertEqual(self.g.pending,0)
        self.assertEqual(self.calls,[])

    async def test_native_typed_loopback_and_scoped_deny(self):
        pin = "a"*64
        calls=[]
        stale=[False]
        native=web.Application()
        async def status(req):
            return web.json_response({"weightSha256":"b"*64 if stale[0] else pin,"parameterCount":420000000})
        async def run(req):
            p=await req.json()
            self.assertEqual(p, {"plan":{"version":"matumbo.hybrid.plan.v1","steps":[
                {"id":"check","tool":"inspect","args":{"value":{"fixture":"alpha"}}}]}})
            calls.append(p)
            return web.json_response({"status":"completed","runtime":"local-native","neuralCalls":1,
                "committedWrites":[],"weightSha256":pin,"parameterCount":420000000,
                "answer":{"sha256":H('{"fixture":"alpha"}')},"steps":[{"verification":{"valid":True}}]})
        native.router.add_get("/api/hybrid420/status",status)
        native.router.add_post("/api/hybrid420/run",run)
        async with TestServer(native) as host:
            config=dict(self.env,VIVO_NV_420_POLICY=json.dumps(
                {"port":host.port,"checkpoint":pin,"apps":["writer"]}))
            config.pop("VIVO_NV_INTERNAL_KEY")
            g=PrivateNvidia(Path(self.tmp.name)/"typed.sqlite",env=config,clock=lambda:self.now,transport=self.mock)
            self.addCleanup(g.close)
            self.assertEqual(g.status()["triBrain"],"inspect-configured")
            self.assertEqual(g.status()["state"],"disabled")
            typed={"requestId":"fixture_inspect_00001","task":{"tool":"inspect","value":"alpha"}}
            with self.assertRaisesRegex(FreeAIError,"LOCAL_TASK_DENIED"):
                await g.respond("review",typed)
            r=await g.respond("writer",typed)
            self.assertEqual(r["answerSha256"],H('{"fixture":"alpha"}'))
            self.assertEqual(g.status()["attemptsToday"],0)
            self.assertEqual(self.calls,[])
            self.assertEqual(len(calls),1)
            stale[0]=True
            with self.assertRaisesRegex(FreeAIError,"LOCAL_420_UNAVAILABLE"):
                await g.respond("writer",{**typed,"requestId":"fixture_inspect_00002"})
            self.assertEqual(len(calls),1)

    async def test_http_identity_secret_and_origin(self):
        a=web.Application()
        owner,member="owner-token-fixture-012345","member-token-fixture-012345"
        def auth(token):
            return SimpleNamespace(role={owner:"owner",member:"member"}[token])
        attach_private_nvidia(a,service=self.g,origin=ORIGIN,authenticate=auth)
        async with TestClient(TestServer(a)) as c:
            url="/api/ai/internal/nvidia/status"
            resp=await c.get(url,headers={"Authorization":f"Bearer {member}","Origin":ORIGIN})
            self.assertEqual(resp.status,403)
            resp=await c.get(url,headers={"Authorization":f"Bearer {owner}","Origin":ORIGIN})
            self.assertEqual(resp.status,200)
            self.assertEqual(resp.headers["Cache-Control"],"no-store")
            self.assertNotIn(KEY,await resp.text())
            url="/api/ai/internal/nvidia/respond"
            resp=await c.post(url,json=payload(),headers={"Authorization":f"Bearer {A}","Origin":ORIGIN})
            self.assertEqual(resp.status,403)
            resp=await c.post(url,json={**payload(),"appId":"review"},headers={"Authorization":f"Bearer {A}"})
            self.assertEqual(resp.status,400)
            resp=await c.post(url,json=payload(prompt=KEY),headers={"Authorization":f"Bearer {A}"})
            self.assertEqual(resp.status,400)
            resp=await c.post(url,json=payload(),headers={"Authorization":f"Bearer {owner}"})
            self.assertEqual(resp.status,401)
            resp=await c.post(url,json=payload(),headers={"Authorization":f"Bearer {A}"})
            self.assertEqual(resp.status,200)
            self.assertEqual((await resp.json())["text"],"Mock response")
        audit=self.path.read_bytes()+Path(str(self.path)+"-wal").read_bytes()
        for x in [b"Mock response",b"A short test",KEY.encode(),A.encode()]:
            self.assertNotIn(x,audit)
        self.assertEqual(len(self.calls),1)

if __name__=="__main__":
    unittest.main()

