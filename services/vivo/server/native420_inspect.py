"""Narrow read-only Native420 loopback adapter, never a text-model fallback."""
import asyncio
import hashlib
import json
import re

from aiohttp import ClientSession, ClientTimeout

from .free_ai_gateway import FreeAIError, _need


class Native420Inspect:
    def __init__(self, port, checkpoint):
        _need(type(port) is int and 1024 <= port <= 65535 and
              isinstance(checkpoint, str) and re.fullmatch(r"[a-f0-9]{64}", checkpoint))
        self.origin = f"http://127.0.0.1:{port}"
        self.checkpoint = checkpoint

    async def run(self, task):
        _need(isinstance(task, dict) and set(task) == {"tool", "value"} and task["tool"] == "inspect"
              and isinstance(task["value"], str) and re.fullmatch(r"[A-Za-z0-9._-]{1,64}", task["value"]),
              "LOCAL_TASK_INVALID")
        value = {"fixture": task["value"]}
        payload = {"plan": {"version": "matumbo.hybrid.plan.v1",
                           "steps":[{"id":"check","tool":"inspect","args":{"value":value}}]}}
        digest = hashlib.sha256(json.dumps(value, separators=(",", ":")).encode("ascii")).hexdigest()
        try:
            async with ClientSession(trust_env=False, auto_decompress=False,
                                     timeout=ClientTimeout(total=15)) as client:
                async def read(method, route, **kwargs):
                    async with client.request(method, self.origin + "/api/hybrid420/" + route,
                            headers={"Origin":self.origin, "Accept-Encoding":"identity"},
                            allow_redirects=False, **kwargs) as resp:
                        _need(resp.status == 200 and resp.content_type == "application/json" and
                              resp.headers.get("Content-Encoding","identity") == "identity")
                        buf = bytearray()
                        async for part in resp.content.iter_chunked(8192):
                            buf.extend(part)
                            _need(len(buf) <= 250_000)
                        return json.loads(buf)
                def identity(packet):
                    return packet["parameterCount"] == 420_000_000 and packet["weightSha256"] == self.checkpoint
                state = await read("GET","status")
                _need(identity(state))
                r = await read("POST","run",json=payload)
                _need(identity(r) and r["runtime"] == "local-native" and r["status"] == "completed" and
                      r["neuralCalls"] == 1 and r["committedWrites"] == [] and len(r["steps"]) == 1 and
                      r["steps"][0]["verification"]["valid"] is True and r["answer"]["sha256"] == digest)
                return {"runtime":"local-native","status":"completed","answerSha256":digest}
        except asyncio.CancelledError:
            raise
        except Exception:
            raise FreeAIError("LOCAL_420_UNAVAILABLE", 503) from None
