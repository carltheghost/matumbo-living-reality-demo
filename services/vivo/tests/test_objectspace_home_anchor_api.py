import asyncio
import base64
import hashlib
import hmac
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

from aiohttp.test_utils import TestClient, TestServer

# The unchanged original runner starts in services/vivo, while the optional
# extension is also tested from the repository root. Use one package identity
# in both entry points without changing the frozen imported runner.
sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from services.vivo.server.objectspace_routes import make_app

SECRET = "test-only-objectspace-jwt-secret-32-bytes-minimum"
ORIGIN = "https://matumbo.example"

def b64(value):
    raw = value if isinstance(value, bytes) else value.encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

def jwt(subject, scopes):
    header = b64(json.dumps({"alg":"HS256","typ":"JWT"},separators=(",",":")))
    claims = b64(json.dumps({
        "sub":subject,"scope":scopes,"iss":"matumbo-auth","aud":"matumbo-living-reality","worlds":["matumbo:living-reality"],
        "iat":int(time.time()),"nbf":int(time.time())-1,"exp":int(time.time())+300,
    },separators=(",",":")))
    signature = b64(hmac.new(SECRET.encode(),(header+"."+claims).encode(),hashlib.sha256).digest())
    return header+"."+claims+"."+signature

def anchor(revision=0, position=None, recovery_policy="system-recovery"):
    return {
        "schema":"matumbo.home-anchor/v1","anchorId":"home:matumbo:living-reality:coin","objectId":"coin","worldId":"matumbo:living-reality",
        "worldVersion":"world-v1","ownerId":"tumbo","parentObjectId":"gallery",
        "coordinateFrame":"parent-local","localTransform":{
            "position":position or {"x":1,"y":2,"z":3},
            "rotation":{"x":0,"y":0,"z":0},"scale":{"x":2,"y":2,"z":2},
        },"toleranceFraction":0.05,"dmax":0.1,"revision":revision,"placementRevision":revision,
        "provenance":"owner-approved","source":"owner-approved","movePolicy":"owner","recoveryPolicy":recovery_policy,
    }

class ObjectSpaceHomeAnchorApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = str(Path(self.temp.name)/"anchors.sqlite")
        self.old = {key:os.environ.get(key) for key in (
            "VIVA_OBJECTSPACE_JWT_SECRET","VIVA_OBJECTSPACE_ALLOWED_ORIGINS",
            "VIVA_OBJECTSPACE_ISSUER","VIVA_OBJECTSPACE_AUDIENCE",
        )}
        os.environ["VIVA_OBJECTSPACE_JWT_SECRET"] = SECRET
        os.environ["VIVA_OBJECTSPACE_ALLOWED_ORIGINS"] = ORIGIN
        os.environ["VIVA_OBJECTSPACE_ISSUER"] = "matumbo-auth"
        os.environ["VIVA_OBJECTSPACE_AUDIENCE"] = "matumbo-living-reality"
        self.client = TestClient(TestServer(make_app(db=self.db,origin=ORIGIN)))
        await self.client.start_server()
        self.owner = {"Authorization":"Bearer "+jwt("tumbo",["objectspace:owner"]),"Origin":ORIGIN}
        self.recovery = {"Authorization":"Bearer "+jwt("system:recovery",["objectspace:recovery"]),"Origin":ORIGIN}
        self.url = "/api/v1/object-space/worlds/matumbo%3Aliving-reality/world-v1/home-anchors/coin"

    async def asyncTearDown(self):
        await self.client.close()
        for key,value in self.old.items():
            if value is None: os.environ.pop(key,None)
            else: os.environ[key]=value
        self.temp.cleanup()

    async def test_authenticated_owner_registration_and_cross_request_read(self):
        response = await self.client.put(self.url,headers={**self.owner,"If-Match":"absent"},
            json={"operation":"owner-register","principalId":"spoofed","anchor":anchor()})
        self.assertEqual(response.status,201)
        response = await self.client.get(self.url,headers=self.owner)
        self.assertEqual(response.status,200)
        self.assertEqual((await response.json())["anchor"]["revision"],0)

    async def test_owner_compare_and_swap_is_atomic_and_rejects_stale_revision(self):
        await self.client.put(self.url,headers={**self.owner,"If-Match":"absent"},json={"operation":"owner-register","anchor":anchor()})
        moved = anchor(1,{"x":4,"y":5,"z":6})
        response = await self.client.put(self.url,headers={**self.owner,"If-Match":"0"},json={"operation":"owner-relocate","anchor":moved})
        self.assertEqual(response.status,200)
        stale = anchor(1,{"x":7,"y":8,"z":9})
        response = await self.client.put(self.url,headers={**self.owner,"If-Match":"0"},json={"operation":"owner-relocate","anchor":stale})
        self.assertEqual(response.status,409)
        response = await self.client.get(self.url,headers=self.owner)
        self.assertEqual((await response.json())["anchor"]["localTransform"]["position"]["x"],4)

    async def test_system_recovery_is_audited_without_changing_permanent_anchor(self):
        await self.client.put(self.url,headers={**self.owner,"If-Match":"absent"},json={"operation":"owner-register","anchor":anchor()})
        response = await self.client.post(self.url+"/recovery",headers={**self.recovery,"If-Match":"0"},
            json={"policy":"system-recovery","expectedRevision":0,"parentObjectId":"gallery","principalId":"spoofed"})
        self.assertEqual(response.status,200)
        permit=await response.json()
        self.assertFalse(permit["canonicalAnchorChanged"])
        moved=anchor(1,{"x":9,"y":9,"z":9})
        blocked=await self.client.put(self.url,headers={**self.owner,"If-Match":"0"},
            json={"operation":"owner-relocate","anchor":moved})
        self.assertEqual(blocked.status,409)
        completed=await self.client.post(self.url+"/recovery/complete",headers={**self.recovery,"If-Match":"0"},
            json={"leaseId":permit["leaseId"],"expectedRevision":0})
        self.assertEqual(completed.status,200)
        response = await self.client.get(self.url,headers=self.owner)
        self.assertEqual((await response.json())["anchor"]["revision"],0)
        moved=anchor(1,{"x":4,"y":5,"z":6})
        relocated=await self.client.put(self.url,headers={**self.owner,"If-Match":"0"},
            json={"operation":"owner-relocate","anchor":moved})
        self.assertEqual(relocated.status,200)
        response=await self.client.get(self.url,headers=self.owner)
        self.assertEqual((await response.json())["anchor"]["revision"],1)


    async def test_manual_anchor_policy_rejects_system_recovery_lease(self):
        await self.client.put(self.url,headers={**self.owner,"If-Match":"absent"},
            json={"operation":"owner-register","anchor":anchor(recovery_policy="manual")})
        response=await self.client.post(self.url+"/recovery",headers={**self.recovery,"If-Match":"0"},
            json={"policy":"system-recovery","expectedRevision":0,"parentObjectId":"gallery"})
        self.assertEqual(response.status,403)

    async def test_scoped_read_only_receiver_can_read_but_cannot_relocate(self):
        await self.client.put(self.url,headers={**self.owner,"If-Match":"absent"},
            json={"operation":"owner-register","anchor":anchor()})
        receiver={"Authorization":"Bearer "+jwt("tv-receiver",["objectspace:read"]),"Origin":ORIGIN}
        response=await self.client.get(self.url,headers=receiver)
        self.assertEqual(response.status,200)
        self.assertEqual((await response.json())["anchor"]["objectId"],"coin")
        moved=anchor(1,{"x":4,"y":5,"z":6})
        response=await self.client.put(self.url,headers={**receiver,"If-Match":"0"},
            json={"operation":"owner-relocate","anchor":moved})
        self.assertEqual(response.status,403)
        legacy_viewer={"Authorization":"Bearer "+jwt("viewer",["view:read"]),"Origin":ORIGIN}
        response=await self.client.get(self.url,headers=legacy_viewer)
        self.assertEqual(response.status,403)
        response=await self.client.get(self.url,headers={**self.owner,"Origin":"https://evil.example"})
        self.assertEqual(response.status,400)

    async def test_anchor_survives_full_server_restart_on_the_same_durable_database(self):
        await self.client.put(self.url,headers={**self.owner,"If-Match":"absent"},
            json={"operation":"owner-register","anchor":anchor()})
        await self.client.close()
        self.client=TestClient(TestServer(make_app(db=self.db,origin=ORIGIN)))
        await self.client.start_server()
        response=await self.client.get(self.url,headers=self.owner)
        self.assertEqual(response.status,200)
        self.assertEqual((await response.json())["anchor"]["revision"],0)

    async def test_concurrent_owner_compare_and_swap_has_exactly_one_winner(self):
        await self.client.put(self.url,headers={**self.owner,"If-Match":"absent"},
            json={"operation":"owner-register","anchor":anchor()})
        async def relocate(x):
            moved=anchor(1,{"x":x,"y":5,"z":6})
            return await self.client.put(self.url,headers={**self.owner,"If-Match":"0"},
                json={"operation":"owner-relocate","anchor":moved})
        responses=await asyncio.gather(relocate(4),relocate(8),return_exceptions=True)
        statuses=sorted(response.status for response in responses if hasattr(response,"status"))
        self.assertEqual(statuses,[200,409])
        response=await self.client.get(self.url,headers=self.owner)
        self.assertEqual((await response.json())["anchor"]["revision"],1)

if __name__ == "__main__":
    unittest.main()
