import { createRelayEnvelope, parseRelayEnvelope, parseRelayFragment } from "./relay-protocol.js";

function requireWss(value) {
  const url = new URL(value);
  if (url.protocol !== "wss:") throw new TypeError("Presentation relay must use WSS");
  return url;
}

/**
 * Browser-only outbound relay client. It never opens a local listener.
 * Payload encryption is mandatory and supplied by the session's ECDH/AES-GCM
 * codec; the relay receives only opaque ciphertext envelopes.
 */
export function createPresentationRelayClient({
  relayUrl,
  room,
  credential,
  role,
  codec,
  WebSocketImpl = globalThis.WebSocket,
  onMessage = null,
  onState = null,
  onError = null,
} = {}) {
  requireWss(relayUrl);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(room ?? "")) throw new TypeError("Invalid relay room ID");
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(credential ?? "")) throw new TypeError("Invalid ephemeral relay credential");
  if (!["presenter", "receiver"].includes(role)) throw new TypeError("Invalid relay role");
  if (!codec || typeof codec.seal !== "function" || typeof codec.open !== "function") {
    throw new TypeError("End-to-end relay encryption codec is required");
  }
  if (typeof WebSocketImpl !== "function") throw new Error("WebSocket is unavailable");

  let socket = null;
  let closed = false;
  let authenticated = false;

  function state(value, detail = null) {
    try { onState?.(Object.freeze({ state: value, detail, authenticated })); } catch {}
  }

  async function connect() {
    if (closed) throw new Error("RELAY_CLIENT_CLOSED");
    if (socket && socket.readyState <= 1) return false;
    const endpoint = new URL("/v1/rooms/" + encodeURIComponent(room) + "/socket", relayUrl);
    socket = new WebSocketImpl(endpoint);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("RELAY_CONNECT_FAILED")), { once: true });
    });
    socket.send(JSON.stringify({ schema: "matumbo.relay-auth/v1", role, credential }));
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("RELAY_AUTH_TIMEOUT")), 8000);
      const onAuth = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === "authenticated") {
            clearTimeout(timeout);
            authenticated = true;
            state("connected");
            resolve();
          } else if (message.type === "error") {
            clearTimeout(timeout);
            reject(new Error(String(message.code ?? "RELAY_AUTH_REJECTED")));
          }
        } catch {}
      };
      socket.addEventListener("message", onAuth);
    });
    socket.addEventListener("message", async (event) => {
      try {
        const envelope = parseRelayEnvelope(event.data);
        const plaintext = await codec.open(envelope.payload.ciphertext);
        try { onMessage?.(Object.freeze({ type: envelope.type, payload: plaintext })); } catch {}
      } catch (error) {
        try { onError?.(error); } catch {}
        close("invalid-or-unauthenticated-message");
      }
    });
    socket.addEventListener("close", () => {
      authenticated = false;
      state("disconnected");
    });
    return true;
  }

  async function send(type, payload) {
    if (!authenticated || socket?.readyState !== 1) throw new Error("RELAY_NOT_AUTHENTICATED");
    const ciphertext = await codec.seal(payload);
    socket.send(JSON.stringify(createRelayEnvelope(type, { ciphertext })));
  }

  function close(reason = "closed") {
    if (closed) return;
    closed = true;
    authenticated = false;
    try { socket?.close(1000, String(reason).slice(0, 100)); } catch {}
    socket = null;
    state("closed", reason);
  }

  return Object.freeze({
    connect, send, close,
    getSnapshot: () => Object.freeze({ authenticated, closed, role, room }),
  });
}

export function readTvPairingFromLocation(locationRoot = globalThis.location) {
  if (!locationRoot) throw new TypeError("TV location is required");
  return parseRelayFragment(locationRoot.hash);
}
