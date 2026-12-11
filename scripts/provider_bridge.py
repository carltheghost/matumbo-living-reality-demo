"""Serve Reality Lens and a bounded NVIDIA prototype bridge on loopback.

Only this server process sees NVIDIA_API_KEY. The static site and status API
receive configuration state, never the key. No third-party packages are needed.
Run: py -3 scripts/provider_bridge.py
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
from collections import deque
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import threading
import time
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

# Load the sibling module even when tests import this file directly by path.
_gpt_spec = importlib.util.spec_from_file_location("matumbo_gpt_bridge", Path(__file__).with_name("gpt_bridge.py"))
gpt_bridge = importlib.util.module_from_spec(_gpt_spec)
_gpt_spec.loader.exec_module(gpt_bridge)
_task_spec = importlib.util.spec_from_file_location("matumbo_nvidia_tasks", Path(__file__).with_name("nvidia_task_adapters.py"))
nvidia_tasks = importlib.util.module_from_spec(_task_spec)
_task_spec.loader.exec_module(nvidia_tasks)

UPSTREAM = "https://integrate.api.nvidia.com/v1/chat/completions"
DEFAULT_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"
MAX_BODY_BYTES = 20_000
BODY_TIMEOUT_SECONDS = 10
MAX_REJECTED_BODY_DRAIN_BYTES = 256 * 1024
MAX_PROMPT_LENGTH = 4_000
MAX_RESPONSE_BYTES = 1_000_000
REQUEST_TIMEOUT_SECONDS = 45
PUBLIC_ORIGIN = "https://carltheghost.github.io"
LOCAL_LIMIT_PER_MINUTE = 6
KALSHI_MARKETS_UPSTREAM = "https://external-api.kalshi.com/trade-api/v2/markets?limit=100&status=open&mve_filter=exclude"
KALSHI_MARKETS_ROUTE = "/api/public/kalshi/markets"
PUBLIC_MARKET_TIMEOUT_SECONDS = 8
PUBLIC_MARKET_CACHE_SECONDS = 30
PUBLIC_MARKET_MAX_BYTES = 1_000_000
STATIC_PREFIXES = ("src/", "vendor/three-r179.1/", "vendor/mediapipe-tasks-vision-1.0.1/", "assets/", "public/")
ROOT_FILES = frozenset({
    "index.html", "favicon.svg", "mobile-chrome.js", "mobile-layout.css",
    "mobile-polish.css", "token-mobile.css", "paper.html", "paper-live.html",
    "surface-field.html", "token-lifecycle.html", "forecast-board.html",
    "cast-receiver.html", "presentation-receiver.html",
    "field-lab-grab.html", "field-lab-phone.html", "field-lab-studio.html",
})
STATIC_TYPES = {
    ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
    ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon",
    ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
    ".wasm": "application/wasm", ".json": "application/json",
    ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".bin": "application/octet-stream",
    ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav",
    ".mp4": "video/mp4", ".webm": "video/webm", ".task": "application/octet-stream",
}


class LoopbackThreadingHTTPServer(ThreadingHTTPServer):
    # Browser module graphs can create a burst of pending local connections.
    # Binding and per-request authority checks remain in create_server/Handler.
    request_queue_size = 128


def discard_rejected_body(stream, connection, headers):
    """Discard a bounded framed body before closing an early error response.

    Closing with unread POST bytes can reset the response on Windows. This never
    parses or accepts rejected data, and a single total deadline bounds trickles.
    Ambiguous framing or very large bodies are closed without draining.
    """
    if headers.get("Transfer-Encoding"):
        return
    try:
        remaining_bytes = int(headers.get("Content-Length", "0"))
    except (TypeError, ValueError):
        return
    if not 0 < remaining_bytes <= MAX_REJECTED_BODY_DRAIN_BYTES:
        return
    previous_timeout = connection.gettimeout()
    budget = min(BODY_TIMEOUT_SECONDS, previous_timeout) if previous_timeout is not None else BODY_TIMEOUT_SECONDS
    deadline = time.monotonic() + budget
    try:
        while remaining_bytes:
            remaining_seconds = deadline - time.monotonic()
            if remaining_seconds <= 0:
                return
            connection.settimeout(remaining_seconds)
            chunk = stream.read1(min(8192, remaining_bytes))
            if not chunk:
                return
            remaining_bytes -= len(chunk)
    except OSError:
        # A rejected request is still rejected when its sender disconnects or stalls.
        pass
    finally:
        try:
            connection.settimeout(previous_timeout)
        except OSError:
            pass


def read_request_body(stream, connection, length):
    """Bound the whole framed body, including senders that trickle valid bytes."""
    previous_timeout = connection.gettimeout()
    budget = min(BODY_TIMEOUT_SECONDS, previous_timeout) if previous_timeout is not None else BODY_TIMEOUT_SECONDS
    deadline = time.monotonic() + budget
    chunks, remaining = [], length
    try:
        while remaining:
            seconds = deadline - time.monotonic()
            if seconds <= 0:
                raise TimeoutError("Request body deadline exceeded.")
            connection.settimeout(seconds)
            chunk = stream.read1(min(8192, remaining))
            if not chunk:
                raise BridgeError(400, "incomplete_body", "Request body is incomplete.")
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks)
    finally:
        try:
            connection.settimeout(previous_timeout)
        except OSError:
            pass


def utc_now():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class BridgeError(Exception):
    def __init__(self, status, code, message, retry_after=None):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
        self.retry_after = retry_after


class NoRedirects(HTTPRedirectHandler):
    """Never forward a bearer key through an upstream redirect."""

    def redirect_request(self, *args, **kwargs):
        return None


# Exact model IDs from the owner's December 5 catalog snapshot.
# A category is routing metadata, not proof of entitlement or inference.
NVIDIA_SPECIALIZED_TASKS = {
    "fastino/gliner2-pii": "pii_extraction",
    "nvidia/ai-synthetic-video-detector": "video_detection",
    "nvidia/embed-qa-4": "embedding",
    "nvidia/ising-calibration-1.5-31b": "calibration",
    "nvidia/llama-3.1-nemoguard-8b-topic-control": "safety",
    "nvidia/llama-3.1-nemotron-safety-guard-8b-v3": "safety",
    "nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1": "embedding",
    "nvidia/llama-3.2-nv-embedqa-1b-v1": "embedding",
    "nvidia/nemotron-3.5-content-safety": "safety",
    "nvidia/nemotron-3.5-embed-1b": "embedding",
    "nvidia/nemotron-3.5-embed-8b": "embedding",
    "nvidia/nv-embedqa-mistral-7b-v2": "embedding",
    "nvidia/nvclip": "embedding",
    "nvidia/riva-translate-4b-instruct-v2": "translation",
    "snowflake/arctic-embed-l": "embedding",
}
NVIDIA_CHAT_CANDIDATES = frozenset({
    DEFAULT_MODEL,
    "mistralai/mistral-large-4-1t-a52b",
    "moonshotai/kimi-k3.1-pro",
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    "minimaxai/minimax-m3.1-flash",
    "stepfun-ai/step-5-preview",
})


def nvidia_task_capability(model):
    """Classify without network access; never infer account readiness."""
    if model in NVIDIA_SPECIALIZED_TASKS:
        return {"modelTask": NVIDIA_SPECIALIZED_TASKS[model], "generalChatPolicy": "blocked_specialized"}
    if model in NVIDIA_CHAT_CANDIDATES:
        return {"modelTask": "chat_candidate", "generalChatPolicy": "candidate"}
    return {"modelTask": "unclassified", "generalChatPolicy": "owner_configured_unclassified"}


def require_nvidia_general_chat(model):
    if model in NVIDIA_SPECIALIZED_TASKS:
        raise BridgeError(400, "model_task_mismatch", "This NVIDIA model needs a dedicated task adapter; general chat was not sent.")


def nvidia_request(prompt, api_key, model):
    require_nvidia_general_chat(model)
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": (
                "You are a concise advisory assistant for maTumbo Reality Lens. "
                "Explain and suggest; do not claim to operate tools, accounts, "
                "wallets, trades, payments, or the demo. State uncertainty."
            )},
            {"role": "user", "content": prompt},
        ],
        "max_tokens": 2_048, "temperature": 0.6, "stream": False,
    }
    if model == DEFAULT_MODEL:
        payload["reasoning_budget"] = 256
    return _nvidia_post(UPSTREAM, payload, api_key)


def _nvidia_post(endpoint, payload, api_key):
    if endpoint not in (UPSTREAM, nvidia_tasks.EMBED):
        raise BridgeError(400, "task_transport_unavailable", "Unapproved NVIDIA endpoint.")
    request = Request(endpoint, data=json.dumps(payload).encode("utf-8"), headers={
        "Authorization": f"Bearer {api_key}", "Content-Type": "application/json",
        "Accept": "application/json", "User-Agent": "maTumbo-RealityLens-Prototype/1.0",
    }, method="POST")
    try:
        with build_opener(NoRedirects()).open(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                raise BridgeError(502, "response_too_large", "NVIDIA returned an oversized response.")
            return json.loads(raw)
    except HTTPError as error:
        # Upstream response bodies may echo supplied data. Do not relay or log them.
        if error.code in (401, 403):
            raise BridgeError(502, "key_rejected", "NVIDIA rejected this key or account entitlement.") from None
        if error.code == 429:
            retry = error.headers.get("Retry-After", "60")
            retry = int(retry) if retry.isdigit() else 60
            raise BridgeError(429, "provider_rate_limited", "NVIDIA rate-limited this request. Try again later.", min(max(retry, 1), 600)) from None
        if error.code in (400, 404, 410, 422):
            raise BridgeError(502, "model_unavailable", "NVIDIA could not serve the configured model. Check its current catalog availability.") from None
        raise BridgeError(502, "provider_error", f"NVIDIA returned HTTP {error.code}.") from None
    except (URLError, TimeoutError, OSError):
        raise BridgeError(504, "provider_unreachable", "NVIDIA could not be reached within the request timeout.") from None
    except (ValueError, UnicodeError):
        raise BridgeError(502, "invalid_provider_response", "NVIDIA returned an unreadable response.") from None


def kalshi_markets_request():
    """Read a fixed public market endpoint; accept no URL, key, or user query."""
    request = Request(KALSHI_MARKETS_UPSTREAM, headers={
        "Accept": "application/json",
        "User-Agent": "maTumbo-RealityLens-Prototype/1.0",
    }, method="GET")
    try:
        with build_opener(NoRedirects()).open(request, timeout=PUBLIC_MARKET_TIMEOUT_SECONDS) as response:
            if response.headers.get_content_type() != "application/json":
                raise BridgeError(502, "public_source_invalid", "Kalshi returned a non-JSON market response.")
            raw = response.read(PUBLIC_MARKET_MAX_BYTES + 1)
            if len(raw) > PUBLIC_MARKET_MAX_BYTES:
                raise BridgeError(502, "public_source_too_large", "Kalshi returned an oversized market response.")
            value = json.loads(raw.decode("utf-8"))
            if not isinstance(value, dict) or not isinstance(value.get("markets"), list):
                raise BridgeError(502, "public_source_invalid", "Kalshi returned an invalid market response.")
            return value
    except HTTPError as error:
        if error.code == 429:
            retry = error.headers.get("Retry-After", "30")
            retry = int(retry) if retry.isdigit() else 30
            raise BridgeError(429, "public_source_rate_limited", "Kalshi temporarily rate-limited this public read.", min(max(retry, 1), 600)) from None
        raise BridgeError(502, "public_source_error", f"Kalshi returned HTTP {error.code} for public market data.") from None
    except (URLError, TimeoutError, OSError):
        raise BridgeError(504, "public_source_unreachable", "Kalshi public market data could not be reached within the local timeout.") from None
    except (ValueError, UnicodeError):
        raise BridgeError(502, "public_source_invalid", "Kalshi returned an unreadable market response.") from None


class PublicMarketState:
    """Short-cache and rate-limit the single allowlisted public market read."""

    def __init__(self, requester=kalshi_markets_request, clock=time.monotonic, cache_seconds=PUBLIC_MARKET_CACHE_SECONDS):
        self.requester, self.clock, self.cache_seconds = requester, clock, cache_seconds
        self.lock = threading.Lock()
        self.requests = deque()
        self.in_flight = False
        self.cached = None
        self.cached_at = 0

    def kalshi_markets(self):
        now = self.clock()
        with self.lock:
            while self.requests and now - self.requests[0] >= 60:
                self.requests.popleft()
            if self.cached is not None and now - self.cached_at < self.cache_seconds:
                return self.cached
            if self.in_flight:
                raise BridgeError(429, "public_source_busy", "A Kalshi market read is already in progress. Try again shortly.", 3)
            if len(self.requests) >= LOCAL_LIMIT_PER_MINUTE:
                retry = max(1, int(60 - (now - self.requests[0]) + 0.999))
                raise BridgeError(429, "local_rate_limit", "The local bridge permits six public market reads per minute.", retry)
            self.requests.append(now)
            self.in_flight = True
        try:
            value = self.requester()
            if not isinstance(value, dict) or not isinstance(value.get("markets"), list):
                raise BridgeError(502, "public_source_invalid", "Kalshi returned an invalid market response.")
            with self.lock:
                self.cached = value
                self.cached_at = self.clock()
            return value
        finally:
            with self.lock:
                self.in_flight = False


class ProviderState:
    def __init__(self, api_key="", model=DEFAULT_MODEL, requester=nvidia_request, clock=time.monotonic, *, task_requester=_nvidia_post, enabled_tasks=None):
        self.api_key = api_key.strip()
        self.model = model.strip()
        if not re.fullmatch(r"[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+", self.model):
            raise ValueError("NVIDIA_MODEL must be a catalog model id, for example vendor/model-name.")
        self.requester, self.clock = requester, clock
        if {model: info[0] for model, info in nvidia_tasks.MODELS.items()} != NVIDIA_SPECIALIZED_TASKS:
            raise ValueError("NVIDIA specialist registry mismatch.")
        self.task_requester = task_requester
        self.enabled_tasks = frozenset(enabled_tasks if enabled_tasks is not None else os.environ.get("NVIDIA_ENABLED_TASK_MODELS", "").split(","))
        self.task_verified = {}
        self.lock = threading.Lock()
        self.requests = deque()
        self.in_flight = False
        self.verified_at = None
        self.last_error = None
        self.retry_until = 0

    def status(self):
        with self.lock:
            state = "key_needed" if not self.api_key else "configured"
            if self.api_key and self.verified_at:
                state = "verified"
            if self.last_error:
                state = "error"
            return {
                "service": "matumbo-provider-bridge", "version": 1,
                "checkedAt": utc_now(), "credentialsInBrowser": False,
                "specialistTasks": [{**entry, "enabled": entry["adapterState"] == "wire_ready" and entry["model"] in self.enabled_tasks,
                    "liveVerified": entry["model"] in self.task_verified,
                    "verifiedAt": self.task_verified.get(entry["model"])} for entry in nvidia_tasks.catalog()],
                "providers": [{"id": "nvidia", "label": "NVIDIA NIM", "state": state,
                    "configured": bool(self.api_key), "model": self.model,
                    **nvidia_task_capability(self.model),
                    "verifiedAt": self.verified_at, "error": self.last_error,
                    "retryAfter": max(0, int(self.retry_until - self.clock() + 0.999)),
                    "keySetupUrl": "https://build.nvidia.com/",
                    "terms": "Developer/prototyping access; provider limits and model availability apply.",
                    "inferenceRequiresSend": True, "advisory": True}],
            }

    def chat(self, value):
        if not isinstance(value, dict) or set(value) != {"prompt"}:
            raise BridgeError(400, "invalid_request", "Send an object containing only a prompt string.")
        prompt = value.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > MAX_PROMPT_LENGTH:
            raise BridgeError(400, "invalid_prompt", "Enter a prompt of 1 to 4000 characters.")
        self._admit(chat=True)
        try:
            response = self.requester(prompt.strip(), self.api_key, self.model)
            if not isinstance(response, dict):
                raise BridgeError(502, "invalid_provider_response", "NVIDIA returned an invalid response.")
            choices = response.get("choices")
            message = choices[0].get("message", {}) if isinstance(choices, list) and choices and isinstance(choices[0], dict) else {}
            content = message.get("content") if isinstance(message, dict) else None
            if not isinstance(content, str) or not content.strip():
                raise BridgeError(502, "empty_provider_response", "NVIDIA returned no answer within the bounded output budget. Try a shorter prompt or another configured model.")
            usage = response.get("usage", {})
            safe_usage = {name: usage[name] for name in ("prompt_tokens", "completion_tokens", "total_tokens")
                          if isinstance(usage, dict) and type(usage.get(name)) is int and usage[name] >= 0}
            verified = utc_now()
            with self.lock:
                self.verified_at, self.last_error = verified, None
            return {"provider": "nvidia", "model": self.model,
                "content": content.replace(self.api_key, "[redacted]")[:16_000],
                "usage": safe_usage, "verifiedAt": verified, "advisory": True}
        except BridgeError as error:
            with self.lock:
                self.last_error = {"code": error.code, "message": error.message}
                if error.retry_after:
                    self.retry_until = self.clock() + error.retry_after
            raise
        except Exception:
            # Do not print arbitrary exception text: libraries may include headers.
            with self.lock:
                self.last_error = {"code": "provider_error", "message": "NVIDIA returned an unexpected response."}
            raise BridgeError(502, "provider_error", "NVIDIA returned an unexpected response.") from None
        finally:
            with self.lock:
                self.in_flight = False


    def _admit(self, *, chat=False):
        with self.lock:
            if not self.api_key:
                raise BridgeError(503, "key_needed", "Set NVIDIA_API_KEY in the server environment and restart the bridge.")
            if chat:
                require_nvidia_general_chat(self.model)
            if self.in_flight:
                raise BridgeError(409, "request_in_progress", "One NVIDIA request is already in progress.")
            now = self.clock()
            if now < self.retry_until:
                raise BridgeError(429, "provider_cooldown", "NVIDIA requested a cooldown. Try again later.", max(1, int(self.retry_until - now + 0.999)))
            while self.requests and now - self.requests[0] >= 60:
                self.requests.popleft()
            if len(self.requests) >= LOCAL_LIMIT_PER_MINUTE:
                raise BridgeError(429, "local_rate_limit", "The local bridge permits six requests per minute.", max(1, int(60 - (now - self.requests[0]) + 0.999)))
            self.requests.append(now)
            self.in_flight = True

    def specialist_task(self, value):
        try:
            endpoint, payload = nvidia_tasks.prepare(value, self.enabled_tasks)
        except nvidia_tasks.TaskError as error:
            raise BridgeError(error.status, error.code, error.message) from None
        # Refuse to send the server credential even if it appears in the input.
        if self.api_key and self.api_key in json.dumps(payload, ensure_ascii=False):
            raise BridgeError(400, "sensitive_task_input", "Credential-like input cannot be sent.")
        self._admit()
        model = value["model"]
        try:
            raw = self.task_requester(endpoint, payload, self.api_key)
            try:
                result = nvidia_tasks.normalize(model, payload, raw)
            except nvidia_tasks.TaskError as error:
                raise BridgeError(error.status, error.code, error.message) from None
            if self.api_key in json.dumps(result, ensure_ascii=False):
                raise BridgeError(502, "sensitive_task_response", "Specialist result was withheld.")
            verified = utc_now()
            with self.lock:
                self.task_verified[model] = verified
            return {"provider": "nvidia", "model": model, "task": value["task"],
                "result": result, "verifiedAt": verified, "advisory": True}
        except BridgeError as error:
            with self.lock:
                if error.retry_after:
                    self.retry_until = self.clock() + error.retry_after
            raise
        except Exception:
            raise BridgeError(502, "provider_error", "NVIDIA returned an unexpected specialist response.") from None
        finally:
            with self.lock:
                self.in_flight = False


def allowed_origin(origin, port):
    if origin == PUBLIC_ORIGIN:
        return True
    try:
        url = urlsplit(origin)
        return (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1")
                and not url.username and not url.password and not url.path and not url.query and not url.fragment
                and 1 <= (url.port or 80) <= 65535)
    except ValueError:
        return False


def static_path(root, raw_path):
    """Expose only deployable site assets; resolve symlinks before containment."""
    try:
        raw = unquote(raw_path)
        if "\\" in raw or "\0" in raw or not raw.startswith("/"):
            return None
        relative = "index.html" if raw == "/" else raw[1:]
        if any(part in ("", ".", "..") or part.startswith(".") or ":" in part for part in relative.split("/")):
            return None
        if relative not in ROOT_FILES and not relative.startswith(STATIC_PREFIXES):
            return None
        if Path(relative).suffix.lower() not in STATIC_TYPES:
            return None
        resolved = (root / relative).resolve()
        if not resolved.is_relative_to(root) or not resolved.is_file():
            return None
        return resolved
    except (OSError, ValueError):
        return None


def create_server(root, port=8082, state=None, gpt_state=None, market_state=None):
    root = Path(root).resolve()
    state = state or ProviderState(os.environ.get("NVIDIA_API_KEY", ""), os.environ.get("NVIDIA_MODEL", DEFAULT_MODEL))
    gpt_state = gpt_state or gpt_bridge.GPTState(os.environ.get("OPENAI_API_KEY", ""), os.environ.get("OPENAI_MODEL", gpt_bridge.DEFAULT_MODEL))
    market_state = market_state or PublicMarketState()
    root_fingerprint = hashlib.sha256(str(root).replace('\\', '/').lower().rstrip('/').encode('utf-8')).hexdigest()
    instance_id = uuid.uuid4().hex

    def health():
        # The launcher can prove checkout and process identity without publishing local paths.
        navigator = root / 'src' / 'render' / 'feature-navigator.js'
        text = navigator.read_text(encoding='utf-8') if navigator.is_file() else ''
        definitions = text.split('FEATURE_DEFINITIONS', 1)[-1].split(']);', 1)[0]
        feature_count = len(re.findall(r'^\s+id:\s*["\'][^"\']+["\']', definitions, re.M))
        return {'service':'matumbo-provider-bridge','version':1,'instanceId':instance_id,
            'rootFingerprint':root_fingerprint,'featureCount':feature_count,
            'healthy':(root / 'index.html').is_file() and (root / 'src' / 'main.js').is_file(),
            'localOnly':True,'credentialsInBrowser':False,'externalDeployment':False,
            'storage':'browser-local-projection','checkedAt':utc_now()}

    class Handler(BaseHTTPRequestHandler):
        server_version = "maTumboBridge/1"

        def log_message(self, *args):
            # Avoid recording prompts, URL query data, credentials, or exceptions.
            return

        def permitted(self):
            expected = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
            if self.headers.get("Host", "") not in expected:
                self.send_json(403, {"error": {"code": "host_rejected", "message": "Loopback host required."}})
                return False
            origin = self.headers.get("Origin")
            if origin and not allowed_origin(origin, self.server.server_port):
                self.send_json(403, {"error": {"code": "origin_rejected", "message": "This page origin is not permitted."}})
                return False
            self.connection.settimeout(BODY_TIMEOUT_SECONDS)
            return True

        def gpt_permitted(self, mutation=False):
            # GPT credentials are usable only from this exact local page origin.
            expected = "http://" + self.headers.get("Host", "")
            origin = self.headers.get("Origin")
            if ((origin and origin != expected) or
                    (self.headers.get("Sec-Fetch-Site") == "cross-site") or
                    (mutation and (origin != expected or self.headers.get("X-Matumbo-Gpt") != "1"))):
                self.send_json(403, {"error": {"code": "local_page_required", "message": "Open the local Reality Lens page to use GPT account access."}})
                return False
            return True

        def send_data(self, status, body, content_type="application/json", retry_after=None):
            if self.command == "POST" and status >= 400 and not getattr(self, "_body_read_started", False):
                self._body_read_started = True
                discard_rejected_body(self.rfile, self.connection, self.headers)
            self.send_response(status)
            self.send_header("Content-Type", content_type + ("; charset=utf-8" if content_type.startswith("text/") or content_type == "application/json" else ""))
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Vary", "Origin")
            origin = self.headers.get("Origin")
            is_gpt = urlsplit(self.path).path.startswith("/api/gpt/")
            if origin and allowed_origin(origin, self.server.server_port) and (not is_gpt or origin == "http://" + self.headers.get("Host", "")):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Matumbo-Gpt" if is_gpt else "Content-Type")
                if self.headers.get("Access-Control-Request-Private-Network") == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
            if retry_after:
                self.send_header("Retry-After", str(retry_after))
            self.end_headers()
            if self.command != "HEAD":
                try:
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    pass

        def send_json(self, status, value, retry_after=None):
            self.send_data(status, json.dumps(value, ensure_ascii=False).encode("utf-8"), retry_after=retry_after)

        def do_OPTIONS(self):
            if self.permitted():
                route = urlsplit(self.path).path
                if route.startswith("/api/gpt/") and not self.gpt_permitted():
                    return
                if route not in ("/api/providers", "/api/health", KALSHI_MARKETS_ROUTE, "/api/nvidia/chat", "/api/gpt/status", "/api/gpt/models", "/api/gpt/chat", "/api/gpt/sign-in", "/api/gpt/disconnect"):
                    return self.send_json(404, {"error": {"message": "Not found."}})
                self.send_data(204, b"")

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            if not self.permitted():
                return
            route = urlsplit(self.path)
            if route.path == KALSHI_MARKETS_ROUTE and not route.query:
                try:
                    return self.send_json(200, self.server.public_market_state.kalshi_markets())
                except BridgeError as error:
                    return self.send_json(error.status, {"error": {"code": error.code, "message": error.message}}, error.retry_after)
            if route.path.startswith("/api/gpt/"):
                if route.path != "/api/gpt/callback" and not self.gpt_permitted():
                    return
                try:
                    if route.path == "/api/gpt/status" and not route.query:
                        return self.send_json(200, gpt_state.status())
                    if route.path == "/api/gpt/models" and not route.query:
                        return self.send_json(200, gpt_state.models())
                    if route.path == "/api/gpt/callback" and self.command == "GET":
                        gpt_state.callback(route.query)
                        # Replace the code-bearing address before rendering any app assets.
                        self.send_response(303)
                        self.send_header("Location", "/?feature=web-ai&gpt_connected=1")
                        self.send_header("Content-Length", "0")
                        self.send_header("Cache-Control", "no-store")
                        self.send_header("Referrer-Policy", "no-referrer")
                        return self.end_headers()
                    return self.send_json(404, {"error": {"code": "not_found", "message": "Not found."}})
                except gpt_bridge.GPTError as error:
                    if route.path == "/api/gpt/callback":
                        gpt_state.errors["chatgpt"] = error.public()
                        self.send_response(303)
                        self.send_header("Location", "/?feature=web-ai&gpt_error=" + error.code)
                        self.send_header("Content-Length", "0")
                        self.send_header("Cache-Control", "no-store")
                        self.send_header("Referrer-Policy", "no-referrer")
                        return self.end_headers()
                    return self.send_json(error.status, {"error": error.public()}, error.retry_after)
                except (OSError, ValueError):
                    return self.send_json(503, {"error": {"code": "credential_storage_unavailable", "message": "Protected local GPT account storage could not be read."}})
            if route.path == "/api/providers" and not route.query:
                return self.send_json(200, state.status())
            if route.path == "/api/health" and not route.query:
                return self.send_json(200, health())
            file = static_path(root, route.path)
            if not file:
                return self.send_json(404, {"error": {"code": "not_found", "message": "Not found."}})
            try:
                self.send_data(200, file.read_bytes(), STATIC_TYPES[file.suffix.lower()])
            except OSError:
                self.send_json(404, {"error": {"code": "not_found", "message": "Not found."}})

        def do_POST(self):
            self._body_read_started = False
            self.connection.settimeout(BODY_TIMEOUT_SECONDS)
            if not self.permitted():
                return
            gpt_routes = {"/api/gpt/sign-in", "/api/gpt/disconnect", "/api/gpt/chat"}
            is_gpt = self.path in gpt_routes
            if is_gpt and not self.gpt_permitted(mutation=True):
                return
            if self.path != "/api/nvidia/chat" and not is_gpt:
                return self.send_json(404, {"error": {"code": "not_found", "message": "Not found."}})
            if self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json":
                return self.send_json(415, {"error": {"code": "json_required", "message": "JSON content required."}})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > (gpt_bridge.MAX_BODY_BYTES if is_gpt else MAX_BODY_BYTES) or self.headers.get("Transfer-Encoding"):
                    raise BridgeError(413, "invalid_body_length", "Request body is missing or too large.")
                self._body_read_started = True
                raw = read_request_body(self.rfile, self.connection, length)
                value = json.loads(raw.decode("utf-8"))
                if self.path == "/api/gpt/sign-in":
                    result = gpt_state.sign_in(value, self.server.server_port)
                elif self.path == "/api/gpt/disconnect":
                    result = gpt_state.disconnect(value)
                elif self.path == "/api/gpt/chat":
                    result = gpt_state.chat(value)
                else:
                    result = state.chat(value)
                self.send_json(200, result)
            except gpt_bridge.GPTError as error:
                self.send_json(error.status, {"error": error.public()}, error.retry_after)
            except BridgeError as error:
                self.send_json(error.status, {"error": {"code": error.code, "message": error.message}}, error.retry_after)
            except (ValueError, UnicodeError):
                self.send_json(400, {"error": {"code": "invalid_json", "message": "Valid JSON is required."}})
            except (TimeoutError, OSError):
                self.send_json(408, {"error": {"code": "request_timeout", "message": "Request body timed out."}})

    server = LoopbackThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    server.public_market_state = market_state
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8082)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Port must be from 1 to 65535.")
    try:
        bridge = create_server(Path(__file__).resolve().parent.parent, args.port)
    except (ValueError, OSError) as error:
        parser.exit(1, f"Provider bridge could not start: {type(error).__name__}. Check port and NVIDIA_MODEL.\n")
    print(f"Reality Lens + provider bridge: http://127.0.0.1:{bridge.server_port}", flush=True)
    print("NVIDIA status is configuration only until an explicit Send succeeds.", flush=True)
    try:
        bridge.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        bridge.server_close()
