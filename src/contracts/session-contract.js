/**
 * SessionContract v1 — authorization boundary for multi-endpoint presentation.
 *
 * This module owns only ephemeral session grants and replay fences. It is not
 * a transport, discovery service, world store, renderer, or settlement system.
 * Pairing material and CryptoKeys remain inside this instance's memory.
 */
export const SESSION_CONTRACT_VERSION = 1;
export const SESSION_CONTRACT_SOURCE = "matumbo.session-contract";
export const SESSION_CONTRACT_TTL_MAX_MS = 15 * 60 * 1000;
export const SESSION_HANDSHAKE_TTL_MS = 30 * 1000;

export const SESSION_PERMISSION_KEYS = Object.freeze([
  "view",
  "controlView",
  "independentView",
  "select",
  "inspect",
  "editWorld",
  "executeMission",
]);

const ROLE_DEFAULTS = Object.freeze({
  owner: Object.freeze({
    view: true, controlView: true, independentView: true,
    select: true, inspect: true, editWorld: false, executeMission: false,
  }),
  presenter: Object.freeze({
    view: true, controlView: false, independentView: false,
    select: false, inspect: true, editWorld: false, executeMission: false,
  }),
  viewer: Object.freeze({
    view: true, controlView: false, independentView: true,
    select: false, inspect: false, editWorld: false, executeMission: false,
  }),
});

const ROLE_CEILINGS = Object.freeze({
  owner: Object.freeze({
    view: true, controlView: true, independentView: true,
    select: true, inspect: true, editWorld: false, executeMission: false,
  }),
  presenter: Object.freeze({
    view: true, controlView: true, independentView: true,
    select: true, inspect: true, editWorld: false, executeMission: false,
  }),
  viewer: Object.freeze({
    view: true, controlView: false, independentView: true,
    select: true, inspect: true, editWorld: false, executeMission: false,
  }),
});

const COMMAND_PERMISSION = Object.freeze({
  "view.snapshot": "view",
  "view.update": "controlView",
  "view.select": "select",
  "view.inspect": "inspect",
  "world.edit": "editWorld",
  "mission.execute": "executeMission",
});

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ENDPOINTS = new Set(["google-cast", "presentation-api", "webxr", "projector", "test"]);
const ROLES = new Set(Object.keys(ROLE_DEFAULTS));

function record(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(label + " must be an object");
  }
  return value;
}

function identifier(value, label) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    throw new TypeError(label + " must be a bounded identifier");
  }
  return value;
}

function opaqueIdentifier(value, label) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(value)) {
    throw new TypeError(label + " must be a bounded opaque identifier");
  }
  return value;
}

function timestamp(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(label + " must be a non-negative safe integer");
  return value;
}

function freeze(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  }
  return value;
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}

function encodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{40,128}$/.test(value)) {
    throw new TypeError("Pairing material is malformed");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = globalThis.atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function normalizeBinding(binding, endpoint) {
  record(binding, "binding");
  if (binding.method === "cast-platform") {
    if (binding.assurance !== "platform-session" || "relayAudience" in binding) {
      throw new TypeError("Cast binding must use platform-session assurance without a relay audience");
    }
    if (endpoint !== "google-cast") throw new TypeError("Cast binding requires google-cast endpoint");
    return freeze({ method: "cast-platform", assurance: "platform-session" });
  }
  if (binding.method === "qr-relay") {
    if (binding.assurance !== "ephemeral-key-possession" || endpoint !== "projector" && endpoint !== "presentation-api") {
      throw new TypeError("QR relay binding requires an eligible browser endpoint and ephemeral-key-possession assurance");
    }
    identifier(binding.relayAudience, "binding.relayAudience");
    return freeze({ method: "qr-relay", assurance: "ephemeral-key-possession", relayAudience: binding.relayAudience });
  }
  throw new TypeError("Unsupported session binding method");
}

function normalizePermissions(role, requested = {}) {
  if (!ROLES.has(role)) throw new TypeError("Unsupported session role");
  record(requested, "permissions");
  const permissions = { ...ROLE_DEFAULTS[role] };
  for (const [key, value] of Object.entries(requested)) {
    if (!SESSION_PERMISSION_KEYS.includes(key) || typeof value !== "boolean") {
      throw new TypeError("Unknown or invalid permission: " + key);
    }
    if (value && !ROLE_CEILINGS[role][key]) {
      throw new TypeError("Role cannot be granted permission: " + key);
    }
    permissions[key] = value;
  }
  // SessionContract v1 never grants canonical mutation or mission execution.
  if (permissions.editWorld || permissions.executeMission) {
    throw new TypeError("Canonical edits and mission execution require a separate authorization system");
  }
  return freeze(permissions);
}

function publicSession(input) {
  return freeze({
    schema: SESSION_CONTRACT_SOURCE + "/" + SESSION_CONTRACT_VERSION,
    version: SESSION_CONTRACT_VERSION,
    sessionId: input.sessionId,
    worldId: input.worldId,
    worldVersion: input.worldVersion,
    ownerId: input.ownerId,
    receiverId: input.receiverId,
    endpoint: input.endpoint,
    binding: input.binding,
    role: input.role,
    permissions: input.permissions,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
    protocolVersion: input.protocolVersion,
  });
}

function challengePayload(challenge) {
  return canonical({
    schema: "matumbo.session-handshake/1",
    sessionId: challenge.sessionId,
    worldId: challenge.worldId,
    worldVersion: challenge.worldVersion,
    ownerId: challenge.ownerId,
    receiverId: challenge.receiverId,
    endpoint: challenge.endpoint,
    binding: challenge.binding,
    role: challenge.role,
    permissions: challenge.permissions,
    sessionIssuedAt: challenge.sessionIssuedAt,
    sessionExpiresAt: challenge.sessionExpiresAt,
    protocolVersion: challenge.protocolVersion,
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    issuedAt: challenge.issuedAt,
    expiresAt: challenge.expiresAt,
  });
}

function proofPayload(challenge, endpointRole) {
  return challengePayload(challenge) + "|endpointRole=" + endpointRole;
}

function commandPayload(command) {
  return canonical({
    sessionId: command.sessionId,
    receiverId: command.receiverId,
    worldId: command.worldId,
    worldVersion: command.worldVersion,
    commandId: command.commandId,
    sequence: command.sequence,
    action: command.action,
    payload: command.payload ?? null,
  });
}

function revocationPayload(notice) {
  return canonical({
    schema: notice.schema,
    sessionId: notice.sessionId,
    receiverId: notice.receiverId,
    worldId: notice.worldId,
    worldVersion: notice.worldVersion,
    reason: notice.reason,
    issuedAt: notice.issuedAt,
    noticeId: notice.noticeId,
  });
}

function requireCrypto(cryptoProvider) {
  if (!cryptoProvider?.subtle?.importKey || !cryptoProvider?.subtle?.sign
      || !cryptoProvider?.subtle?.verify || !cryptoProvider?.getRandomValues) {
    throw new Error("Web Crypto is required; session authentication fails closed");
  }
  return cryptoProvider;
}

/**
 * Create an endpoint-local contract instance. Use endpointRole="owner" to
 * issue grants or endpointRole="receiver" to import one. The caller must
 * transfer the one-time pairingSecret only through a platform-authenticated
 * pairing channel; this module never transports or persists it.
 */
export function createSessionContract({
  endpointRole,
  identity,
  cryptoProvider = globalThis.crypto,
  now = () => Date.now(),
  maxTtlMs = SESSION_CONTRACT_TTL_MAX_MS,
} = {}) {
  if (endpointRole !== "owner" && endpointRole !== "receiver") {
    throw new TypeError("endpointRole must be owner or receiver");
  }
  identifier(identity, "identity");
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (!Number.isSafeInteger(maxTtlMs) || maxTtlMs < 1000 || maxTtlMs > SESSION_CONTRACT_TTL_MAX_MS) {
    throw new TypeError("maxTtlMs is outside the v1 bound");
  }
  const crypto = requireCrypto(cryptoProvider);
  const sessions = new Map();

  async function importHmacKey(secret) {
    return crypto.subtle.importKey("raw", decodeBytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  }

  function requireLocalSession(sessionId) {
    opaqueIdentifier(sessionId, "sessionId");
    const state = sessions.get(sessionId);
    if (!state) throw new Error("SESSION_UNKNOWN");
    if (state.revoked) throw new Error("SESSION_REVOKED");
    if (now() >= state.publicSession.expiresAt) {
      state.key = null;
      state.handshakeComplete = false;
      state.commandIds.clear();
      throw new Error("SESSION_EXPIRED");
    }
    return state;
  }

  function validateChallenge(state, challenge) {
    record(challenge, "challenge");
    const session = state.publicSession;
    if (challenge.schema !== "matumbo.session-handshake/1"
        || challenge.sessionId !== session.sessionId
        || challenge.worldId !== session.worldId
        || challenge.worldVersion !== session.worldVersion
        || challenge.ownerId !== session.ownerId
        || challenge.receiverId !== session.receiverId
        || challenge.endpoint !== session.endpoint
        || canonical(challenge.binding) !== canonical(session.binding)
        || challenge.role !== session.role
        || canonical(challenge.permissions) !== canonical(session.permissions)
        || challenge.sessionIssuedAt !== session.issuedAt
        || challenge.sessionExpiresAt !== session.expiresAt
        || challenge.protocolVersion !== session.protocolVersion) {
      throw new Error("HANDSHAKE_BINDING_MISMATCH");
    }
    opaqueIdentifier(challenge.challengeId, "challengeId");
    opaqueIdentifier(challenge.nonce, "nonce");
    timestamp(challenge.issuedAt, "challenge.issuedAt");
    timestamp(challenge.expiresAt, "challenge.expiresAt");
    if (challenge.expiresAt <= now() || challenge.expiresAt > session.expiresAt
        || challenge.issuedAt > now() || challenge.expiresAt - challenge.issuedAt > SESSION_HANDSHAKE_TTL_MS) {
      throw new Error("HANDSHAKE_CHALLENGE_EXPIRED_OR_INVALID");
    }
    if (state.challenge && state.challenge.challengeId !== challenge.challengeId) {
      throw new Error("HANDSHAKE_CHALLENGE_REPLACED");
    }
    state.challenge = freeze({ ...challenge });
    return state.challenge;
  }

  async function createHandshakeProof(sessionId, challenge) {
    const state = requireLocalSession(sessionId);
    if (state.localProofCreated) throw new Error("HANDSHAKE_LOCAL_PROOF_REPLAY_REJECTED");
    const bound = validateChallenge(state, challenge);
    const signature = await crypto.subtle.sign("HMAC", state.key, new TextEncoder().encode(proofPayload(bound, endpointRole)));
    state.localProofCreated = true;
    return freeze({
      schema: "matumbo.session-proof/1",
      sessionId,
      challengeId: bound.challengeId,
      endpointRole,
      proof: encodeBytes(new Uint8Array(signature)),
    });
  }

  async function verifyHandshakeProof(sessionId, challenge, proof) {
    const state = requireLocalSession(sessionId);
    if (state.peerProofVerified) throw new Error("HANDSHAKE_PEER_PROOF_REPLAY_REJECTED");
    const bound = validateChallenge(state, challenge);
    record(proof, "proof");
    const peerRole = endpointRole === "owner" ? "receiver" : "owner";
    if (proof.schema !== "matumbo.session-proof/1"
        || proof.sessionId !== sessionId
        || proof.challengeId !== bound.challengeId
        || proof.endpointRole !== peerRole) {
      throw new Error("HANDSHAKE_PEER_MISMATCH");
    }
    let bytes;
    try { bytes = decodeBytes(proof.proof); } catch { throw new Error("HANDSHAKE_PROOF_INVALID"); }
    const valid = await crypto.subtle.verify(
      "HMAC", state.key, bytes,
      new TextEncoder().encode(proofPayload(bound, peerRole)),
    );
    if (!valid) throw new Error("HANDSHAKE_PROOF_INVALID");
    state.peerProofVerified = true;
    // The receiver can render after verifying the owner's proof. The owner
    // waits for the receiver's authenticated acknowledgement of that proof.
    state.handshakeComplete = endpointRole === "receiver" && state.localProofCreated && state.peerProofVerified;
    return freeze({ authenticated: true, handshakeComplete: state.handshakeComplete });
  }

  async function createHandshakeAcknowledgment(sessionId, challenge) {
    if (endpointRole !== "receiver") throw new Error("Only the receiver endpoint acknowledges the owner proof");
    const state = requireLocalSession(sessionId);
    if (state.peerAcknowledgmentCreated) throw new Error("HANDSHAKE_ACK_REPLAY_REJECTED");
    const bound = validateChallenge(state, challenge);
    if (!state.localProofCreated || !state.peerProofVerified) throw new Error("HANDSHAKE_PROOFS_REQUIRED");
    const signature = await crypto.subtle.sign(
      "HMAC", state.key, new TextEncoder().encode(proofPayload(bound, "receiver-ack")),
    );
    state.peerAcknowledgmentCreated = true;
    state.handshakeComplete = true;
    return freeze({
      schema: "matumbo.session-ack/1",
      sessionId,
      challengeId: bound.challengeId,
      endpointRole: "receiver-ack",
      proof: encodeBytes(new Uint8Array(signature)),
    });
  }

  async function verifyHandshakeAcknowledgment(sessionId, challenge, acknowledgment) {
    if (endpointRole !== "owner") throw new Error("Only the owner endpoint verifies the receiver acknowledgement");
    const state = requireLocalSession(sessionId);
    if (state.handshakeComplete || state.peerAcknowledgmentVerified) throw new Error("HANDSHAKE_ACK_REPLAY_REJECTED");
    const bound = validateChallenge(state, challenge);
    if (!state.localProofCreated || !state.peerProofVerified) throw new Error("HANDSHAKE_PROOFS_REQUIRED");
    record(acknowledgment, "acknowledgment");
    if (acknowledgment.schema !== "matumbo.session-ack/1"
        || acknowledgment.sessionId !== sessionId
        || acknowledgment.challengeId !== bound.challengeId
        || acknowledgment.endpointRole !== "receiver-ack") {
      throw new Error("HANDSHAKE_ACKNOWLEDGMENT_MISMATCH");
    }
    let signature;
    try { signature = decodeBytes(acknowledgment.proof); } catch { throw new Error("HANDSHAKE_ACKNOWLEDGMENT_INVALID"); }
    const valid = await crypto.subtle.verify(
      "HMAC", state.key, signature,
      new TextEncoder().encode(proofPayload(bound, "receiver-ack")),
    );
    if (!valid) throw new Error("HANDSHAKE_ACKNOWLEDGMENT_INVALID");
    state.peerAcknowledgmentVerified = true;
    state.handshakeComplete = true;
    return freeze({ authenticated: true, handshakeComplete: true });
  }

  function issueSession({
    worldId, worldVersion, receiverId, endpoint = "google-cast",
    binding, role = "viewer", permissions = {}, ttlMs = maxTtlMs,
  } = {}) {
    if (endpointRole !== "owner") throw new Error("Only the owner endpoint can issue a session");
    identifier(worldId, "worldId");
    identifier(worldVersion, "worldVersion");
    identifier(receiverId, "receiverId");
    if (receiverId === identity) throw new TypeError("Receiver identity must differ from owner identity");
    if (!ENDPOINTS.has(endpoint)) throw new TypeError("Unsupported presentation endpoint");
    const normalizedBinding = normalizeBinding(binding, endpoint);
    if (!ROLES.has(role) || role === "owner") throw new TypeError("A receiver cannot be issued the owner role");
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > maxTtlMs) throw new TypeError("ttlMs is outside the configured bound");
    const issuedAt = timestamp(now(), "now()");
    const expiresAt = issuedAt + ttlMs;
    const sessionId = encodeBytes(crypto.getRandomValues(new Uint8Array(24)));
    const secretBytes = crypto.getRandomValues(new Uint8Array(32));
    const pairingSecret = encodeBytes(secretBytes);
    const session = publicSession({
      sessionId, worldId, worldVersion, ownerId: identity, receiverId, endpoint,
      binding: normalizedBinding,
      role, permissions: normalizePermissions(role, permissions),
      issuedAt, expiresAt, protocolVersion: SESSION_CONTRACT_VERSION,
    });
    return importHmacKey(pairingSecret).then((key) => {
      sessions.set(sessionId, {
        publicSession: session, key, revoked: false, challenge: null,
        localProofCreated: false, peerProofVerified: false, handshakeComplete: false,
        lastSequence: 0, outgoingSequence: 0, commandIds: new Map(), revocationIds: new Set(),
        commandCreationQueue: Promise.resolve(), commandAuthorizationQueue: Promise.resolve(),
      });
      return freeze({ session, pairingSecret, secretTransport: "platform-authenticated-one-time-channel" });
    });
  }

  async function acceptSession({ session, pairingSecret } = {}) {
    if (endpointRole !== "receiver") throw new Error("Only a receiver endpoint can accept a session");
    record(session, "session");
    if (session.schema !== SESSION_CONTRACT_SOURCE + "/" + SESSION_CONTRACT_VERSION
        || session.version !== SESSION_CONTRACT_VERSION
        || session.protocolVersion !== SESSION_CONTRACT_VERSION) throw new Error("SESSION_VERSION_UNSUPPORTED");
    opaqueIdentifier(session.sessionId, "session.sessionId");
    identifier(session.worldId, "session.worldId");
    identifier(session.worldVersion, "session.worldVersion");
    identifier(session.ownerId, "session.ownerId");
    identifier(session.receiverId, "session.receiverId");
    if (session.receiverId !== identity) throw new Error("SESSION_RECEIVER_MISMATCH");
    if (session.ownerId === identity) throw new Error("SESSION_OWNER_RECEIVER_COLLISION");
    if (!ENDPOINTS.has(session.endpoint) || !ROLES.has(session.role) || session.role === "owner") {
      throw new Error("SESSION_METADATA_INVALID");
    }
    const normalizedBinding = normalizeBinding(session.binding, session.endpoint);
    timestamp(session.issuedAt, "session.issuedAt");
    timestamp(session.expiresAt, "session.expiresAt");
    if (session.issuedAt > now() || session.expiresAt <= now()
        || session.expiresAt <= session.issuedAt
        || session.expiresAt - session.issuedAt > maxTtlMs) throw new Error("SESSION_EXPIRED_OR_INVALID");
    const permissions = normalizePermissions(session.role, session.permissions);
    const normalized = publicSession({ ...session, binding: normalizedBinding, permissions });
    const key = await importHmacKey(pairingSecret);
    if (sessions.has(session.sessionId)) throw new Error("SESSION_ALREADY_IMPORTED");
    sessions.set(session.sessionId, {
      publicSession: normalized, key, revoked: false, challenge: null,
      localProofCreated: false, peerProofVerified: false, handshakeComplete: false,
      lastSequence: 0, outgoingSequence: 0, commandIds: new Map(), revocationIds: new Set(),
      commandCreationQueue: Promise.resolve(), commandAuthorizationQueue: Promise.resolve(),
    });
    return normalized;
  }

  function createHandshakeChallenge(sessionId) {
    if (endpointRole !== "owner") throw new Error("Only the owner endpoint creates the handshake challenge");
    const state = requireLocalSession(sessionId);
    if (state.handshakeComplete || state.localProofCreated || state.peerProofVerified) {
      throw new Error("HANDSHAKE_ALREADY_STARTED_OR_COMPLETED");
    }
    const issuedAt = timestamp(now(), "now()");
    const expiresAt = Math.min(state.publicSession.expiresAt, issuedAt + SESSION_HANDSHAKE_TTL_MS);
    const challenge = freeze({
      schema: "matumbo.session-handshake/1",
      sessionId,
      worldId: state.publicSession.worldId,
      worldVersion: state.publicSession.worldVersion,
      ownerId: state.publicSession.ownerId,
      receiverId: state.publicSession.receiverId,
      endpoint: state.publicSession.endpoint,
      binding: state.publicSession.binding,
      role: state.publicSession.role,
      permissions: state.publicSession.permissions,
      sessionIssuedAt: state.publicSession.issuedAt,
      sessionExpiresAt: state.publicSession.expiresAt,
      protocolVersion: state.publicSession.protocolVersion,
      challengeId: encodeBytes(crypto.getRandomValues(new Uint8Array(16))),
      nonce: encodeBytes(crypto.getRandomValues(new Uint8Array(24))),
      issuedAt,
      expiresAt,
    });
    state.challenge = challenge;
    return challenge;
  }

  function createCommand(sessionId, options = {}) {
    if (endpointRole !== "owner") throw new Error("Only the owner endpoint creates presentation commands");
    const initial = requireLocalSession(sessionId);
    const queuedOptions = freeze(record(options, "command options"));
    const task = initial.commandCreationQueue.then(async () => {
      const state = requireLocalSession(sessionId);
      if (!state.handshakeComplete) throw new Error("HANDSHAKE_REQUIRED");
      const { commandId, action, payload = null } = queuedOptions;
      identifier(commandId, "commandId");
      const permission = COMMAND_PERMISSION[action];
      if (!permission) throw new Error("COMMAND_ACTION_UNKNOWN");
      if (state.publicSession.permissions[permission] !== true) throw new Error("COMMAND_PERMISSION_DENIED");
      if (payload !== null) record(payload, "payload");
      const command = {
        sessionId,
        receiverId: state.publicSession.receiverId,
        worldId: state.publicSession.worldId,
        worldVersion: state.publicSession.worldVersion,
        commandId,
        sequence: state.outgoingSequence + 1,
        action,
        payload,
      };
      if (canonical(command).length > 16384) throw new Error("COMMAND_TOO_LARGE");
      const signature = await crypto.subtle.sign("HMAC", state.key, new TextEncoder().encode(commandPayload(command)));
      state.outgoingSequence = command.sequence;
      return freeze({ ...command, proof: encodeBytes(new Uint8Array(signature)) });
    });
    initial.commandCreationQueue = task.catch(() => {});
    return task;
  }

  function authorizeCommand(command) {
    if (endpointRole !== "receiver") throw new Error("Only the receiver endpoint authorizes inbound presentation commands");
    record(command, "command");
    const queuedCommand = freeze(command);
    const stateAtArrival = requireLocalSession(queuedCommand.sessionId);
    const task = stateAtArrival.commandAuthorizationQueue.then(async () => {
      const command = queuedCommand;
      const state = requireLocalSession(command.sessionId);
      if (!state.handshakeComplete) throw new Error("HANDSHAKE_REQUIRED");
      const allowedKeys = new Set(["sessionId", "receiverId", "worldId", "worldVersion", "commandId", "sequence", "action", "payload", "proof"]);
      if (Object.keys(command).some((key) => !allowedKeys.has(key))) throw new Error("COMMAND_FIELDS_INVALID");
      const session = state.publicSession;
      if (command.receiverId !== identity || command.receiverId !== session.receiverId) throw new Error("COMMAND_RECEIVER_MISMATCH");
      if (command.worldId !== session.worldId || command.worldVersion !== session.worldVersion) throw new Error("COMMAND_WORLD_MISMATCH");
      identifier(command.commandId, "commandId");
      if (!Number.isSafeInteger(command.sequence) || command.sequence !== state.lastSequence + 1) {
        throw new Error("COMMAND_SEQUENCE_INVALID");
      }
      const permission = COMMAND_PERMISSION[command.action];
      if (!permission) throw new Error("COMMAND_ACTION_UNKNOWN");
      if (session.permissions[permission] !== true) throw new Error("COMMAND_PERMISSION_DENIED");
      if (state.commandIds.has(command.commandId)) throw new Error("COMMAND_REPLAY_REJECTED");
      if (state.commandIds.size >= 1024) throw new Error("COMMAND_WINDOW_EXHAUSTED");
      if (command.payload !== null && command.payload !== undefined) record(command.payload, "payload");
      if (canonical({ ...command, proof: undefined }).length > 16500) throw new Error("COMMAND_TOO_LARGE");
      let signature;
      try { signature = decodeBytes(command.proof); } catch { throw new Error("COMMAND_AUTHENTICATION_FAILED"); }
      const unsigned = {
        sessionId: command.sessionId, receiverId: command.receiverId,
        worldId: command.worldId, worldVersion: command.worldVersion,
        commandId: command.commandId, sequence: command.sequence,
        action: command.action, payload: command.payload ?? null,
      };
      const valid = await crypto.subtle.verify("HMAC", state.key, signature, new TextEncoder().encode(commandPayload(unsigned)));
      if (!valid) throw new Error("COMMAND_AUTHENTICATION_FAILED");
      const receipt = freeze({
        sessionId: session.sessionId,
        receiverId: session.receiverId,
        worldId: session.worldId,
        worldVersion: session.worldVersion,
        commandId: command.commandId,
        sequence: command.sequence,
        action: command.action,
        permission,
        authorized: true,
      });
      state.lastSequence = command.sequence;
      state.commandIds.set(command.commandId, commandPayload(unsigned));
      return receipt;
    });
    stateAtArrival.commandAuthorizationQueue = task.catch(() => {});
    return task;
  }

  async function createRevocationNotice(sessionId, reason = "owner-revoked") {
    if (endpointRole !== "owner") throw new Error("Only the owner endpoint creates revocation notices");
    const state = requireLocalSession(sessionId);
    if (typeof reason !== "string" || !/^[a-z0-9-]{1,80}$/i.test(reason)) throw new TypeError("reason must be a short safe code");
    const notice = {
      schema: "matumbo.session-revocation/1",
      sessionId,
      receiverId: state.publicSession.receiverId,
      worldId: state.publicSession.worldId,
      worldVersion: state.publicSession.worldVersion,
      reason,
      issuedAt: timestamp(now(), "now()"),
      noticeId: encodeBytes(crypto.getRandomValues(new Uint8Array(16))),
    };
    const signature = await crypto.subtle.sign("HMAC", state.key, new TextEncoder().encode(revocationPayload(notice)));
    return freeze({ ...notice, proof: encodeBytes(new Uint8Array(signature)) });
  }

  async function applyRevocationNotice(notice) {
    if (endpointRole !== "receiver") throw new Error("Only the receiver endpoint applies an owner revocation notice");
    record(notice, "notice");
    const state = requireLocalSession(notice.sessionId);
    const session = state.publicSession;
    if (notice.schema !== "matumbo.session-revocation/1"
        || notice.receiverId !== identity || notice.receiverId !== session.receiverId
        || notice.worldId !== session.worldId || notice.worldVersion !== session.worldVersion
        || !Number.isSafeInteger(notice.issuedAt)
        || notice.issuedAt < session.issuedAt
        || notice.issuedAt > now()
        || notice.issuedAt >= session.expiresAt) {
      throw new Error("REVOCATION_BINDING_INVALID");
    }
    opaqueIdentifier(notice.noticeId, "noticeId");
    if (state.revocationIds.has(notice.noticeId)) throw new Error("REVOCATION_REPLAY_REJECTED");
    let signature;
    try { signature = decodeBytes(notice.proof); } catch { throw new Error("REVOCATION_AUTHENTICATION_FAILED"); }
    const unsigned = { ...notice };
    delete unsigned.proof;
    const valid = await crypto.subtle.verify("HMAC", state.key, signature, new TextEncoder().encode(revocationPayload(unsigned)));
    if (!valid) throw new Error("REVOCATION_AUTHENTICATION_FAILED");
    state.revocationIds.add(notice.noticeId);
    state.revoked = true;
    state.handshakeComplete = false;
    state.key = null;
    state.commandIds.clear();
    return true;
  }

  function revokeSession(sessionId, reason = "owner-revoked") {
    if (endpointRole !== "owner") throw new Error("Only the owner endpoint can revoke a session");
    const state = sessions.get(opaqueIdentifier(sessionId, "sessionId"));
    if (!state) return false;
    if (typeof reason !== "string" || reason.length > 80) throw new TypeError("reason must be a short string");
    state.revoked = true;
    state.handshakeComplete = false;
    state.key = null;
    state.commandIds.clear();
    return true;
  }

  function assertCanRender(sessionId) {
    if (endpointRole !== "receiver") throw new Error("Only the receiver endpoint gates protected presentation rendering");
    const state = requireLocalSession(sessionId);
    if (!state.handshakeComplete) throw new Error("HANDSHAKE_REQUIRED");
    if (state.publicSession.permissions.view !== true) throw new Error("SESSION_VIEW_DENIED");
    return state.publicSession;
  }

  function getSession(sessionId) {
    const state = sessions.get(opaqueIdentifier(sessionId, "sessionId"));
    if (!state) return null;
    if (!state.revoked && now() >= state.publicSession.expiresAt) {
      state.key = null;
      state.handshakeComplete = false;
      state.commandIds.clear();
    }
    return freeze({
      session: state.publicSession,
      state: state.revoked ? "revoked" : now() >= state.publicSession.expiresAt ? "expired" : state.handshakeComplete ? "authenticated" : "pending-handshake",
      handshakeComplete: state.handshakeComplete,
    });
  }

  return Object.freeze({
    endpointRole,
    identity,
    issueSession,
    acceptSession,
    createHandshakeChallenge,
    createHandshakeProof,
    verifyHandshakeProof,
    createHandshakeAcknowledgment,
    verifyHandshakeAcknowledgment,
    createCommand,
    authorizeCommand,
    createRevocationNotice,
    applyRevocationNotice,
    revokeSession,
    assertCanRender,
    getSession,
  });
}

export default createSessionContract;
