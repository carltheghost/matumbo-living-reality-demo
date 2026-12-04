import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/cast-transport/messages.v1.json", import.meta.url), "utf8"));
const messages = fixture.messages;
const byType = (type) => messages.find((message) => message.type === type);
const forbiddenCredentialKeys = /"(?:clientSecret|privateKey|refreshToken|serviceAccountKey|receiverCredential)"\s*:/i;

test("Cast preparation fixtures are explicitly provisional and test-only", () => {
  assert.equal(fixture.fixtureOnly, true);
  assert.equal(fixture.status, "provisional-until-M1-contract-freeze");
  assert.equal(fixture.protocol, "matumbo.cast.transport");
  assert.equal(fixture.protocolVersion, 1);
});

test("receiver handshake binds one receiver, fresh challenge, pinned world and short-lived read-only session", () => {
  const challenge = byType("receiver.challenge");
  const handshake = byType("sender.handshake");
  assert.ok(challenge?.receiverId);
  assert.ok(challenge?.challengeId);
  assert.ok(challenge?.nonce);
  assert.ok(Date.parse(challenge.expiresAt) > Date.parse(challenge.issuedAt));
  assert.equal(handshake.receiverId, challenge.receiverId);
  assert.equal(handshake.challengeId, challenge.challengeId);
  assert.equal(handshake.nonce, challenge.nonce);
  assert.equal(handshake.proof.scheme, "one-time-challenge-proof");
  assert.equal(handshake.world.worldId, "matumbo-world-fixture-01");
  assert.equal(handshake.world.worldVersion, "world-version-fixture-01");
  assert.deepEqual(handshake.permissions, ["world.read"]);
  assert.ok(Date.parse(handshake.expiresAt) > Date.parse(challenge.issuedAt));
});

test("world snapshot and updates preserve canonical identity and monotonic view revision", () => {
  const handshake = byType("sender.handshake");
  const snapshot = byType("world.snapshot");
  const update = byType("world.update");
  for (const message of [snapshot, update]) {
    assert.equal(message.sessionId, handshake.sessionId);
    assert.equal(message.receiverId, handshake.receiverId);
    assert.deepEqual(message.world, handshake.world);
    assert.equal(message.presenterId, handshake.presenterId);
    assert.ok(["presenter", "independent-view"].includes(message.cameraAuthority));
    assert.ok(["follow-presenter", "independent"].includes(message.cameraMode));
    assert.ok(Number.isSafeInteger(message.viewRevision));
    assert.ok(message.selectedObjectId);
    assert.match(message.semantics, /^read-only-/);
  }
  assert.ok(update.viewRevision > snapshot.viewRevision);
});

test("disconnect revokes the session and reconnect requires a fresh challenge and session", () => {
  const first = byType("sender.handshake");
  const disconnect = byType("session.disconnect");
  const reconnect = byType("sender.reconnect");
  assert.equal(disconnect.sessionId, first.sessionId);
  assert.equal(disconnect.revokeCapability, true);
  assert.equal(reconnect.previousSessionId, first.sessionId);
  assert.notEqual(reconnect.newSessionId, first.sessionId);
  assert.notEqual(reconnect.challengeId, byType("receiver.challenge").challengeId);
  assert.notEqual(reconnect.nonce, byType("receiver.challenge").nonce);
  assert.equal(reconnect.semantics, "fresh-handshake-no-session-resurrection");
  assert.deepEqual(reconnect.permissions, ["world.read"]);
});


test("replayed challenges, receiver substitution and cross-session updates fail closed", () => {
  const handshake = byType("sender.handshake");
  const replay = fixture.negativeCases.find((entry) => entry.type === "replayed-handshake");
  const receiverMismatch = fixture.negativeCases.find((entry) => entry.type === "receiver-binding-mismatch");
  const crossSession = fixture.negativeCases.find((entry) => entry.type === "cross-session-update");
  const expired = fixture.negativeCases.find((entry) => entry.type === "expired-session");
  const revoked = fixture.negativeCases.find((entry) => entry.type === "revoked-session");
  assert.equal(replay.expected, "reject");
  assert.equal(replay.reason, "challenge-already-consumed");
  assert.equal(replay.challengeId, handshake.challengeId);
  assert.equal(replay.nonce, handshake.nonce);
  assert.equal(receiverMismatch.expected, "reject");
  assert.equal(receiverMismatch.reason, "receiver-binding-mismatch");
  assert.notEqual(receiverMismatch.receiverId, handshake.receiverId);
  assert.equal(crossSession.expected, "reject");
  assert.equal(crossSession.reason, "session-isolation");
  assert.notEqual(crossSession.sessionId, handshake.sessionId);
  assert.equal(expired.expected, "reject");
  assert.equal(expired.reason, "session-expired");
  assert.equal(revoked.expected, "reject");
  assert.equal(revoked.reason, "capability-revoked");
});

test("fixtures contain no persistent receiver credentials or Tailscale route", () => {
  const serialized = JSON.stringify(fixture);
  assert.equal(forbiddenCredentialKeys.test(serialized), false);
  assert.equal(fixture.securityBoundary.persistentReceiverCredentials, false);
  assert.equal(fixture.securityBoundary.castRoutedIntoTailscale, false);
  assert.equal(fixture.securityBoundary.pcListener, false);
  assert.equal(fixture.securityBoundary.customPcDiscovery, false);
  assert.equal(fixture.securityBoundary.exposedDocker, false);
  assert.equal(fixture.securityBoundary.unauthenticatedTvPcWebSocket, false);
  assert.equal(
    fixture.securityBoundary.discovery,
    "platform-managed-phone-to-explicitly-selected-receiver-only",
  );
});

function sourceFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:m?js|cjs|ts)$/.test(entry.name) ? [path] : [];
  });
}

test("future Cast adapter source cannot add PC listeners, custom discovery or a PC WebSocket server", () => {
  const roots = [
    new URL("../src/render/cast/", import.meta.url).pathname,
    new URL("../src/cast/", import.meta.url).pathname,
    new URL("../services/vivo/web/cast/", import.meta.url).pathname,
  ];
  const forbidden = [
    /\b(?:http|https)\.createServer\s*\(/i,
    /\bnet\.createServer\s*\(/i,
    /\bdgram\.createSocket\s*\(/i,
    /\b(?:server|httpServer|wsServer)\.listen\s*\(/i,
    /\bWebSocketServer\b/i,
    /\b(?:bonjour|multicast-dns|node-ssdp)\b/i,
  ];
  const inspected = roots.flatMap(sourceFiles);
  for (const path of inspected) {
    const source = readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|\s)\/\/.*$/gm, "");
    for (const pattern of forbidden) {
      assert.equal(pattern.test(source), false, `${path} contains prohibited PC network primitive: ${pattern}`);
    }
  }
});
