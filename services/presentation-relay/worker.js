/**
 * Cloudflare Worker + Durable Object for the maTumbo QR/projector relay.
 *
 * Deploy this as a hosted edge service. It has no connection to a user's PC.
 * AUTH.verify(request) must validate the existing maTumbo owner identity.
 * The Durable Object stores only hashes of one-time credentials and forwards
 * encrypted application envelopes; it never receives presentation plaintext.
 */
const encoder = new TextEncoder();
const randomToken = (bytes = 32) => {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};
const digest = async (value) => {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
};
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ ok: true, service: "matumbo-presentation-relay", protocol: 1 });
    if (request.method === "POST" && url.pathname === "/v1/rooms") {
      const identity = await env.AUTH?.verify?.(request);
      if (!identity?.ownerId) return json({ error: "OWNER_AUTH_REQUIRED" }, 401);
      const input = await request.json().catch(() => null);
      if (!input || !/^[A-Za-z0-9_-]{20,64}$/.test(input.room ?? "")
          || !/^[a-f0-9]{64}$/.test(input.presenterHash ?? "")
          || !/^[a-f0-9]{64}$/.test(input.receiverHash ?? "")) {
        return json({ error: "ROOM_REQUEST_INVALID" }, 400);
      }
      const room = input.room;
      const id = env.ROOMS.idFromName(room);
      const stub = env.ROOMS.get(id);
      const expiresAt = Date.now() + 10 * 60 * 1000;
      const init = await stub.fetch("https://relay.internal/init", {
        method: "POST",
        body: JSON.stringify({
          room,
          presenterHash: input.presenterHash,
          receiverHash: input.receiverHash,
          ownerId: identity.ownerId,
          expiresAt,
        }),
      });
      if (!init.ok) return json({ error: "ROOM_CREATE_FAILED" }, 503);
      return json({
        room,
        expiresAt,
        tvOrigin: env.TV_ORIGIN,
      }, 201);
    }
    const match = url.pathname.match(/^\/v1\/rooms\/([A-Za-z0-9_-]{20,64})\/socket$/);
    if (request.method === "GET" && match && request.headers.get("Upgrade") === "websocket") {
      const id = env.ROOMS.idFromName(match[1]);
      const relayRequest = new Request("https://relay.internal/socket", request);
      return env.ROOMS.get(id).fetch(relayRequest);
    }
    return json({ error: "NOT_FOUND" }, 404);
  },
};

export class PresentationRoom {
  constructor(state) {
    this.state = state;
    this.sockets = new Map();
    this.config = null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/init" && request.method === "POST") {
      if (await this.state.storage.get("config")) return new Response("room already initialized", { status: 409 });
      const input = await request.json();
      if (!input?.room || !input.presenterHash || !input.receiverHash
          || !Number.isSafeInteger(input.expiresAt) || input.expiresAt <= Date.now()) {
        return new Response("invalid room", { status: 400 });
      }
      await this.state.storage.put("config", input);
      return new Response("ok");
    }
    if (url.pathname !== "/socket" || request.headers.get("Upgrade") !== "websocket") {
      return new Response("not found", { status: 404 });
    }
    const config = await this.state.storage.get("config");
    if (!config || config.expiresAt <= Date.now()) return new Response("expired", { status: 410 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    let role = null;
    let authenticated = false;
    let messageWindowStarted = Date.now();
    let messageCount = 0;
    server.addEventListener("message", async (event) => {
      try {
        const message = JSON.parse(event.data);
        if (!authenticated) {
          if (message?.schema !== "matumbo.relay-auth/v1"
              || !["presenter", "receiver"].includes(message.role)
              || typeof message.credential !== "string") {
            server.send(JSON.stringify({ type: "error", code: "AUTH_INVALID" }));
            server.close(1008, "authentication required");
            return;
          }
          const candidate = await digest(message.credential);
          const expected = message.role === "presenter" ? config.presenterHash : config.receiverHash;
          if (candidate !== expected || this.sockets.has(message.role)) {
            server.send(JSON.stringify({ type: "error", code: "AUTH_REJECTED" }));
            server.close(1008, "authentication rejected");
            return;
          }
          role = message.role;
          authenticated = true;
          this.sockets.set(role, server);
          server.send(JSON.stringify({ type: "authenticated", role }));
          return;
        }
        if (Date.now() - messageWindowStarted >= 1000) {
          messageWindowStarted = Date.now();
          messageCount = 0;
        }
        messageCount += 1;
        if (messageCount > 40) {
          server.close(1008, "rate limit");
          return;
        }
        if (typeof event.data !== "string" || event.data.length > 48 * 1024) {
          server.close(1009, "message too large");
          return;
        }
        const envelope = JSON.parse(event.data);
        if (envelope?.schema !== "matumbo.presentation-relay/v1"
            || typeof envelope.type !== "string"
            || typeof envelope.payload?.ciphertext !== "string") {
          server.close(1008, "invalid envelope");
          return;
        }
        const peer = this.sockets.get(role === "presenter" ? "receiver" : "presenter");
        if (peer?.readyState === 1) peer.send(event.data);
      } catch {
        try { server.send(JSON.stringify({ type: "error", code: "MESSAGE_INVALID" })); } catch {}
      }
    });
    const cleanup = () => {
      if (role && this.sockets.get(role) === server) this.sockets.delete(role);
    };
    server.addEventListener("close", cleanup);
    server.addEventListener("error", cleanup);
    return new Response(null, { status: 101, webSocket: client });
  }
}
