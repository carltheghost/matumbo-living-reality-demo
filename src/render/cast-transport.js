/**
 * maTumbo Cast transport.
 *
 * Sender and receiver adapters use the platform-managed Google Cast channel.
 * This module never opens a socket, discovers LAN devices, or routes into a
 * private network. The Cast platform supplies the sender identity to the
 * receiver message bus; application sessions are bound to that identity,
 * receiver instance, nonce, and pinned canonical world version.
 *
 * The Cast platform session is the transport trust boundary. This protocol
 * does not claim independent end-to-end cryptographic authentication.
 */
export const CAST_NAMESPACE = "urn:x-cast:com.matumbo.lens.v1";
export const CAST_PROTOCOL = "matumbo.cast.transport";
export const CAST_PROTOCOL_VERSION = 1;
export const CAST_DEFAULT_TTL_MS = 5 * 60 * 1000;
export const CAST_MAX_MESSAGE_BYTES = 64 * 1024;
export const CAST_MAX_SENDERS = 4;

let senderSdkLoad = null;

/** Load the official Google Cast sender SDK on explicit user request. */
export function loadGoogleCastSenderSdk({
  documentRoot = globalThis.document,
  scope = globalThis,
} = {}) {
  if (scope.cast?.framework?.CastContext) return Promise.resolve(scope.cast);
  if (senderSdkLoad) return senderSdkLoad;
  if (!documentRoot?.createElement || !documentRoot?.head) {
    return Promise.reject(new Error("A browser document is required to load Google Cast."));
  }
  senderSdkLoad = new Promise((resolve, reject) => {
    const script = documentRoot.createElement("script");
    script.async = true;
    script.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    script.dataset.matumboCastSdk = "true";
    script.onload = () => {
      if (scope.cast?.framework?.CastContext) resolve(scope.cast);
      else reject(new Error("Google Cast sender SDK loaded without its framework API."));
    };
    script.onerror = () => {
      senderSdkLoad = null;
      reject(new Error("Google Cast sender SDK could not be loaded."));
    };
    documentRoot.head.append(script);
  });
  return senderSdkLoad;
}

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value, max = 256) => typeof value === "string" && value.length > 0 && value.length <= max;
const nowDefault = () => Date.now();
const randomId = (cryptoRoot = globalThis.crypto) => {
  if (typeof cryptoRoot?.randomUUID === "function") return cryptoRoot.randomUUID();
  if (typeof cryptoRoot?.getRandomValues !== "function") throw new Error("Secure randomness is unavailable.");
  const bytes = new Uint8Array(16);
  cryptoRoot.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

export function validateCastEnvelope(message, { maxBytes = CAST_MAX_MESSAGE_BYTES } = {}) {
  if (!record(message) || message.protocol !== CAST_PROTOCOL || message.protocolVersion !== CAST_PROTOCOL_VERSION) {
    throw new TypeError("Unsupported Cast message envelope.");
  }
  if (!text(message.type, 80) || bytes(message) > maxBytes) throw new TypeError("Invalid or oversized Cast message.");
  return message;
}

function envelope(type, payload = {}) {
  return { protocol: CAST_PROTOCOL, protocolVersion: CAST_PROTOCOL_VERSION, type, ...payload };
}

function validateWorld(world) {
  if (!record(world) || !text(world.worldId) || !text(world.worldVersion)) {
    throw new TypeError("A pinned canonical world identity and version are required.");
  }
  return Object.freeze({ worldId: world.worldId, worldVersion: world.worldVersion });
}

function validateView(view) {
  if (!record(view)) throw new TypeError("A view snapshot is required.");
  const world = validateWorld(view.world);
  if (!text(view.presenterId) || !["presenter", "receiver"].includes(view.cameraAuthority)
    || !["follow-presenter", "independent"].includes(view.cameraMode)) {
    throw new TypeError("Presenter and supported camera authority/mode are required.");
  }
  if ((view.cameraAuthority === "presenter") !== (view.cameraMode === "follow-presenter")) {
    throw new TypeError("Camera authority and camera mode must agree.");
  }
  if (!Number.isSafeInteger(view.viewRevision) || view.viewRevision < 0) {
    throw new TypeError("viewRevision must be a non-negative safe integer.");
  }
  if (view.selectedObjectId !== null && view.selectedObjectId !== undefined && !text(view.selectedObjectId)) {
    throw new TypeError("selectedObjectId must be a bounded string or null.");
  }
  if (view.camera !== undefined) {
    if (!record(view.camera) || !Array.isArray(view.camera.position) || view.camera.position.length !== 3
      || !Array.isArray(view.camera.target) || view.camera.target.length !== 3
      || [...view.camera.position, ...view.camera.target].some((n) => !Number.isFinite(n))) {
      throw new TypeError("Camera position and target must contain finite numeric coordinates.");
    }
  }
  return Object.freeze({
    world,
    presenterId: view.presenterId,
    cameraAuthority: view.cameraAuthority,
    cameraMode: view.cameraMode,
    viewRevision: view.viewRevision,
    selectedObjectId: view.selectedObjectId ?? null,
    ...(view.camera ? { camera: Object.freeze({
      position: Object.freeze([...view.camera.position]),
      target: Object.freeze([...view.camera.target]),
      ...(Number.isFinite(view.camera.fov) ? { fov: view.camera.fov } : {}),
    }) } : {}),
  });
}

function safeCall(callback, value) {
  try { callback?.(value); } catch { /* consumer callbacks cannot corrupt transport state */ }
}

/**
 * Google Cast sender adapter. Call start() directly from an explicit user
 * gesture. receiverApplicationId is a public Cast application identifier,
 * not a secret; it must be registered in the Cast developer console.
 */
export function createCastSender({
  castRoot = globalThis.cast,
  receiverApplicationId,
  world,
  presenterId,
  now = nowDefault,
  cryptoRoot = globalThis.crypto,
  ttlMs = CAST_DEFAULT_TTL_MS,
  onState = () => {},
  onError = () => {},
} = {}) {
  const pinnedWorld = validateWorld(world);
  if (!text(presenterId)) throw new TypeError("presenterId is required.");
  if (!text(receiverApplicationId, 128)) throw new TypeError("A registered Cast receiver application ID is required.");
  if (!castRoot?.framework?.CastContext || !castRoot?.framework?.SessionState) {
    throw new Error("Google Cast sender SDK is unavailable.");
  }

  const framework = castRoot.framework;
  const context = framework.CastContext.getInstance();
  let session = null;
  let state = "idle";
  let sessionId = null;
  let receiverId = null;
  let challenge = null;
  let latestView = null;
  let lastSentRevision = -1;
  let expiry = 0;
  let expiryTimer = null;
  let destroyed = false;
  let messageListener = null;
  let stateListener = null;

  const setState = (next, detail = {}) => {
    state = next;
    safeCall(onState, Object.freeze({ state, sessionId, receiverId, ...detail }));
  };
  const send = (message) => {
    if (!session) throw new Error("No active Cast session.");
    validateCastEnvelope(message);
    return Promise.resolve(session.sendMessage(CAST_NAMESPACE, message));
  };
  const cleanupSession = (reason) => {
    if (session && messageListener) session.removeMessageListener?.(CAST_NAMESPACE, messageListener);
    session = null; messageListener = null; sessionId = null; receiverId = null;
    if (expiryTimer !== null) globalThis.clearTimeout?.(expiryTimer);
    expiryTimer = null;
    challenge = null; lastSentRevision = -1; expiry = 0;
    setState("disconnected", { reason });
  };
  const handleMessage = async (_namespace, raw) => {
    try {
      const message = validateCastEnvelope(typeof raw === "string" ? JSON.parse(raw) : raw);
      if (message.type === "receiver.challenge") {
        if (!session || !text(message.receiverId) || !text(message.challengeId) || !text(message.nonce)) {
          throw new Error("Malformed receiver challenge.");
        }
        if (!Number.isFinite(Date.parse(message.expiresAt)) || Date.parse(message.expiresAt) <= now()) {
          throw new Error("Receiver challenge has expired.");
        }
        receiverId = message.receiverId;
        challenge = Object.freeze({ challengeId: message.challengeId, nonce: message.nonce, receiverId });
        sessionId = randomId(cryptoRoot);
        expiry = Math.min(Date.parse(message.expiresAt), now() + ttlMs);
        await send(envelope("sender.handshake", {
          sessionId, receiverId, challengeId: challenge.challengeId, nonce: challenge.nonce,
          world: pinnedWorld, presenterId, permissions: ["world.read"], expiresAt: new Date(expiry).toISOString(),
        }));
        setState("handshaking");
      } else if (message.type === "session.accepted") {
        if (!sessionId || message.sessionId !== sessionId || message.receiverId !== receiverId
          || message.world?.worldId !== pinnedWorld.worldId || message.world?.worldVersion !== pinnedWorld.worldVersion) {
          throw new Error("Receiver acceptance does not match the pinned session.");
        }
        const acceptedExpiry = Date.parse(message.expiresAt);
        if (!Number.isFinite(acceptedExpiry) || acceptedExpiry <= now()) throw new Error("Accepted session is already expired.");
        if (!Array.isArray(message.permissions) || message.permissions.length !== 1 || message.permissions[0] !== "world.read") {
          throw new Error("Receiver acceptance did not preserve read-only permissions.");
        }
        expiry = Math.min(expiry, acceptedExpiry);
        if (expiryTimer !== null) globalThis.clearTimeout?.(expiryTimer);
        expiryTimer = globalThis.setTimeout?.(() => { if (state === "ready" && now() >= expiry) cleanupSession("session-expired"); }, Math.max(0, expiry - now()));
        setState("ready", { permissions: message.permissions });
        if (latestView) await publishView(latestView, { force: true });
      } else if (message.type === "session.rejected") {
        cleanupSession(message.reason || "receiver-rejected");
      }
    } catch (error) { safeCall(onError, error); }
  };
  const attachSession = (nextSession) => {
    if (session && messageListener) session.removeMessageListener?.(CAST_NAMESPACE, messageListener);
    session = nextSession;
    if (expiryTimer !== null) globalThis.clearTimeout?.(expiryTimer);
    expiryTimer = null;
    sessionId = null; receiverId = null; challenge = null; lastSentRevision = -1; expiry = 0;
    if (!session) { cleanupSession("cast-session-ended"); return; }
    messageListener = handleMessage;
    session.addMessageListener(CAST_NAMESPACE, messageListener);
    setState("connecting");
    send(envelope("sender.hello", { world: pinnedWorld, presenterId })).catch(onError);
  };
  const onCastState = (event) => {
    const next = context.getCurrentSession?.() ?? null;
    if (next) {
      if (next !== session) attachSession(next);
    } else if (session) cleanupSession(event?.sessionState || "cast-session-ended");
  };

  context.setOptions({
    receiverApplicationId,
    autoJoinPolicy: framework.AutoJoinPolicy?.ORIGIN_SCOPED ?? "origin_scoped",
  });
  stateListener = onCastState;
  context.addEventListener?.(framework.CastContextEventType?.SESSION_STATE_CHANGED || "sessionstatechanged", stateListener);

  async function start() {
    if (destroyed) throw new Error("Cast sender has been destroyed.");
    if (typeof context.requestSession !== "function") throw new Error("Cast sender cannot request a session.");
    await context.requestSession();
    const current = context.getCurrentSession?.();
    if (current && current !== session) attachSession(current);
    return snapshot();
  }
  async function publishView(view, { force = false } = {}) {
    const normalized = validateView({ ...view, world: pinnedWorld, presenterId });
    if (normalized.world.worldId !== pinnedWorld.worldId || normalized.world.worldVersion !== pinnedWorld.worldVersion) {
      throw new Error("View belongs to a different canonical world version.");
    }
    if (latestView && normalized.viewRevision < latestView.viewRevision) throw new Error("Stale view revision.");
    latestView = normalized;
    if (state === "ready" && now() >= expiry) { cleanupSession("session-expired"); return false; }
    if (state !== "ready" || !session) return false;
    if (!force && normalized.viewRevision <= lastSentRevision) return false;
    await send(envelope(lastSentRevision < 0 ? "world.snapshot" : "world.update", {
      sessionId, receiverId, ...normalized,
    }));
    lastSentRevision = normalized.viewRevision;
    return true;
  }
  async function stop() {
    if (session && sessionId) {
      try { await send(envelope("session.disconnect", { sessionId, receiverId, reason: "sender-stopped" })); } catch {}
    }
    const old = session;
    cleanupSession("sender-stopped");
    try { old?.endSession?.(true); } catch {}
  }
  function snapshot() {
    return Object.freeze({ state, sessionId, receiverId, world: pinnedWorld, expiresAt: expiry || null, lastSentRevision });
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (stateListener) context.removeEventListener?.(framework.CastContextEventType?.SESSION_STATE_CHANGED || "sessionstatechanged", stateListener);
    if (session && messageListener) session.removeMessageListener?.(CAST_NAMESPACE, messageListener);
    if (expiryTimer !== null) globalThis.clearTimeout?.(expiryTimer);
    expiryTimer = null;
    session = null; messageListener = null; stateListener = null;
    setState("destroyed");
  }
  return Object.freeze({ start, publishView, stop, destroy, getSnapshot: snapshot });
}

/**
 * Google Cast Web Receiver adapter. The receiver never opens a socket: all
 * messages arrive on the Cast framework's selected namespace message bus.
 */
export function createCastReceiver({
  receiverRoot = globalThis.cast,
  cryptoRoot = globalThis.crypto,
  now = nowDefault,
  ttlMs = CAST_DEFAULT_TTL_MS,
  onView = () => {},
  onState = () => {},
  onError = () => {},
} = {}) {
  const receiverFramework = receiverRoot?.framework;
  if (!receiverFramework?.CastReceiverContext || !receiverFramework?.CastMessageBus?.MessageType) {
    throw new Error("Google Cast receiver SDK is unavailable.");
  }
  const context = receiverFramework.CastReceiverContext.getInstance();
  const bus = context.getCastMessageBus(CAST_NAMESPACE, receiverFramework.CastMessageBus.MessageType.JSON);
  const receiverId = randomId(cryptoRoot);
  const consumedChallenges = new Set();
  const sessions = new Map();
  let started = false;
  const timers = new Map();
  const senderDisconnectedEvent = receiverFramework.system?.EventType?.SENDER_DISCONNECTED || "senderdisconnected";

  const send = (senderId, message) => {
    validateCastEnvelope(message);
    bus.send(senderId, message);
  };
  const reject = (senderId, reason) => send(senderId, envelope("session.rejected", { reason }));
  const revoke = (senderId, reason) => {
    const active = sessions.get(senderId);
    if (!active) return;
    active.revoked = true;
    sessions.delete(senderId);
    const timer = timers.get(senderId);
    if (timer !== undefined) globalThis.clearTimeout?.(timer);
    timers.delete(senderId);
    safeCall(onState, Object.freeze({ state: "revoked", reason, sessionId: active.sessionId || null, senderId, receiverId }));
  };
  const onMessage = (event) => {
    const senderId = event?.senderId;
    try {
      if (!text(senderId, 256)) throw new Error("Cast platform sender identity is missing.");
      const message = validateCastEnvelope(typeof event.data === "string" ? JSON.parse(event.data) : event.data);
      if (message.type === "sender.hello") {
        const world = validateWorld(message.world);
        if (!text(message.presenterId)) throw new Error("Presenter identity is missing.");
        const challengeId = randomId(cryptoRoot);
        const nonce = randomId(cryptoRoot);
        const expiresAt = new Date(now() + Math.min(ttlMs, 60_000)).toISOString();
        const challengeExpiry = Date.parse(expiresAt);
        const key = senderId;
        const previous = sessions.get(key);
        if (!previous && sessions.size >= CAST_MAX_SENDERS) throw new Error("Receiver sender capacity is full.");
        if (previous) revoke(key, "replaced-by-fresh-handshake");
        sessions.set(key, { phase: "challenge", challengeId, nonce, world, presenterId: message.presenterId, expiresAt: challengeExpiry });
        timers.set(key, globalThis.setTimeout?.(() => revoke(key, "challenge-expired"), Math.max(0, challengeExpiry - now())));
        send(senderId, envelope("receiver.challenge", { receiverId, challengeId, nonce, issuedAt: new Date(now()).toISOString(), expiresAt }));
      } else if (message.type === "sender.handshake") {
        const pending = sessions.get(senderId);
        if (!pending || pending.phase !== "challenge" || pending.revoked) throw new Error("No pending receiver-bound challenge.");
        if (pending.expiresAt <= now()) throw new Error("Handshake challenge expired.");
        if (message.receiverId !== receiverId || message.challengeId !== pending.challengeId || message.nonce !== pending.nonce) {
          throw new Error("Receiver binding or one-time challenge mismatch.");
        }
        if (consumedChallenges.has(pending.challengeId)) throw new Error("Handshake challenge replay rejected.");
        if (message.world?.worldId !== pending.world.worldId || message.world?.worldVersion !== pending.world.worldVersion
          || message.presenterId !== pending.presenterId) throw new Error("Pinned world or presenter mismatch.");
        if (!Array.isArray(message.permissions) || message.permissions.length !== 1 || message.permissions[0] !== "world.read") {
          throw new Error("Receiver accepts read-only permission only.");
        }
        const expiresAt = Math.min(Number(Date.parse(message.expiresAt)), now() + ttlMs);
        if (!Number.isFinite(expiresAt) || expiresAt <= now()) throw new Error("Session expiry is invalid.");
        consumedChallenges.add(pending.challengeId);
        if (consumedChallenges.size > 2048) consumedChallenges.delete(consumedChallenges.values().next().value);
        const accepted = {
          phase: "ready", sessionId: message.sessionId, receiverId, senderId, world: pending.world,
          presenterId: pending.presenterId, permissions: ["world.read"], expiresAt, lastRevision: -1, revoked: false,
        };
        if (!text(accepted.sessionId, 128)) throw new Error("Session identity is invalid.");
        sessions.set(senderId, accepted);
        const oldTimer = timers.get(senderId);
        if (oldTimer !== undefined) globalThis.clearTimeout?.(oldTimer);
        timers.set(senderId, globalThis.setTimeout?.(() => revoke(senderId, "session-expired"), Math.max(0, expiresAt - now())));
        send(senderId, envelope("session.accepted", {
          sessionId: accepted.sessionId, receiverId, world: accepted.world,
          permissions: accepted.permissions, expiresAt: new Date(expiresAt).toISOString(),
        }));
        safeCall(onState, Object.freeze({ state: "ready", sessionId: accepted.sessionId, senderId, receiverId }));
      } else if (message.type === "world.snapshot" || message.type === "world.update") {
        const active = sessions.get(senderId);
        if (active?.phase === "ready" && active.expiresAt <= now()) revoke(senderId, "session-expired");
        if (!active || active.phase !== "ready" || active.revoked || active.expiresAt <= now()) {
          throw new Error("Session is absent, expired or revoked.");
        }
        if (message.sessionId !== active.sessionId || message.receiverId !== receiverId
          || message.world?.worldId !== active.world.worldId || message.world?.worldVersion !== active.world.worldVersion
          || message.presenterId !== active.presenterId) throw new Error("Message escaped its bound session or world.");
        const view = validateView(message);
        if (view.viewRevision <= active.lastRevision) throw new Error("Stale or replayed view revision.");
        if (message.type === "world.snapshot" && active.lastRevision !== -1) throw new Error("A second initial snapshot is not allowed.");
        if (message.type === "world.update" && active.lastRevision === -1) throw new Error("An update cannot precede the initial snapshot.");
        active.lastRevision = view.viewRevision;
        safeCall(onView, Object.freeze({ ...view, sessionId: active.sessionId, receiverId, senderId, messageType: message.type }));
      } else if (message.type === "session.disconnect") {
        const active = sessions.get(senderId);
        if (active && message.sessionId === active.sessionId && message.receiverId === receiverId) revoke(senderId, "sender-stopped");
      } else {
        throw new Error("Unknown Cast message type.");
      }
    } catch (error) {
      safeCall(onError, error);
      if (text(senderId, 256)) {
        try { reject(senderId, error.message || "invalid-message"); } catch {}
      }
    }
  };
  const onSenderDisconnected = (event) => revoke(event?.senderId, "sender-disconnected");
  function start() {
    if (started) return snapshot();
    bus.onMessage = onMessage;
    context.addEventListener?.(senderDisconnectedEvent, onSenderDisconnected);
    context.start();
    started = true;
    safeCall(onState, Object.freeze({ state: "receiver-ready", receiverId }));
    return snapshot();
  }
  function stop() {
    if (!started) return;
    bus.onMessage = null;
    context.removeEventListener?.(senderDisconnectedEvent, onSenderDisconnected);
    context.stop?.();
    for (const senderId of [...sessions.keys()]) revoke(senderId, "receiver-stopped");
    sessions.clear();
    for (const timer of timers.values()) globalThis.clearTimeout?.(timer);
    timers.clear();
    started = false;
    safeCall(onState, Object.freeze({ state: "receiver-stopped", receiverId }));
  }
  function snapshot() {
    return Object.freeze({
      state: started ? "receiver-ready" : "idle", receiverId,
      activeSessions: [...sessions.values()].filter((session) => session.phase === "ready" && !session.revoked).length,
    });
  }
  return Object.freeze({ start, stop, getSnapshot: snapshot });
}
