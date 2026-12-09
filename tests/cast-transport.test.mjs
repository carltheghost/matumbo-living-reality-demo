import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CAST_NAMESPACE, CAST_PROTOCOL, CAST_PROTOCOL_VERSION,
  createCastReceiver, createCastSender, loadGoogleCastSenderSdk, validateCastEnvelope,
} from "../src/render/cast-transport.js";

const world = Object.freeze({ worldId: "world-main", worldVersion: "v42" });
const presenterId = "phone-owner";
const cryptoStub = (() => {
  let sequence = 0;
  return { randomUUID: () => `uuid-${++sequence}` };
})();
const validView = (revision, selectedObjectId = "object-a") => ({
  world, presenterId, cameraAuthority: "presenter", cameraMode: "follow-presenter",
  viewRevision: revision, selectedObjectId,
  camera: { position: [1, 2, 3], target: [0, 0, 0], fov: 60 },
});

function receiverHarness(now = () => 1_000) {
  const sent = [];
  const listeners = new Map();
  const bus = {
    onMessage: null,
    send(senderId, message) { sent.push({ senderId, message }); },
  };
  const context = {
    getCastMessageBus(namespace, type) {
      assert.equal(namespace, CAST_NAMESPACE);
      assert.equal(type, "JSON");
      return bus;
    },
    addEventListener(type, callback) { listeners.set(type, callback); },
    start() { this.started = true; },
    stop() { this.stopped = true; },
  };
  const root = { framework: {
    CastReceiverContext: { getInstance: () => context },
    CastMessageBus: { MessageType: { JSON: "JSON" } },
    system: { EventType: { SENDER_DISCONNECTED: "sender-disconnected" } },
  } };
  const views = [], states = [], errors = [];
  const receiver = createCastReceiver({
    receiverRoot: root, cryptoRoot: cryptoStub, now, ttlMs: 30_000,
    onView: (view) => views.push(view),
    onState: (state) => states.push(state),
    onError: (error) => errors.push(error),
  });
  return { receiver, bus, context, listeners, sent, views, states, errors };
}

function senderHarness(now = () => 1_000) {
  const sent = [], listeners = new Map();
  const makeCastSession = () => ({
    addMessageListener(namespace, callback) { assert.equal(namespace, CAST_NAMESPACE); this.listener = callback; },
    removeMessageListener() {},
    sendMessage(namespace, message) { assert.equal(namespace, CAST_NAMESPACE); sent.push(message); },
    endSession() { this.ended = true; },
  });
  const context = {
    setOptions(options) { this.options = options; },
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type) { listeners.delete(type); },
    async requestSession() { this.current = makeCastSession(); },
    getCurrentSession() { return this.current ?? null; },
  };
  const root = { framework: {
    CastContext: { getInstance: () => context },
    SessionState: {},
    CastContextEventType: { SESSION_STATE_CHANGED: "session-state" },
    AutoJoinPolicy: { ORIGIN_SCOPED: "origin_scoped" },
  } };
  const states = [], errors = [];
  const sender = createCastSender({
    castRoot: root, receiverApplicationId: "ABCD1234",
    world, presenterId, cryptoRoot: cryptoStub, now, ttlMs: 30_000,
    onState: (state) => states.push(state), onError: (error) => errors.push(error),
  });
  return { sender, context, get castSession() { return context.current; }, sent, states, errors, listeners };
}

test("message envelope rejects wrong protocol, unknown shape and oversized payloads", () => {
  assert.throws(() => validateCastEnvelope({ protocol: "other", protocolVersion: 1, type: "x" }));
  assert.throws(() => validateCastEnvelope({ protocol: CAST_PROTOCOL, protocolVersion: 99, type: "x" }));
  assert.throws(() => validateCastEnvelope({ protocol: CAST_PROTOCOL, protocolVersion: CAST_PROTOCOL_VERSION, type: "x", data: "x".repeat(100) }, { maxBytes: 40 }));
});

test("sender performs Cast platform handshake and pins receiver, session and world", async () => {
  const h = senderHarness();
  await h.sender.start();
  assert.equal(h.context.options.receiverApplicationId, "ABCD1234");
  assert.equal(h.sent[0].type, "sender.hello");
  assert.deepEqual(h.sent[0].world, world);

  h.castSession.listener(CAST_NAMESPACE, {
    protocol: CAST_PROTOCOL, protocolVersion: CAST_PROTOCOL_VERSION,
    type: "receiver.challenge", receiverId: "tv-instance-1",
    challengeId: "challenge-1", nonce: "nonce-1",
    expiresAt: new Date(20_000).toISOString(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const handshake = h.sent.find((message) => message.type === "sender.handshake");
  assert.ok(handshake.sessionId);
  assert.equal(handshake.receiverId, "tv-instance-1");
  assert.equal(handshake.nonce, "nonce-1");
  assert.deepEqual(handshake.permissions, ["world.read"]);

  h.castSession.listener(CAST_NAMESPACE, {
    protocol: CAST_PROTOCOL, protocolVersion: CAST_PROTOCOL_VERSION,
    type: "session.accepted", sessionId: handshake.sessionId,
    receiverId: "tv-instance-1", world,
    permissions: ["world.read"], expiresAt: new Date(15_000).toISOString(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.sender.getSnapshot().state, "ready");
  assert.equal(await h.sender.publishView(validView(1)), true);
  assert.equal(await h.sender.publishView(validView(2, "object-b")), true);
  assert.deepEqual(h.sent.filter((message) => message.type.startsWith("world." )).map((message) => message.type), ["world.snapshot", "world.update"]);
  assert.equal(await h.sender.publishView(validView(2)), false);
  await assert.rejects(h.sender.publishView(validView(1)), /Stale view revision/);
  h.sender.destroy();
});

test("receiver binds handshake to Cast sender identity, receiver nonce and read-only world", () => {
  const h = receiverHarness();
  h.receiver.start();
  const receiverId = h.receiver.getSnapshot().receiverId;
  h.bus.onMessage({ senderId: "platform-sender-1", data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.hello", world, presenterId,
  }});
  const challenge = h.sent.at(-1).message;
  assert.equal(challenge.type, "receiver.challenge");
  assert.equal(challenge.receiverId, receiverId);
  h.bus.onMessage({ senderId: "platform-sender-1", data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.handshake",
    sessionId: "session-1", receiverId, challengeId: challenge.challengeId, nonce: challenge.nonce,
    world, presenterId, permissions: ["world.read"], expiresAt: new Date(20_000).toISOString(),
  }});
  assert.equal(h.sent.at(-1).message.type, "session.accepted");
  assert.equal(h.receiver.getSnapshot().activeSessions, 1);
  h.receiver.stop();
  assert.equal(h.receiver.getSnapshot().activeSessions, 0);
});

test("receiver accepts one snapshot then strictly increasing updates for the pinned session", () => {
  const h = receiverHarness();
  h.receiver.start();
  const receiverId = h.receiver.getSnapshot().receiverId;
  const senderId = "platform-sender-1";
  h.bus.onMessage({ senderId, data: { protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.hello", world, presenterId } });
  const challenge = h.sent.at(-1).message;
  h.bus.onMessage({ senderId, data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.handshake",
    sessionId: "session-1", receiverId, challengeId: challenge.challengeId, nonce: challenge.nonce,
    world, presenterId, permissions: ["world.read"], expiresAt: new Date(20_000).toISOString(),
  }});
  const common = { sessionId: "session-1", receiverId, ...validView(1) };
  h.bus.onMessage({ senderId, data: { protocol: CAST_PROTOCOL, protocolVersion: 1, type: "world.snapshot", ...common } });
  h.bus.onMessage({ senderId, data: { protocol: CAST_PROTOCOL, protocolVersion: 1, type: "world.update", ...validView(2, "object-b"), sessionId: "session-1", receiverId } });
  assert.deepEqual(h.views.map((view) => view.viewRevision), [1, 2]);
  assert.equal(h.views[1].selectedObjectId, "object-b");
  h.bus.onMessage({ senderId, data: { protocol: CAST_PROTOCOL, protocolVersion: 1, type: "world.update", ...validView(2), sessionId: "session-1", receiverId } });
  assert.ok(h.errors.some((error) => /Stale or replayed/.test(error.message)));
  h.receiver.stop();
});

test("receiver rejects replayed challenge, receiver substitution, cross-session and write grants", () => {
  const h = receiverHarness();
  h.receiver.start();
  const receiverId = h.receiver.getSnapshot().receiverId;
  const senderId = "platform-sender-1";
  h.bus.onMessage({ senderId, data: { protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.hello", world, presenterId } });
  const challenge = h.sent.at(-1).message;
  const handshake = {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.handshake",
    sessionId: "session-1", receiverId, challengeId: challenge.challengeId, nonce: challenge.nonce,
    world, presenterId, permissions: ["world.read", "world.write"], expiresAt: new Date(20_000).toISOString(),
  };
  h.bus.onMessage({ senderId, data: handshake });
  assert.ok(h.errors.some((error) => /read-only/.test(error.message)));
  h.bus.onMessage({ senderId, data: { ...handshake, permissions: ["world.read"], receiverId: "other-tv" } });
  assert.ok(h.errors.some((error) => /binding/.test(error.message)));
  h.bus.onMessage({ senderId, data: { ...handshake, permissions: ["world.read"] } });
  assert.equal(h.receiver.getSnapshot().activeSessions, 1);
  h.bus.onMessage({ senderId, data: { ...handshake, permissions: ["world.read"] } });
  assert.ok(h.errors.some((error) => /No pending receiver-bound challenge/.test(error.message)));
  h.bus.onMessage({ senderId, data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "world.update",
    sessionId: "other-session", receiverId, ...validView(8),
  }});
  assert.ok(h.errors.some((error) => /escaped its bound session/.test(error.message)));
  h.bus.onMessage({ senderId: "platform-sender-2", data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "world.update",
    sessionId: "session-1", receiverId, ...validView(9),
  }});
  assert.ok(h.errors.some((error) => /absent, expired or revoked/.test(error.message)));
  h.receiver.stop();
});

test("disconnect revokes sender session; reconnect creates a new handshake and session", async () => {
  const h = senderHarness();
  await h.sender.start();
  const first = h.context.current;
  first.listener(CAST_NAMESPACE, {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "receiver.challenge",
    receiverId: "tv-instance-1", challengeId: "c1", nonce: "n1",
    expiresAt: new Date(20_000).toISOString(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const firstHandshake = h.sent.find((message) => message.type === "sender.handshake");
  first.listener(CAST_NAMESPACE, {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "session.accepted",
    sessionId: firstHandshake.sessionId, receiverId: "tv-instance-1", world,
    permissions: ["world.read"], expiresAt: new Date(15_000).toISOString(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  await h.sender.stop();
  assert.equal(h.sender.getSnapshot().state, "disconnected");
  assert.equal(first.ended, true);
  await h.sender.start();
  const second = h.context.current;
  assert.notEqual(second, first);
  second.listener(CAST_NAMESPACE, {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "receiver.challenge",
    receiverId: "tv-instance-2", challengeId: "c2", nonce: "n2",
    expiresAt: new Date(20_000).toISOString(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const secondHandshake = h.sent.filter((message) => message.type === "sender.handshake").at(-1);
  assert.notEqual(secondHandshake.sessionId, firstHandshake.sessionId);
  assert.equal(secondHandshake.receiverId, "tv-instance-2");
  h.sender.destroy();
});

test("source boundary contains no PC listener, custom discovery daemon or PC WebSocket server", () => {
  const source = readFileSync(new URL("../src/render/cast-transport.js", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
  const receiver = readFileSync(new URL("../services/vivo/web/cast-receiver/receiver.js", import.meta.url), "utf8");
  const forbidden = [
    /\b(?:http|https)\.createServer\s*\(/i,
    /\bnet\.createServer\s*\(/i,
    /\bdgram\.createSocket\s*\(/i,
    /\b(?:server|httpServer|wsServer)\.listen\s*\(/i,
    /\bWebSocketServer\b/i,
    /\b(?:bonjour|multicast-dns|node-ssdp)\b/i,
  ];
  for (const pattern of forbidden) {
    assert.equal(pattern.test(source), false, `Cast transport introduced prohibited network primitive: ${pattern}`);
    assert.equal(pattern.test(receiver), false, `Cast receiver introduced prohibited network primitive: ${pattern}`);
  }
  assert.match(receiver, /createCastReceiver/);
  assert.doesNotMatch(receiver, /Tailscale|tailnet|receiverCredential|privateKey|refreshToken|DOCKER_HOST|docker\.sock|2375|wss?:\/\//i);
  assert.doesNotMatch(source, /DOCKER_HOST|docker\.sock|2375|wss?:\/\//i);
});

test("receiver shell loads the official CAF receiver SDK and does not embed secrets", () => {
  const html = readFileSync(new URL("../services/vivo/web/cast-receiver/index.html", import.meta.url), "utf8");
  assert.match(html, /gstatic\.com\/cast\/sdk\/libs\/caf_receiver\/v3\/cast_receiver_framework\.js/);
  assert.match(html, /receiver\.js/);
  assert.doesNotMatch(html, /clientSecret|privateKey|refreshToken|serviceAccountKey/i);
});

test("receiver expires idle sessions and revokes their capabilities", () => {
  let clock = 1_000;
  const h = receiverHarness(() => clock);
  h.receiver.start();
  const receiverId = h.receiver.getSnapshot().receiverId;
  const senderId = "platform-sender-expiring";
  h.bus.onMessage({ senderId, data: { protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.hello", world, presenterId } });
  const challenge = h.sent.at(-1).message;
  h.bus.onMessage({ senderId, data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.handshake",
    sessionId: "session-expiring", receiverId, challengeId: challenge.challengeId, nonce: challenge.nonce,
    world, presenterId, permissions: ["world.read"], expiresAt: new Date(10_000).toISOString(),
  }});
  assert.equal(h.receiver.getSnapshot().activeSessions, 1);
  clock = 11_000;
  h.bus.onMessage({ senderId, data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "world.snapshot",
    sessionId: "session-expiring", receiverId, ...validView(1),
  }});
  assert.equal(h.receiver.getSnapshot().activeSessions, 0);
  assert.ok(h.states.some((state) => state.state === "revoked" && state.reason === "session-expired"));
  h.receiver.stop();
});

test("sender SDK loader uses only the official Google Cast sender script", async () => {
  const scope = {};
  let appended = null;
  const documentRoot = {
    head: { append(script) { appended = script; scope.cast = { framework: { CastContext: {} } }; script.onload(); } },
    createElement() { return { dataset: {} }; },
  };
  const loaded = await loadGoogleCastSenderSdk({ documentRoot, scope });
  assert.equal(loaded, scope.cast);
  assert.equal(appended.src, "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1");
  assert.equal(appended.async, true);
});

test("ViewContext rejects inconsistent camera authority and malformed coordinates", async () => {
  const h = senderHarness();
  await h.sender.start();
  await assert.rejects(
    h.sender.publishView({ ...validView(1), cameraAuthority: "presenter", cameraMode: "independent" }),
    /authority and camera mode must agree/,
  );
  await assert.rejects(
    h.sender.publishView({ ...validView(1), camera: { position: [1, 2], target: [0, 0, 0] } }),
    /finite numeric coordinates/,
  );
  h.sender.destroy();
});

test("sender expires its local capability and refuses further world publication", async () => {
  let clock = 1_000;
  const h = senderHarness(() => clock);
  await h.sender.start();
  const session = h.context.current;
  session.listener(CAST_NAMESPACE, {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "receiver.challenge",
    receiverId: "tv-expiry", challengeId: "challenge-expiry", nonce: "nonce-expiry",
    expiresAt: new Date(20_000).toISOString(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const handshake = h.sent.find((message) => message.type === "sender.handshake");
  session.listener(CAST_NAMESPACE, {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "session.accepted",
    sessionId: handshake.sessionId, receiverId: "tv-expiry", world,
    permissions: ["world.read"], expiresAt: new Date(15_000).toISOString(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.sender.getSnapshot().state, "ready");
  clock = 16_000;
  assert.equal(await h.sender.publishView(validView(1)), false);
  assert.equal(h.sender.getSnapshot().state, "disconnected");
  h.sender.destroy();
});

test("receiver revokes a sender when the Cast platform reports departure", () => {
  const h = receiverHarness();
  h.receiver.start();
  const receiverId = h.receiver.getSnapshot().receiverId;
  const senderId = "platform-sender-leaving";
  h.bus.onMessage({ senderId, data: { protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.hello", world, presenterId } });
  const challenge = h.sent.at(-1).message;
  h.bus.onMessage({ senderId, data: {
    protocol: CAST_PROTOCOL, protocolVersion: 1, type: "sender.handshake",
    sessionId: "session-leaving", receiverId, challengeId: challenge.challengeId, nonce: challenge.nonce,
    world, presenterId, permissions: ["world.read"], expiresAt: new Date(20_000).toISOString(),
  }});
  h.listeners.get("sender-disconnected")({ senderId });
  assert.equal(h.receiver.getSnapshot().activeSessions, 0);
  assert.ok(h.states.some((state) => state.state === "revoked" && state.reason === "sender-disconnected"));
  h.receiver.stop();
});
