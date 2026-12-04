import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { createCastSender } from "../src/cast/cast-sender.js";
import { createCastReceiver } from "../src/cast/cast-receiver.js";
import { CAST_NAMESPACE } from "../src/cast/cast-protocol.js";

function createContractFactory(now = () => Date.now()) {
  let next = 0;
  return ({ endpointRole, identity }) => {
    const sessions = new Map();
    return {
      endpointRole,
      identity,
      async issueSession(input) {
        const session = {
          sessionId: "session-" + (++next),
          worldId: input.worldId,
          worldVersion: input.worldVersion,
          ownerId: identity,
          receiverId: input.receiverId,
          endpoint: input.endpoint,
          binding: input.binding,
          role: input.role,
          permissions: input.permissions,
          expiresAt: now() + 60000,
        };
        sessions.set(session.sessionId, { session, authenticated: false });
        return { session, pairingSecret: "ephemeral-test-pairing-secret" };
      },
      async acceptSession({ session, pairingSecret }) {
        assert.equal(pairingSecret, "ephemeral-test-pairing-secret");
        assert.equal(session.receiverId, identity);
        sessions.set(session.sessionId, { session, authenticated: false });
        return session;
      },
      createHandshakeChallenge(sessionId) {
        return { sessionId, challengeId: "challenge-" + sessionId, nonce: "one-time-nonce" };
      },
      async createHandshakeProof(sessionId, challenge) {
        return { sessionId, challengeId: challenge.challengeId, endpointRole };
      },
      async verifyHandshakeProof(sessionId, challenge, proof) {
        assert.equal(proof.sessionId, sessionId);
        assert.equal(proof.challengeId, challenge.challengeId);
        const state = sessions.get(sessionId);
        if (state && endpointRole === "receiver") state.authenticated = true;
        return { authenticated: true, handshakeComplete: endpointRole === "receiver" };
      },
      async createHandshakeAcknowledgment(sessionId, challenge) {
        const state = sessions.get(sessionId);
        assert.ok(state);
        state.authenticated = true;
        return { sessionId, challengeId: challenge.challengeId, endpointRole: "receiver-ack" };
      },
      async verifyHandshakeAcknowledgment(sessionId, challenge, acknowledgment) {
        assert.equal(acknowledgment.sessionId, sessionId);
        assert.equal(acknowledgment.challengeId, challenge.challengeId);
        const state = sessions.get(sessionId);
        if (state) state.authenticated = true;
        return { authenticated: true, handshakeComplete: true };
      },
      async createCommand(sessionId, { commandId, action, payload }) {
        const state = sessions.get(sessionId);
        assert.ok(state?.authenticated);
        return {
          sessionId, receiverId: state.session.receiverId,
          worldId: state.session.worldId, worldVersion: state.session.worldVersion,
          commandId, sequence: (state.sequence = (state.sequence ?? 0) + 1),
          action, payload,
        };
      },
      async authorizeCommand(command) {
        const state = sessions.get(command.sessionId);
        assert.ok(state?.authenticated);
        assert.equal(command.receiverId, identity);
        return { ...command, authorized: true };
      },
      async createRevocationNotice(sessionId, reason) {
        return { sessionId, receiverId: sessions.get(sessionId).session.receiverId, reason };
      },
      async applyRevocationNotice(notice) {
        const state = sessions.get(notice.sessionId);
        assert.ok(state);
        state.authenticated = false;
        return true;
      },
      revokeSession(sessionId) {
        const state = sessions.get(sessionId);
        if (state) state.authenticated = false;
        return Boolean(state);
      },
      assertCanRender(sessionId) {
        const state = sessions.get(sessionId);
        assert.ok(state?.authenticated);
        return state.session;
      },
    };
  };
}

function makeCastHarness() {
  let receiverListener = null;
  let senderListener = null;
  const castSession = {
    addMessageListener(namespace, listener) {
      assert.equal(namespace, CAST_NAMESPACE);
      senderListener = listener;
    },
    removeMessageListener() { senderListener = null; },
    async sendMessage(namespace, message) {
      assert.equal(namespace, CAST_NAMESPACE);
      if (!receiverListener) throw new Error("receiver not listening");
      return receiverListener({ data: message, senderId: "sender-1" });
    },
    async endSession() {},
  };
  const context = {
    addCustomMessageListener(namespace, listener) {
      assert.equal(namespace, CAST_NAMESPACE);
      receiverListener = listener;
    },
    removeCustomMessageListener() { receiverListener = null; },
    sendCustomMessage(namespace, senderId, message) {
      assert.equal(namespace, CAST_NAMESPACE);
      assert.equal(senderId, "sender-1");
      return senderListener?.(namespace, message);
    },
    start() {},
    setApplicationState() {},
  };
  const castContext = {
    setOptions(options) {
      assert.equal(options.receiverApplicationId, "A1B2C3D4");
      assert.equal(options.autoJoinPolicy, "page-scoped");
    },
    addEventListener() {},
    async requestSession() {},
    getCurrentSession: () => castSession,
  };
  const windowRoot = {
    cast: {
      framework: {
        CastContext: { getInstance: () => castContext },
        CastContextEventType: { SESSION_STATE_CHANGED: "session-state" },
        SessionState: { SESSION_ENDED: "ended" },
      },
    },
    chrome: { cast: { AutoJoinPolicy: { ORIGIN_SCOPED: "origin-scoped", PAGE_SCOPED: "page-scoped" } } },
  };
  const navigatorRoot = {};
  const documentRoot = {
    querySelector: () => null,
    createElement: () => ({ dataset: {}, addEventListener() {} }),
    head: { append() {} },
  };
  return { context, windowRoot, navigatorRoot, documentRoot };
}

async function waitFor(predicate, timeoutMs = 1000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for state transition");
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

test("Cast sender uses the selected Cast session and completes the authenticated receiver handshake", async () => {
  const harness = makeCastHarness();
  const contractFactory = createContractFactory();
  const receiver = createCastReceiver({
    context: harness.context,
    createSessionContract: contractFactory,
    cryptoProvider: globalThis.crypto,
  });
  receiver.start();
  const sender = createCastSender({
    ...harness,
    createSessionContract: contractFactory,
    ownerIdentity: "owner-tumbo",
    receiverApplicationId: "A1B2C3D4",
    worldProvider: async () => ({
      worldId: "world-matumbo",
      worldVersion: "world-v1",
      viewContext: { viewRevision: 0, cameraMode: "presenter", selectedObjectId: null },
    }),
  });
  await sender.initialize();
  await sender.connect();
  await waitFor(() => sender.state === "authenticated");
  assert.equal(sender.getSnapshot().authenticated, true);
  assert.equal(receiver.getSnapshot().authenticated, true);
  assert.equal(receiver.getSnapshot().presentationReady, false, "authenticated transport without Lens Stage is not a genuine presentation");
  assert.equal(receiver.getSnapshot().sessionId, sender.getSnapshot().sessionId);
  await sender.destroy();
  await receiver.destroy();
});

test("Cast sender refuses a connection before SDK initialization", async () => {
  const harness = makeCastHarness();
  const sender = createCastSender({
    ...harness,
    createSessionContract: createContractFactory(),
    ownerIdentity: "owner-tumbo",
    receiverApplicationId: "A1B2C3D4",
    worldProvider: async () => ({ worldId: "world", worldVersion: "v1", viewContext: {} }),
  });
  await assert.rejects(sender.connect(), /CAST_SDK_NOT_INITIALIZED/);
  await sender.destroy();
});

test("Cast disconnect sends revocation and tears down both ephemeral endpoint states", async () => {
  const harness = makeCastHarness();
  const contractFactory = createContractFactory();
  const receiver = createCastReceiver({
    context: harness.context,
    createSessionContract: contractFactory,
    cryptoProvider: globalThis.crypto,
  });
  receiver.start();
  const sender = createCastSender({
    ...harness,
    createSessionContract: contractFactory,
    ownerIdentity: "owner-tumbo",
    receiverApplicationId: "A1B2C3D4",
    worldProvider: async () => ({ worldId: "world", worldVersion: "v1", viewContext: {} }),
  });
  await sender.initialize();
  await sender.connect();
  await waitFor(() => sender.state === "authenticated");
  await sender.disconnect();
  assert.equal(sender.state, "disconnected");
  assert.equal(sender.getSnapshot().sessionId, null);
  assert.equal(receiver.getSnapshot().authenticated, false);
  await receiver.destroy();
});

test("Cast source contains no PC listener, custom discovery daemon, persistent storage or Tailscale routing", async () => {
  const paths = [
    "../src/cast/cast-protocol.js",
    "../src/cast/cast-sender.js",
    "../src/cast/cast-receiver.js",
    "../receiver/cast/receiver-entry.js",
  ];
  for (const path of paths) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    for (const forbidden of [
      /localStorage/, /sessionStorage/, /indexedDB/, /document\.cookie/,
      /new\s+WebSocket/, /new\s+RTCPeerConnection/, /createServer\s*\(/,
      /\.listen\s*\(/, /createSocket\s*\(/, /ssdp|mdns/i,
      /tailscale/i,
    ]) {
      assert.equal(forbidden.test(source), false, path + " contains forbidden capability " + forbidden);
    }
  }
});


const m1Contract = await import("../src/contracts/session-contract.js").catch(() => null);
const m1ViewContext = await import("../src/domains/view-context.js").catch(() => null);

test("Cast sender and receiver interoperate with Elisa's real SessionContract and Eli's real ViewContext when M1 files are present", {
  skip: !m1Contract || !m1ViewContext ? "Parallel M1 modules are not yet on this branch; this integration test activates when they land." : false,
}, async () => {
  const harness = makeCastHarness();
  const receiver = createCastReceiver({
    context: harness.context,
    createSessionContract: m1Contract.createSessionContract,
    viewContextApi: m1ViewContext,
    objectIndexProvider: (worldVersion) => ({ worldVersion, objectIds: [] }),
    cryptoProvider: webcrypto,
  });
  receiver.start();
  const sender = createCastSender({
    ...harness,
    createSessionContract: m1Contract.createSessionContract,
    viewContextApi: m1ViewContext,
    objectIndexProvider: (worldVersion) => ({ worldVersion, objectIds: [] }),
    cryptoProvider: webcrypto,
    ownerIdentity: "owner-tumbo",
    receiverApplicationId: "A1B2C3D4",
    worldProvider: async ({ phase, session, receiverId } = {}) => {
      const result = { worldId: "world-matumbo", worldVersion: "world-v1" };
      if (phase === "presentation") {
        result.viewContext = {
          schema: m1ViewContext.VIEW_CONTEXT_SCHEMA,
          worldId: result.worldId,
          worldVersion: result.worldVersion,
          sessionId: session.sessionId,
          presenterId: "owner-tumbo",
          receiverId,
          cameraAuthority: "owner-tumbo",
          cameraMode: "presenter",
          viewRevision: 0,
          camera: {
            position: { x: 0, y: 10, z: 30 },
            quaternion: { x: 0, y: 0, z: 0, w: 1 },
            target: { x: 0, y: 1, z: 0 },
          },
          selectedObjectId: null,
        };
      }
      return result;
    },
  });
  await sender.initialize();
  await sender.connect();
  await waitFor(() => sender.state === "authenticated");
  assert.equal(receiver.getSnapshot().authenticated, true);
  assert.equal(sender.getSnapshot().authenticated, true);
  await sender.disconnect();
  assert.equal(receiver.getSnapshot().authenticated, false);
  await receiver.destroy();
});
