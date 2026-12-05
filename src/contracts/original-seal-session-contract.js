/**
 * Narrow local SessionContract for authenticated Original Seal inspection.
 *
 * Pairing secrets are generated per runtime and held only in memory. This
 * contract authorizes view.inspect and view.snapshot commands, authenticates
 * returned view snapshots, and supports authenticated revocation. It does not
 * create remote identity, wallet, custody, or signing authority.
 */
const SCHEMA = "matumbo.session-contract";
const VERSION = 1;
const DEFAULT_SESSION_TTL_MS = 15 * 60 * 1000;
const COMMAND_TTL_MS = 60 * 1000;
const encoder = new TextEncoder();

function freeze(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  }
  return value;
}

function canonicalJson(value) {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("SessionContract accepts only finite JSON numbers");
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object"
      && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  throw new TypeError("SessionContract accepts only canonical JSON values");
}

function requiredText(value, label, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(label + " must be a non-empty string of at most " + max + " characters");
  }
  return value.trim();
}

function hex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

function fromHex(value) {
  if (typeof value !== "string" || !/^(?:[a-f0-9]{2})+$/i.test(value)) {
    throw new TypeError("A hexadecimal byte string is required");
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function randomHex(cryptoProvider, byteLength) {
  const bytes = new Uint8Array(byteLength);
  cryptoProvider.getRandomValues(bytes);
  return hex(bytes);
}

async function digest(cryptoProvider, value) {
  const bytes = value instanceof Uint8Array
    ? value
    : encoder.encode(typeof value === "string" ? value : canonicalJson(value));
  const result = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return "sha256:" + hex(new Uint8Array(result));
}

async function importKey(cryptoProvider, pairingSecret) {
  return cryptoProvider.subtle.importKey(
    "raw",
    fromHex(pairingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function sign(cryptoProvider, key, value) {
  const signature = await cryptoProvider.subtle.sign("HMAC", key, encoder.encode(canonicalJson(value)));
  return hex(new Uint8Array(signature));
}

async function verify(cryptoProvider, key, value, signature) {
  try {
    return await cryptoProvider.subtle.verify(
      "HMAC",
      key,
      fromHex(signature),
      encoder.encode(canonicalJson(value)),
    );
  } catch {
    return false;
  }
}

function cloneJson(value) {
  return JSON.parse(canonicalJson(value));
}

function sameChallenge(left, right) {
  return Boolean(left && right
    && left.sessionId === right.sessionId
    && left.challengeId === right.challengeId
    && left.nonce === right.nonce
    && left.issuedAt === right.issuedAt);
}

function sessionState(sessions, sessionId) {
  const state = sessions.get(sessionId);
  if (!state) throw new Error("SESSION_NOT_FOUND");
  if (state.status === "revoked") throw new Error("SESSION_REVOKED");
  if (state.session.expiresAt <= Number(state.now())) {
    state.status = "expired";
    throw new Error("SESSION_EXPIRED");
  }
  return state;
}

function permissionFor(action, permissions) {
  if (action === "view.inspect" && permissions.inspect === true) return "inspect";
  if (action === "view.snapshot" && permissions.view === true) return "view";
  return null;
}

/**
 * Create one endpoint of a paired in-memory session. The owner and receiver
 * must complete mutual HMAC challenge/proof/acknowledgment before commands
 * or view snapshots are accepted.
 */
export function createSessionContract({
  endpointRole,
  identity,
  cryptoProvider = globalThis.crypto,
  now = Date.now,
} = {}) {
  if (!["owner", "receiver"].includes(endpointRole)) throw new TypeError("endpointRole must be owner or receiver");
  identity = requiredText(identity, "identity");
  if (typeof now !== "function") throw new TypeError("now must be a clock function");
  if (!cryptoProvider?.getRandomValues
      || typeof cryptoProvider.subtle?.digest !== "function"
      || typeof cryptoProvider.subtle?.importKey !== "function"
      || typeof cryptoProvider.subtle?.sign !== "function"
      || typeof cryptoProvider.subtle?.verify !== "function") {
    throw new Error("Web Crypto HMAC-SHA-256 is required; refusing an unauthenticated fallback");
  }

  const sessions = new Map();

  async function issueSession({
    worldId,
    worldVersion,
    receiverId,
    endpoint,
    binding,
    role = "viewer",
    permissions = {},
    ttlMs = DEFAULT_SESSION_TTL_MS,
  } = {}) {
    if (endpointRole !== "owner") throw new Error("ONLY_OWNER_CAN_ISSUE_SESSION");
    const issuedAt = Number(now());
    ttlMs = Number(ttlMs);
    if (!Number.isFinite(issuedAt) || !Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 24 * 60 * 60 * 1000) {
      throw new TypeError("A finite clock and session TTL between 1ms and 24h are required");
    }
    const pairingSecret = randomHex(cryptoProvider, 32);
    const sessionId = "sess_" + randomHex(cryptoProvider, 16);
    const session = freeze({
      schema: SCHEMA,
      version: VERSION,
      sessionId,
      worldId: requiredText(worldId, "worldId"),
      worldVersion: requiredText(worldVersion, "worldVersion", 256),
      ownerId: identity,
      receiverId: requiredText(receiverId, "receiverId"),
      endpoint: requiredText(endpoint, "endpoint"),
      binding: cloneJson(binding ?? {}),
      role: requiredText(role, "role", 64),
      permissions: {
        view: permissions?.view !== false,
        inspect: permissions?.inspect === true,
      },
      issuedAt,
      expiresAt: issuedAt + ttlMs,
      pairingSecretHash: await digest(cryptoProvider, fromHex(pairingSecret)),
    });
    const key = await importKey(cryptoProvider, pairingSecret);
    sessions.set(sessionId, {
      session,
      key,
      status: "issued",
      challenge: null,
      peerVerified: false,
      nextCommandSequence: 1,
      lastAuthorizedSequence: 0,
      issuedCommandIds: new Set(),
      usedCommandIds: new Set(),
      now,
    });
    return freeze({ session, pairingSecret });
  }

  async function acceptSession({ session, pairingSecret } = {}) {
    if (endpointRole !== "receiver") throw new Error("ONLY_RECEIVER_CAN_ACCEPT_SESSION");
    if (!session || session.schema !== SCHEMA || session.version !== VERSION
        || session.receiverId !== identity || session.expiresAt <= Number(now())) {
      throw new Error("SESSION_BINDING_INVALID");
    }
    const secret = requiredText(pairingSecret, "pairingSecret", 128);
    if (await digest(cryptoProvider, fromHex(secret)) !== session.pairingSecretHash) {
      throw new Error("SESSION_PAIRING_SECRET_INVALID");
    }
    if (sessions.has(session.sessionId)) throw new Error("SESSION_ALREADY_ACCEPTED");
    const key = await importKey(cryptoProvider, secret);
    sessions.set(session.sessionId, {
      session: freeze(cloneJson(session)),
      key,
      status: "accepted",
      challenge: null,
      peerVerified: false,
      nextCommandSequence: 1,
      lastAuthorizedSequence: 0,
      issuedCommandIds: new Set(),
      usedCommandIds: new Set(),
      now,
    });
    return freeze({ accepted: true, sessionId: session.sessionId, worldId: session.worldId, worldVersion: session.worldVersion });
  }

  function createHandshakeChallenge(sessionId) {
    if (endpointRole !== "owner") throw new Error("ONLY_OWNER_CAN_CHALLENGE");
    const state = sessionState(sessions, sessionId);
    if (state.status !== "issued") throw new Error("SESSION_NOT_AWAITING_HANDSHAKE");
    const challenge = freeze({
      sessionId,
      challengeId: randomHex(cryptoProvider, 16),
      nonce: randomHex(cryptoProvider, 32),
      issuedAt: Number(now()),
    });
    state.challenge = challenge;
    return challenge;
  }

  async function createHandshakeProof(sessionId, challenge) {
    const state = sessionState(sessions, sessionId);
    if (!sameChallenge(state.challenge ?? challenge, challenge) || challenge.sessionId !== sessionId) {
      throw new Error("HANDSHAKE_CHALLENGE_MISMATCH");
    }
    if (Number(now()) - challenge.issuedAt > 60_000) throw new Error("HANDSHAKE_CHALLENGE_EXPIRED");
    state.challenge = freeze(cloneJson(challenge));
    const payload = {
      protocol: SCHEMA,
      purpose: "handshake-proof",
      endpointRole,
      sessionId,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
    };
    return freeze({
      sessionId,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
      endpointRole,
      proof: await sign(cryptoProvider, state.key, payload),
    });
  }

  async function verifyHandshakeProof(sessionId, challenge, proof) {
    const state = sessionState(sessions, sessionId);
    const expectedRole = endpointRole === "owner" ? "receiver" : "owner";
    if (!sameChallenge(state.challenge ?? challenge, challenge)
        || !sameChallenge(challenge, proof)
        || proof.endpointRole !== expectedRole) {
      throw new Error("HANDSHAKE_PROOF_BINDING_INVALID");
    }
    const payload = {
      protocol: SCHEMA,
      purpose: "handshake-proof",
      endpointRole: proof.endpointRole,
      sessionId,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
    };
    if (!await verify(cryptoProvider, state.key, payload, proof.proof)) {
      throw new Error("HANDSHAKE_PROOF_INVALID");
    }
    state.challenge = freeze(cloneJson(challenge));
    state.peerVerified = true;
    return freeze({ verified: true, peerRole: expectedRole, sessionId });
  }

  async function createHandshakeAcknowledgment(sessionId, challenge) {
    if (endpointRole !== "receiver") throw new Error("ONLY_RECEIVER_CAN_ACKNOWLEDGE");
    const state = sessionState(sessions, sessionId);
    if (!state.peerVerified || !sameChallenge(state.challenge, challenge)) {
      throw new Error("OWNER_PROOF_REQUIRED_BEFORE_ACKNOWLEDGMENT");
    }
    const payload = {
      protocol: SCHEMA,
      purpose: "handshake-acknowledgment",
      endpointRole: "receiver",
      sessionId,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
    };
    const acknowledgment = freeze({
      sessionId,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
      endpointRole: "receiver",
      proof: await sign(cryptoProvider, state.key, payload),
    });
    state.status = "active";
    return acknowledgment;
  }

  async function verifyHandshakeAcknowledgment(sessionId, challenge, acknowledgment) {
    if (endpointRole !== "owner") throw new Error("ONLY_OWNER_CAN_VERIFY_ACKNOWLEDGMENT");
    const state = sessionState(sessions, sessionId);
    if (!state.peerVerified || !sameChallenge(state.challenge, challenge)
        || !sameChallenge(challenge, acknowledgment)
        || acknowledgment.endpointRole !== "receiver") {
      throw new Error("HANDSHAKE_ACKNOWLEDGMENT_BINDING_INVALID");
    }
    const payload = {
      protocol: SCHEMA,
      purpose: "handshake-acknowledgment",
      endpointRole: "receiver",
      sessionId,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
    };
    if (!await verify(cryptoProvider, state.key, payload, acknowledgment.proof)) {
      throw new Error("HANDSHAKE_ACKNOWLEDGMENT_INVALID");
    }
    state.status = "active";
    return freeze({ verified: true, sessionId, status: state.status });
  }

  async function createCommand(sessionId, { commandId, action, payload } = {}) {
    if (endpointRole !== "owner") throw new Error("ONLY_OWNER_CAN_CREATE_COMMAND");
    const state = sessionState(sessions, sessionId);
    if (state.status !== "active") throw new Error("SESSION_NOT_AUTHENTICATED");
    commandId = requiredText(commandId, "commandId", 128);
    const permission = permissionFor(action, state.session.permissions);
    if (!permission) throw new Error("COMMAND_PERMISSION_DENIED");
    if (!payload || !/^obj_[0-9a-f]{32}$/.test(payload.objectId ?? "")
        || typeof payload.regionId !== "string" || !payload.regionId.trim()) {
      throw new TypeError("A view command requires a canonical objectId and regionId");
    }
    if (state.issuedCommandIds.has(commandId)) throw new Error("COMMAND_SEQUENCE_INVALID");
    const issuedAt = Number(now());
    const unsigned = {
      schema: "matumbo.session-command",
      version: 1,
      sessionId,
      worldId: state.session.worldId,
      worldVersion: state.session.worldVersion,
      receiverId: state.session.receiverId,
      commandId,
      sequence: state.nextCommandSequence,
      action,
      payload: cloneJson(payload),
      issuedAt,
      expiresAt: Math.min(state.session.expiresAt, issuedAt + COMMAND_TTL_MS),
    };
    const proof = await sign(cryptoProvider, state.key, unsigned);
    state.issuedCommandIds.add(commandId);
    state.nextCommandSequence += 1;
    return freeze({ ...unsigned, proof });
  }

  async function authorizeCommand(command) {
    if (endpointRole !== "receiver") throw new Error("ONLY_RECEIVER_CAN_AUTHORIZE_COMMAND");
    if (!command || typeof command !== "object") throw new TypeError("signed command required");
    const state = sessionState(sessions, command.sessionId);
    if (state.status !== "active" || command.schema !== "matumbo.session-command" || command.version !== 1) {
      throw new Error("SESSION_COMMAND_NOT_AUTHORIZED");
    }
    if (command.worldId !== state.session.worldId || command.worldVersion !== state.session.worldVersion) {
      throw new Error("COMMAND_WORLD_MISMATCH");
    }
    if (command.receiverId !== identity || command.receiverId !== state.session.receiverId) {
      throw new Error("COMMAND_RECEIVER_MISMATCH");
    }
    const permission = permissionFor(command.action, state.session.permissions);
    if (!permission) throw new Error("COMMAND_PERMISSION_DENIED");
    if (!Number.isSafeInteger(command.sequence) || command.sequence !== state.lastAuthorizedSequence + 1
        || state.usedCommandIds.has(command.commandId)) {
      throw new Error("COMMAND_SEQUENCE_INVALID");
    }
    if (command.expiresAt <= Number(now()) || command.issuedAt > Number(now()) + 5_000
        || command.issuedAt < state.session.issuedAt) {
      throw new Error("SESSION_EXPIRED");
    }
    const unsigned = Object.fromEntries(Object.entries(command).filter(([key]) => key !== "proof"));
    if (!await verify(cryptoProvider, state.key, unsigned, command.proof)) {
      throw new Error("COMMAND_AUTHENTICATION_FAILED");
    }
    state.lastAuthorizedSequence = command.sequence;
    state.usedCommandIds.add(command.commandId);
    return freeze({
      authorized: true,
      permission,
      sessionId: command.sessionId,
      commandId: command.commandId,
      sequence: command.sequence,
      action: command.action,
      payload: cloneJson(command.payload),
      verifiedAt: Number(now()),
    });
  }

  async function createRevocationNotice(sessionId, reason = "owner-revoked") {
    if (endpointRole !== "owner") throw new Error("ONLY_OWNER_CAN_REVOKE_SESSION");
    const state = sessionState(sessions, sessionId);
    const unsigned = {
      protocol: SCHEMA,
      purpose: "session-revocation",
      sessionId,
      worldId: state.session.worldId,
      worldVersion: state.session.worldVersion,
      receiverId: state.session.receiverId,
      reason: requiredText(reason, "reason", 128),
      issuedAt: Number(now()),
    };
    return freeze({ ...unsigned, proof: await sign(cryptoProvider, state.key, unsigned) });
  }

  async function applyRevocationNotice(notice) {
    if (endpointRole !== "receiver") throw new Error("ONLY_RECEIVER_CAN_APPLY_REVOCATION");
    const state = sessionState(sessions, notice?.sessionId);
    if (notice.worldId !== state.session.worldId || notice.worldVersion !== state.session.worldVersion
        || notice.receiverId !== identity || notice.purpose !== "session-revocation") {
      throw new Error("SESSION_REVOCATION_BINDING_INVALID");
    }
    const unsigned = Object.fromEntries(Object.entries(notice).filter(([key]) => key !== "proof"));
    if (!await verify(cryptoProvider, state.key, unsigned, notice.proof)) {
      throw new Error("SESSION_REVOCATION_AUTHENTICATION_FAILED");
    }
    state.status = "revoked";
    return freeze({ revoked: true, sessionId: notice.sessionId, reason: notice.reason });
  }

  async function signSnapshot(sessionId, snapshot) {
    if (endpointRole !== "receiver") throw new Error("ONLY_RECEIVER_CAN_SIGN_VIEW_SNAPSHOT");
    const state = sessionState(sessions, sessionId);
    if (state.status !== "active") throw new Error("SESSION_NOT_AUTHENTICATED");
    const snapshotHash = await digest(cryptoProvider, canonicalJson(snapshot));
    const signedAt = Number(now());
    const payload = {
      protocol: SCHEMA,
      purpose: "view-snapshot",
      sessionId,
      worldVersion: state.session.worldVersion,
      snapshotHash,
      signedAt,
    };
    return freeze({
      algorithm: "HMAC-SHA-256",
      sessionId,
      worldVersion: state.session.worldVersion,
      snapshotHash,
      signedAt,
      signature: await sign(cryptoProvider, state.key, payload),
    });
  }

  async function verifySnapshotProof(sessionId, snapshot, proof) {
    if (endpointRole !== "owner") throw new Error("ONLY_OWNER_CAN_VERIFY_VIEW_SNAPSHOT");
    const state = sessionState(sessions, sessionId);
    if (state.status !== "active" || !proof
        || proof.algorithm !== "HMAC-SHA-256"
        || proof.sessionId !== sessionId
        || proof.worldVersion !== state.session.worldVersion) return false;
    const snapshotHash = await digest(cryptoProvider, canonicalJson(snapshot));
    if (proof.snapshotHash !== snapshotHash) return false;
    const payload = {
      protocol: SCHEMA,
      purpose: "view-snapshot",
      sessionId,
      worldVersion: state.session.worldVersion,
      snapshotHash,
      signedAt: proof.signedAt,
    };
    return verify(cryptoProvider, state.key, payload, proof.signature);
  }

  function getSnapshot() {
    return freeze({
      endpointRole,
      identity,
      sessions: [...sessions.values()].map(state => ({
        sessionId: state.session.sessionId,
        worldId: state.session.worldId,
        worldVersion: state.session.worldVersion,
        receiverId: state.session.receiverId,
        endpoint: state.session.endpoint,
        role: state.session.role,
        permissions: state.session.permissions,
        expiresAt: state.session.expiresAt,
        status: state.status,
        peerVerified: state.peerVerified,
        lastAuthorizedSequence: state.lastAuthorizedSequence,
        usedCommandCount: state.usedCommandIds.size,
      })),
    });
  }

  function destroy() {
    sessions.clear();
    return true;
  }

  return Object.freeze({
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
    signSnapshot,
    verifySnapshotProof,
    getSnapshot,
    destroy,
  });
}

export const SESSION_CONTRACT_SCHEMA = SCHEMA;
export const SESSION_CONTRACT_VERSION = VERSION;
