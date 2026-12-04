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
  const subscribers = new Set();
  if (typeof onMessage === "function") subscribers.add(onMessage);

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
        const message = Object.freeze({ type: envelope.type, payload: plaintext });
        for (const subscriber of subscribers) { try { subscriber(message); } catch {} }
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
    subscribe(callback) {
      if (typeof callback !== "function") throw new TypeError("Relay subscriber must be a function");
      subscribers.add(callback);
      return () => subscribers.delete(callback);
    },
    getSnapshot: () => Object.freeze({ authenticated, closed, role, room }),
  });
}

export function readTvPairingFromLocation(locationRoot = globalThis.location) {
  if (!locationRoot) throw new TypeError("TV location is required");
  return parseRelayFragment(locationRoot.hash);
}


function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/g, "");
}

function randomSecret(cryptoProvider, bytes = 32) {
  const value = cryptoProvider.getRandomValues(new Uint8Array(bytes));
  return encodeBase64Url(value);
}

async function sha256Hex(value, cryptoProvider) {
  const digest = await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Create a ten-minute QR room. Raw relay credentials and E2E key are generated on the phone. */
export async function createPresentationRelayRoom({
  apiUrl, tvOrigin, ownerAccessToken, fetchImpl = globalThis.fetch,
  cryptoProvider = globalThis.crypto,
} = {}) {
  const api = new URL(apiUrl);
  if (api.protocol !== "https:") throw new TypeError("Relay API must use HTTPS");
  const tv = new URL(tvOrigin);
  if (tv.protocol !== "https:") throw new TypeError("Lens Stage TV origin must use HTTPS");
  if (typeof ownerAccessToken !== "string" || !ownerAccessToken) throw new TypeError("Owner authentication is required");
  const room = randomSecret(cryptoProvider, 18);
  const presenterCredential = randomSecret(cryptoProvider);
  const receiverCredential = randomSecret(cryptoProvider);
  const encryptionKey = randomSecret(cryptoProvider);
  const response = await fetchImpl(new URL("/v1/rooms", api), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + ownerAccessToken,
    },
    body: JSON.stringify({
      room,
      presenterHash: await sha256Hex(presenterCredential, cryptoProvider),
      receiverHash: await sha256Hex(receiverCredential, cryptoProvider),
    }),
  });
  if (!response.ok) throw new Error("RELAY_ROOM_CREATE_FAILED_" + response.status);
  const created = await response.json();
  if (created.room !== room || !Number.isSafeInteger(created.expiresAt)) {
    throw new Error("RELAY_ROOM_RESPONSE_INVALID");
  }
  const tvUrl = new URL("/lens/receive", tv);
  tvUrl.hash = new URLSearchParams({ room, join: receiverCredential, key: encryptionKey }).toString();
  return Object.freeze({
    room,
    presenterCredential,
    receiverCredential,
    encryptionKey,
    expiresAt: created.expiresAt,
    tvUrl: tvUrl.toString(),
    qrValue: tvUrl.toString(),
  });
}

/**
 * Derive an AES-GCM codec from the QR fragment's independent secret.
 * The relay sees only hashed role credentials and opaque ciphertext.
 */
export async function createRelayAesGcmCodec({ encryptionKey, room, cryptoProvider = globalThis.crypto } = {}) {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(encryptionKey ?? "")
      || !/^[A-Za-z0-9_-]{20,64}$/.test(room ?? "")) {
    throw new TypeError("Relay E2E key or room ID is invalid");
  }
  const raw = decodeBase64Url(encryptionKey);
  const material = await cryptoProvider.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
  const key = await cryptoProvider.subtle.deriveKey({
    name: "HKDF",
    hash: "SHA-256",
    salt: new TextEncoder().encode(room),
    info: new TextEncoder().encode("maTumbo-presentation-relay-v1"),
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return Object.freeze({
    async seal(value) {
      const iv = cryptoProvider.getRandomValues(new Uint8Array(12));
      const plaintext = new TextEncoder().encode(JSON.stringify(value));
      const ciphertext = await cryptoProvider.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
      return encodeBase64Url(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
    },
    async open(value) {
      if (typeof value !== "string" || value.length > 65536) throw new TypeError("Relay ciphertext invalid");
      const bytes = decodeBase64Url(value);
      if (bytes.length < 29) throw new TypeError("Relay ciphertext truncated");
      const plaintext = await cryptoProvider.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
      return JSON.parse(new TextDecoder().decode(plaintext));
    },
  });
}


/** Create the TV-side relay client from the URL fragment without leaking the E2E key to the relay. */
export async function createTvPresentationRelayClient({
  relayUrl, locationRoot = globalThis.location, cryptoProvider = globalThis.crypto,
  WebSocketImpl = globalThis.WebSocket, onMessage, onState, onError,
} = {}) {
  const pairing = parseRelayFragment(locationRoot?.hash);
  const codec = await createRelayAesGcmCodec({
    encryptionKey: pairing.key, room: pairing.room, cryptoProvider,
  });
  return createPresentationRelayClient({
    relayUrl, room: pairing.room, credential: pairing.join, role: "receiver",
    codec, WebSocketImpl, onMessage, onState, onError,
  });
}


/** Phone-side convenience: create QR room, E2E codec and presenter transport. */
export async function startPhonePresentationRelay({
  apiUrl, tvOrigin, relayUrl, ownerAccessToken,
  fetchImpl = globalThis.fetch, cryptoProvider = globalThis.crypto,
  WebSocketImpl = globalThis.WebSocket, onMessage, onState, onError,
} = {}) {
  const room = await createPresentationRelayRoom({
    apiUrl, tvOrigin, ownerAccessToken, fetchImpl, cryptoProvider,
  });
  const codec = await createRelayAesGcmCodec({
    encryptionKey: room.encryptionKey, room: room.room, cryptoProvider,
  });
  const client = createPresentationRelayClient({
    relayUrl, room: room.room, credential: room.presenterCredential,
    role: "presenter", codec, WebSocketImpl, onMessage, onState, onError,
  });
  return Object.freeze({ ...room, client });
}
