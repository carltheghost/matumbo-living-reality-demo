/**
 * Hosted QR/relay presentation adapter.
 *
 * Both phone and TV initiate outbound WSS connections to a configured relay.
 * This browser client never listens for inbound connections, scans the LAN,
 * or routes relay traffic into a private PC/Tailscale network.
 *
 * Relay service contract is documented separately. The relay must issue
 * distinct short-lived sender/receiver capabilities over HTTPS, bind them to
 * a single room/world/version, enforce replay/expiry/revocation and forward
 * only bounded allowlisted view messages. A relay URL is public config; room
 * capabilities are short-lived bearer secrets and must never be logged.
 */
import {
  CAST_PROTOCOL,
  CAST_PROTOCOL_VERSION,
  CAST_MAX_MESSAGE_BYTES,
  validateCastEnvelope,
} from "./cast-transport.js";

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const bounded = (value, max = 256) => typeof value === "string" && value.length > 0 && value.length <= max;
const encodeSize = (value) => new TextEncoder().encode(JSON.stringify(value)).byteLength;
const freeze = (value) => Object.freeze(value);
const randomToken = (cryptoRoot) => {
  if (typeof cryptoRoot?.getRandomValues !== "function") throw new Error("Secure random token generation is unavailable.");
  const data = new Uint8Array(32);
  cryptoRoot.getRandomValues(data);
  return [...data].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

function validateRelayUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new TypeError("A valid hosted relay URL is required."); }
  if (url.protocol !== "wss:" || url.username || url.password || url.hash) {
    throw new TypeError("Relay must use WSS with no embedded credentials or fragment.");
  }
  return url;
}

function validateWorld(world) {
  if (!record(world) || !bounded(world.worldId) || !bounded(world.worldVersion)) {
    throw new TypeError("Pinned canonical world identity/version required.");
  }
  return freeze({ worldId: world.worldId, worldVersion: world.worldVersion });
}

function validateView(view, world, presenterId) {
  if (!record(view) || !bounded(view.presenterId) || view.presenterId !== presenterId
    || !["presenter", "receiver"].includes(view.cameraAuthority)
    || !["follow-presenter", "independent"].includes(view.cameraMode)
    || ((view.cameraAuthority === "presenter") !== (view.cameraMode === "follow-presenter"))
    || !Number.isSafeInteger(view.viewRevision) || view.viewRevision < 0
    || (view.selectedObjectId != null && !bounded(view.selectedObjectId))) {
    throw new TypeError("Invalid ViewContext update.");
  }
  if (view.world?.worldId !== world.worldId || view.world?.worldVersion !== world.worldVersion) {
    throw new Error("ViewContext world identity/version mismatch.");
  }
  return freeze({
    world, presenterId, cameraAuthority: view.cameraAuthority, cameraMode: view.cameraMode,
    viewRevision: view.viewRevision, selectedObjectId: view.selectedObjectId ?? null,
    ...(record(view.camera) ? { camera: view.camera } : {}),
  });
}

function makeEnvelope(type, payload = {}) {
  return { protocol: CAST_PROTOCOL, protocolVersion: CAST_PROTOCOL_VERSION, type, ...payload };
}

/**
 * Creates an outbound-only WSS client. It expects a separately deployed relay
 * implementing docs/QR_RELAY_SERVICE_CONTRACT.md. No relay server is included.
 */
export function parseQrRelayPairingFragment(hash = globalThis.location?.hash ?? "") {\n  const raw = String(hash).replace(/^#/, "");\n  const params = new URLSearchParams(raw);\n  const pairing = { relayUrl: params.get("relay"), room: params.get("room"), capability: params.get("cap"), worldId: params.get("world"), worldVersion: params.get("version") };\n  if (!pairing.relayUrl || !pairing.room || !pairing.capability || !pairing.worldId || !pairing.worldVersion) {\n    throw new TypeError("QR relay pairing fragment is incomplete.");\n  }\n  return freeze(pairing);\n}\n\nexport function createQrRelayTransport({
  relayUrl,
  WebSocketRoot = globalThis.WebSocket,
  cryptoRoot = globalThis.crypto,
  world,
  presenterId,
  receiverPageUrl,
  now = () => Date.now(),
  onState = () => {},
  onView = () => {},
  onError = () => {},
  onPairing = () => {},
  ttlMs = 5 * 60 * 1000,
} = {}) {
  const relay = validateRelayUrl(relayUrl);
  const pinnedWorld = validateWorld(world);
  if (typeof WebSocketRoot !== "function") throw new Error("WebSocket client API is unavailable.");
  if (!bounded(presenterId)) throw new TypeError("Presenter identity is required.");
  if (!bounded(receiverPageUrl, 2048)) throw new TypeError("HTTPS receiver page URL is required.");
  const receiverUrl = new URL(receiverPageUrl);
  if (receiverUrl.protocol !== "https:" || receiverUrl.username || receiverUrl.password || receiverUrl.hash) {
    throw new TypeError("TV receiver page must use HTTPS without embedded credentials.");
  }

  let socket = null;
  let state = "idle";
  let role = null;
  let roomId = null;
  let senderCapability = null;
  let receiverCapability = null;
  let pairedPresenterId = null;
  let expiresAt = 0;
  let lastRevision = -1;
  let latestView = null;
  let destroyed = false;
  let expiryTimer = null;

  const emitState = (next, detail = {}) => {
    state = next;
    try { onState(freeze({ state, role, roomId, expiresAt: expiresAt || null, ...detail })); } catch {}
  };
  const fail = (error) => { try { onError(error); } catch {} };
  const send = (message) => {
    if (!socket || socket.readyState !== 1) throw new Error("Relay connection is not open.");
    if (!record(message) || encodeSize(message) > CAST_MAX_MESSAGE_BYTES) throw new TypeError("Relay message exceeds the allowed size.");
    socket.send(JSON.stringify(message));
  };
  const clear = (reason) => {
    if (expiryTimer !== null) globalThis.clearTimeout?.(expiryTimer);
    expiryTimer = null;
    roomId = null; senderCapability = null; receiverCapability = null; pairedPresenterId = null; expiresAt = 0; lastRevision = -1;
    emitState("disconnected", { reason });
  };
  const openSocket = () => new Promise((resolve, reject) => {
    if (destroyed) return reject(new Error("Relay transport is destroyed."));
    const ws = new WebSocketRoot(relay.href);
    socket = ws;
    let settled = false;
    ws.addEventListener("open", () => {
      settled = true;
      emitState("relay-connected");
      resolve(ws);
    }, { once: true });
    ws.addEventListener("error", () => {
      const error = new Error("Hosted relay connection failed.");
      fail(error);
      if (!settled) reject(error);
    });
    ws.addEventListener("close", () => {
      if (!destroyed) clear("relay-closed");
    });
    ws.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(event.data);
        if (!record(message) || encodeSize(message) > CAST_MAX_MESSAGE_BYTES) throw new Error("Invalid relay message.");
        handleRelayMessage(message);
      } catch (error) { fail(error); }
    });
  });

  function handleRelayMessage(message) {
    if (message.type === "room.created" && role === "sender") {
      if (!bounded(message.roomId) || !bounded(message.senderCapability, 256)
        || !bounded(message.receiverCapability, 256) || !Number.isFinite(Date.parse(message.expiresAt))) {
        throw new Error("Relay returned an invalid room grant.");
      }
      roomId = message.roomId;
      senderCapability = message.senderCapability;
      receiverCapability = message.receiverCapability;
      expiresAt = Math.min(Date.parse(message.expiresAt), now() + ttlMs);
      if (expiresAt <= now()) throw new Error("Relay room grant has expired.");
      const joinUrl = new URL(receiverUrl.href);
      const pairingFragment = new URLSearchParams({ relay: relay.href, room: roomId, cap: receiverCapability, world: pinnedWorld.worldId, version: pinnedWorld.worldVersion });
      joinUrl.hash = pairingFragment.toString();
      const pairing = freeze({ roomId, joinUrl: joinUrl.href, expiresAt: new Date(expiresAt).toISOString() });
      emitState("pairing-ready");
      try { onPairing(pairing); } catch {}
      if (latestView) publishView(latestView).catch(fail);
      expiryTimer = globalThis.setTimeout?.(() => { try { disconnect("room-expired"); } catch {} }, Math.max(0, expiresAt - now()));
    } else if (message.type === "receiver.joined" && role === "sender") {
      if (message.roomId !== roomId) throw new Error("Receiver joined a different relay room.");
      emitState("paired");
      if (latestView) publishView(latestView).catch(fail);
    } else if (message.type === "room.joined" && role === "receiver") {
      if (message.roomId !== roomId || !bounded(message.presenterId)) throw new Error("Relay receiver binding is invalid.");
      pairedPresenterId = message.presenterId;
      emitState("paired");
    } else if (message.type === "world.snapshot" || message.type === "world.update") {
      if (role !== "receiver" || !pairedPresenterId || message.presenterId !== pairedPresenterId || message.roomId !== roomId || message.world?.worldId !== pinnedWorld.worldId
        || message.world?.worldVersion !== pinnedWorld.worldVersion || message.expiresAt <= now()) {
        throw new Error("Relay update is outside the receiver's bound room/world.");
      }
      if (message.type === "world.snapshot" && lastRevision !== -1) throw new Error("Duplicate relay snapshot.");
      if (message.type === "world.update" && lastRevision < 0) throw new Error("Relay update arrived before snapshot.");
      const view = validateView(message, pinnedWorld, pairedPresenterId);
      if (view.viewRevision <= lastRevision) throw new Error("Stale or replayed relay view revision.");
      lastRevision = view.viewRevision;
      try { onView(freeze({ ...view, messageType: message.type })); } catch {}
      emitState("receiving");
    } else if (message.type === "room.revoked" || message.type === "room.expired") {
      clear(message.type);
      try { socket?.close(1000, message.type); } catch {}
    } else if (message.type === "relay.error") {
      throw new Error(bounded(message.reason) ? message.reason : "Relay rejected request.");
    } else {
      throw new Error("Unknown relay message type.");
    }
  }

  async function createRoom() {
    if (role) throw new Error("A relay role is already active.");
    role = "sender";
    emitState("connecting");
    await openSocket();
    send(makeEnvelope("room.create", {
      world: pinnedWorld, presenterId, ttlMs: Math.min(ttlMs, 10 * 60 * 1000),
      requestedPermissions: ["world.read"],
    }));
    return freeze({ state, role });
  }
  async function joinRoom({ room, capability, worldId, worldVersion } = {}) {
    if (role) throw new Error("A relay role is already active.");
    if (!bounded(room) || !bounded(capability, 256) || worldId !== pinnedWorld.worldId || worldVersion !== pinnedWorld.worldVersion) {
      throw new TypeError("QR pairing data is invalid or does not match this canonical world.");
    }
    role = "receiver";
    roomId = room;
    receiverCapability = capability;
    emitState("connecting");
    await openSocket();
    send(makeEnvelope("room.join", {
      roomId, receiverCapability, world: pinnedWorld,
    }));
    return freeze({ state, role, roomId });
  }
  async function publishView(view) {
    const normalized = validateView({ ...view, world: pinnedWorld, presenterId }, pinnedWorld, presenterId);
    if (latestView && normalized.viewRevision < latestView.viewRevision) throw new Error("Stale relay view revision.");
    latestView = normalized;
    if (role !== "sender" || !roomId || !senderCapability || state !== "paired") return false;
    if (now() >= expiresAt) { disconnect("room-expired"); return false; }
    if (normalized.viewRevision <= lastRevision) return false;
    send(makeEnvelope(lastRevision < 0 ? "world.snapshot" : "world.update", {
      roomId, senderCapability, world: pinnedWorld, presenterId, ...normalized,
      expiresAt,
    }));
    lastRevision = normalized.viewRevision;
    return true;
  }
  function disconnect(reason = "user-disconnected") {
    if (socket && socket.readyState === 1) {
      try { send(makeEnvelope("room.leave", { roomId, senderCapability, receiverCapability, reason })); } catch {}
    }
    clear(reason);
    try { socket?.close(1000, "disconnect"); } catch {}
    socket = null; role = null;
  }
  function destroy() {
    if (destroyed) return;
    disconnect("destroyed");
    destroyed = true;
    emitState("destroyed");
  }
  function getSnapshot() {
    return freeze({ state, role, roomId, world: pinnedWorld, expiresAt: expiresAt || null, lastRevision });
  }
  return Object.freeze({ createRoom, joinRoom, publishView, disconnect, destroy, getSnapshot });
}
