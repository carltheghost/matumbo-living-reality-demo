import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { test } from "node:test";
import {
  SESSION_CONTRACT_VERSION,
  createSessionContract,
} from "../src/contracts/session-contract.js";

function makePair({ role = "presenter", permissions = { controlView: true, select: true }, ttlMs = 5000 } = {}) {
  let clock = 1_800_000_000_000;
  const now = () => clock;
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto, now });
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-1", cryptoProvider: webcrypto, now });
  return {
    owner, receiver, now,
    advance(ms) { clock += ms; },
    async establish() {
      const issued = await owner.issueSession({
        worldId: "world-1", worldVersion: "version-7", receiverId: "receiver-1",
        endpoint: "google-cast", binding: { method: "cast-platform", assurance: "platform-session" }, role, permissions, ttlMs,
      });
      await receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
      const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
      const receiverProof = await receiver.createHandshakeProof(issued.session.sessionId, challenge);
      await owner.verifyHandshakeProof(issued.session.sessionId, challenge, receiverProof);
      const ownerProof = await owner.createHandshakeProof(issued.session.sessionId, challenge);
      await receiver.verifyHandshakeProof(issued.session.sessionId, challenge, ownerProof);
      const acknowledgment = await receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge);
      await owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, acknowledgment);
      return issued;
    },
  };
}

test("issueSession preserves the supplied Cast binding in the public session", async () => {
  const owner = createSessionContract({
    endpointRole: "owner",
    identity: "owner-1",
    cryptoProvider: webcrypto,
  });
  const binding = {
    method: "cast-platform",
    assurance: "platform-session",
  };

  const issued = await owner.issueSession({
    worldId: "world-1",
    worldVersion: "version-7",
    receiverId: "receiver-1",
    endpoint: "google-cast",
    binding,
    role: "viewer",
  });

  assert.deepEqual(issued.session.binding, binding);
  assert.equal(issued.session.endpoint, "google-cast");
  assert.equal(issued.session.receiverId, "receiver-1");
});

test("SessionContract v1 completes a two-endpoint authenticated handshake without exposing pairing material in the session", async () => {
  const pair = makePair();
  const issued = await pair.establish();
  const schema = JSON.parse(await readFile(new URL("../schemas/matumbo.session-contract.v1.schema.json", import.meta.url), "utf8"));
  assert.equal(schema.properties.version.const, SESSION_CONTRACT_VERSION);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(Object.keys(issued.session).sort(), [...schema.required].sort());
  assert.equal(schema.properties.binding.properties.method.enum.includes("qr-relay"), true);
  assert.equal(schema.allOf[0].then.properties.permissions.properties.controlView.const, false);
  assert.equal(issued.session.version, SESSION_CONTRACT_VERSION);
  assert.equal(issued.session.worldId, "world-1");
  assert.equal(issued.session.worldVersion, "version-7");
  assert.equal(issued.session.receiverId, "receiver-1");
  assert.deepEqual(issued.session.binding, { method: "cast-platform", assurance: "platform-session" });
  assert.equal(issued.session.role, "presenter");
  assert.equal(issued.session.permissions.editWorld, false);
  assert.equal(issued.session.permissions.executeMission, false);
  assert.equal("pairingSecret" in issued.session, false);
  assert.equal(pair.owner.getSession(issued.session.sessionId).handshakeComplete, true);
  assert.equal(pair.receiver.getSession(issued.session.sessionId).handshakeComplete, true);
  assert.equal(pair.receiver.assertCanRender(issued.session.sessionId).worldVersion, "version-7");
});

test("commands are authenticated, permission-checked, pinned to the world and receiver, and sequence-bound", async () => {
  const pair = makePair();
  const issued = await pair.establish();
  const command = await pair.owner.createCommand(issued.session.sessionId, {
    commandId: "camera-1", action: "view.update", payload: { viewRevision: 1, cameraMode: "shared" },
  });
  const receipt = await pair.receiver.authorizeCommand(command);
  assert.equal(receipt.authorized, true);
  assert.equal(receipt.permission, "controlView");

  await assert.rejects(pair.receiver.authorizeCommand(command), /COMMAND_SEQUENCE_INVALID|COMMAND_REPLAY_REJECTED/);
  const second = await pair.owner.createCommand(issued.session.sessionId, {
    commandId: "select-1", action: "view.select", payload: { selectedObjectId: "object-9" },
  });
  await assert.rejects(pair.receiver.authorizeCommand({ ...second, receiverId: "other-receiver" }), /COMMAND_RECEIVER_MISMATCH/);
  await assert.rejects(pair.receiver.authorizeCommand({ ...second, worldVersion: "stale-version" }), /COMMAND_WORLD_MISMATCH/);
  await assert.rejects(pair.receiver.authorizeCommand({ ...second, payload: { selectedObjectId: "forged" } }), /COMMAND_AUTHENTICATION_FAILED/);
  assert.equal((await pair.receiver.authorizeCommand(second)).authorized, true);
});

test("concurrent command creation and authorization preserve one strict sequence", async () => {
  const pair = makePair();
  const issued = await pair.establish();
  const commands = await Promise.all([
    pair.owner.createCommand(issued.session.sessionId, { commandId: "parallel-a", action: "view.snapshot" }),
    pair.owner.createCommand(issued.session.sessionId, { commandId: "parallel-b", action: "view.snapshot" }),
  ]);
  assert.deepEqual(commands.map(command => command.sequence), [1, 2]);
  const receipts = await Promise.all(commands.map(command => pair.receiver.authorizeCommand(command)));
  assert.deepEqual(receipts.map(receipt => receipt.sequence), [1, 2]);
});

test("viewer defaults are read-only and cannot create presenter commands", async () => {
  const pair = makePair({ role: "viewer", permissions: {} });
  const issued = await pair.establish();
  assert.equal(issued.session.permissions.view, true);
  assert.equal(issued.session.permissions.controlView, false);
  assert.equal(issued.session.permissions.select, false);
  await assert.rejects(pair.owner.createCommand(issued.session.sessionId, {
    commandId: "move-camera", action: "view.update",
  }), /COMMAND_PERMISSION_DENIED/);
  await assert.rejects(pair.owner.createCommand(issued.session.sessionId, {
    commandId: "select-object", action: "view.select",
  }), /COMMAND_PERMISSION_DENIED/);
  assert.throws(() => pair.owner.issueSession({
    worldId: "world-1", worldVersion: "version-7", receiverId: "receiver-1", binding: { method: "cast-platform", assurance: "platform-session" },
    role: "viewer", permissions: { editWorld: true },
  }), /Unknown or invalid permission|Role cannot be granted permission/);
});

test("owner may grant a viewer bounded inspection without granting camera control", async () => {
  const pair = makePair({ role: "viewer", permissions: { inspect: true, select: true } });
  const issued = await pair.establish();
  assert.equal(issued.session.permissions.inspect, true);
  assert.equal(issued.session.permissions.select, true);
  assert.equal(issued.session.permissions.controlView, false);
  const inspect = await pair.owner.createCommand(issued.session.sessionId, {
    commandId: "inspect-1", action: "view.inspect", payload: { selectedObjectId: "object-1" },
  });
  assert.equal((await pair.receiver.authorizeCommand(inspect)).permission, "inspect");
  await assert.rejects(pair.owner.createCommand(issued.session.sessionId, {
    commandId: "camera-1", action: "view.update",
  }), /COMMAND_PERMISSION_DENIED/);
});

test("a receiver cannot render or authorize commands before both handshake proofs verify", async () => {
  let clock = 1_800_000_000_000;
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto, now: () => clock });
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-1", cryptoProvider: webcrypto, now: () => clock });
  const issued = await owner.issueSession({ worldId: "world-1", worldVersion: "v1", receiverId: "receiver-1", binding: { method: "cast-platform", assurance: "platform-session" } });
  await receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
  const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
  const pendingProof = await receiver.createHandshakeProof(issued.session.sessionId, challenge);
  assert.throws(() => receiver.assertCanRender(issued.session.sessionId), /HANDSHAKE_REQUIRED/);
  await assert.rejects(receiver.authorizeCommand({
    sessionId: issued.session.sessionId, receiverId: "receiver-1",
    worldVersion: "v1", commandId: "pre-auth", sequence: 1, action: "view.snapshot", payload: null,
    proof: pendingProof.proof,
  }), /HANDSHAKE_REQUIRED/);
  const forged = { ...pendingProof, endpointRole: "owner" };
  await assert.rejects(owner.verifyHandshakeProof(issued.session.sessionId, challenge, forged), /HANDSHAKE_PEER_MISMATCH/);
  // The forged peer check did not consume the original, one-use receiver proof.
  await owner.verifyHandshakeProof(issued.session.sessionId, challenge, pendingProof);
  const ownerProof = await owner.createHandshakeProof(issued.session.sessionId, challenge);
  await assert.rejects(owner.createCommand(issued.session.sessionId, {
    commandId: "owner-before-ack", action: "view.snapshot",
  }), /HANDSHAKE_REQUIRED/);
  await receiver.verifyHandshakeProof(issued.session.sessionId, challenge, ownerProof);
  assert.equal(receiver.assertCanRender(issued.session.sessionId).worldId, "world-1");
  await assert.rejects(owner.createCommand(issued.session.sessionId, {
    commandId: "owner-before-ack-2", action: "view.snapshot",
  }), /HANDSHAKE_REQUIRED/);
  const acknowledgment = await receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge);
  await owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, acknowledgment);
  assert.equal(owner.getSession(issued.session.sessionId).handshakeComplete, true);
});

test("receiver binding and pinned world identity are checked during import and handshake", async () => {
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto });
  const wrongReceiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-2", cryptoProvider: webcrypto });
  const issued = await owner.issueSession({ worldId: "world-1", worldVersion: "v1", receiverId: "receiver-1", binding: { method: "cast-platform", assurance: "platform-session" } });
  await assert.rejects(wrongReceiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret }), /SESSION_RECEIVER_MISMATCH/);
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-1", cryptoProvider: webcrypto });
  await receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
  const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
  await assert.rejects(receiver.createHandshakeProof(issued.session.sessionId, { ...challenge, worldVersion: "other" }), /HANDSHAKE_BINDING_MISMATCH/);
});

test("handshake cryptographically binds role and permissions against transit tampering", async () => {
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto });
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-1", cryptoProvider: webcrypto });
  const issued = await owner.issueSession({
    worldId: "world-1", worldVersion: "v1", receiverId: "receiver-1", binding: { method: "cast-platform", assurance: "platform-session" },
    role: "viewer", permissions: {},
  });
  const escalated = {
    ...issued.session,
    role: "presenter",
    permissions: { view: true, controlView: true, independentView: false, select: false, inspect: true, editWorld: false, executeMission: false },
  };
  await receiver.acceptSession({ session: escalated, pairingSecret: issued.pairingSecret });
  const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
  await assert.rejects(receiver.createHandshakeProof(issued.session.sessionId, challenge), /HANDSHAKE_BINDING_MISMATCH/);
});

test("tampered handshake proofs fail and challenges expire", async () => {
  let clock = 1_800_000_000_000;
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto, now: () => clock });
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-1", cryptoProvider: webcrypto, now: () => clock });
  const issued = await owner.issueSession({ worldId: "world-1", worldVersion: "v1", receiverId: "receiver-1", binding: { method: "cast-platform", assurance: "platform-session" } });
  await receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
  const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
  const proof = await receiver.createHandshakeProof(issued.session.sessionId, challenge);
  const tampered = { ...proof, proof: (proof.proof.startsWith("A") ? "B" : "A") + proof.proof.slice(1) };
  await assert.rejects(owner.verifyHandshakeProof(issued.session.sessionId, challenge, tampered), /HANDSHAKE_PROOF_INVALID/);
  clock += 31_000;
  // Test expiry at verification; generating that local proof again is a replay.
  await assert.rejects(owner.verifyHandshakeProof(issued.session.sessionId, challenge, proof), /HANDSHAKE_CHALLENGE_EXPIRED_OR_INVALID/);
});

test("owner revocation is authenticated, receiver-enforced and replay-protected", async () => {
  const pair = makePair();
  const issued = await pair.establish();
  const notice = await pair.owner.createRevocationNotice(issued.session.sessionId, "owner-revoked");
  const tampered = { ...notice, receiverId: "attacker" };
  await assert.rejects(pair.receiver.applyRevocationNotice(tampered), /REVOCATION_BINDING_INVALID/);
  const forgedProof = { ...notice, proof: (notice.proof.startsWith("A") ? "B" : "A") + notice.proof.slice(1) };
  await assert.rejects(pair.receiver.applyRevocationNotice(forgedProof), /REVOCATION_AUTHENTICATION_FAILED/);
  assert.equal(await pair.receiver.applyRevocationNotice(notice), true);
  assert.equal(pair.receiver.getSession(issued.session.sessionId).state, "revoked");
  await assert.rejects(pair.receiver.applyRevocationNotice(notice), /SESSION_REVOKED/);
  assert.throws(() => pair.receiver.authorizeCommand({ sessionId: issued.session.sessionId }), /SESSION_REVOKED/);
  assert.equal(pair.owner.revokeSession(issued.session.sessionId), true);
  assert.equal(pair.owner.getSession(issued.session.sessionId).state, "revoked");
});

test("handshake proofs and acknowledgements cannot be replayed", async () => {
  const pair = makePair();
  const issued = await pair.owner.issueSession({
    worldId: "world-1", worldVersion: "version-7", receiverId: "receiver-1",
    endpoint: "google-cast", binding: { method: "cast-platform", assurance: "platform-session" },
    role: "presenter", permissions: { controlView: true },
  });
  await pair.receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
  const challenge = pair.owner.createHandshakeChallenge(issued.session.sessionId);
  const receiverProof = await pair.receiver.createHandshakeProof(issued.session.sessionId, challenge);
  await assert.rejects(pair.receiver.createHandshakeProof(issued.session.sessionId, challenge), /HANDSHAKE_LOCAL_PROOF_REPLAY_REJECTED/);
  await pair.owner.verifyHandshakeProof(issued.session.sessionId, challenge, receiverProof);
  await assert.rejects(pair.owner.verifyHandshakeProof(issued.session.sessionId, challenge, receiverProof), /HANDSHAKE_PEER_PROOF_REPLAY_REJECTED/);
  const ownerProof = await pair.owner.createHandshakeProof(issued.session.sessionId, challenge);
  await pair.receiver.verifyHandshakeProof(issued.session.sessionId, challenge, ownerProof);
  const ack = await pair.receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge);
  await assert.rejects(pair.receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge), /HANDSHAKE_ACK_REPLAY_REJECTED/);
  await pair.owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, ack);
  await assert.rejects(pair.owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, ack), /HANDSHAKE_ACK_REPLAY_REJECTED/);
});

test("authenticated revocation remains valid when delivery is delayed but session is still live", async () => {
  const pair = makePair({ ttlMs: 120_000 });
  const issued = await pair.establish();
  const notice = await pair.owner.createRevocationNotice(issued.session.sessionId, "owner-revoked");
  pair.advance(31_000);
  assert.equal(await pair.receiver.applyRevocationNotice(notice), true);
  assert.equal(pair.receiver.getSession(issued.session.sessionId).state, "revoked");
});

test("expired sessions fail closed on both endpoints", async () => {
  const pair = makePair({ ttlMs: 2000 });
  const issued = await pair.establish();
  pair.advance(2000);
  assert.equal(pair.owner.getSession(issued.session.sessionId).state, "expired");
  assert.equal(pair.receiver.getSession(issued.session.sessionId).state, "expired");
  assert.throws(() => pair.owner.createCommand(issued.session.sessionId, {
    commandId: "after-expiry", action: "view.snapshot",
  }), /SESSION_EXPIRED/);
  assert.throws(() => pair.receiver.authorizeCommand({ sessionId: issued.session.sessionId }), /SESSION_EXPIRED/);
});

test("sessions and replay fences are isolated per receiver", async () => {
  let clock = 1_800_000_000_000;
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto, now: () => clock });
  const receiverA = createSessionContract({ endpointRole: "receiver", identity: "receiver-a", cryptoProvider: webcrypto, now: () => clock });
  const receiverB = createSessionContract({ endpointRole: "receiver", identity: "receiver-b", cryptoProvider: webcrypto, now: () => clock });
  const a = await owner.issueSession({ worldId: "world-1", worldVersion: "v1", receiverId: "receiver-a", binding: { method: "cast-platform", assurance: "platform-session" } });
  const b = await owner.issueSession({ worldId: "world-1", worldVersion: "v1", receiverId: "receiver-b", binding: { method: "cast-platform", assurance: "platform-session" } });
  await receiverA.acceptSession({ session: a.session, pairingSecret: a.pairingSecret });
  await receiverB.acceptSession({ session: b.session, pairingSecret: b.pairingSecret });
  for (const [issued, receiver] of [[a, receiverA], [b, receiverB]]) {
    const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
    const peer = await receiver.createHandshakeProof(issued.session.sessionId, challenge);
    await owner.verifyHandshakeProof(issued.session.sessionId, challenge, peer);
    const local = await owner.createHandshakeProof(issued.session.sessionId, challenge);
    await receiver.verifyHandshakeProof(issued.session.sessionId, challenge, local);
    const acknowledgment = await receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge);
    await owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, acknowledgment);
  }
  const commandA = await owner.createCommand(a.session.sessionId, { commandId: "a-1", action: "view.snapshot" });
  const commandB = await owner.createCommand(b.session.sessionId, { commandId: "b-1", action: "view.snapshot" });
  assert.equal((await receiverA.authorizeCommand(commandA)).sequence, 1);
  assert.equal((await receiverB.authorizeCommand(commandB)).sequence, 1);
  assert.throws(() => receiverB.authorizeCommand(commandA), /SESSION_UNKNOWN/);
});

test("one SessionContract supports QR relay using ephemeral key possession without platform attestation", async () => {
  let clock = 1_800_000_000_000;
  const now = () => clock;
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto, now });
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "tv-browser-ephemeral-1", cryptoProvider: webcrypto, now });
  const issued = await owner.issueSession({
    worldId: "world-1", worldVersion: "v1", receiverId: "tv-browser-ephemeral-1",
    endpoint: "projector",
    binding: { method: "qr-relay", assurance: "ephemeral-key-possession", relayAudience: "relay-prod" },
    role: "presenter", permissions: { controlView: true },
  });
  await receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
  const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
  const receiverProof = await receiver.createHandshakeProof(issued.session.sessionId, challenge);
  await owner.verifyHandshakeProof(issued.session.sessionId, challenge, receiverProof);
  const ownerProof = await owner.createHandshakeProof(issued.session.sessionId, challenge);
  await receiver.verifyHandshakeProof(issued.session.sessionId, challenge, ownerProof);
  const ack = await receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge);
  await owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, ack);
  assert.equal(receiver.assertCanRender(issued.session.sessionId).binding.method, "qr-relay");
  const command = await owner.createCommand(issued.session.sessionId, { commandId: "qr-view-1", action: "view.update", payload: { viewRevision: 1 } });
  assert.equal((await receiver.authorizeCommand(command)).authorized, true);
});

test("binding method, assurance and relay audience cannot be substituted", async () => {
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto });
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-1", cryptoProvider: webcrypto });
  const issued = await owner.issueSession({
    worldId: "world-1", worldVersion: "v1", receiverId: "receiver-1",
    binding: { method: "cast-platform", assurance: "platform-session" },
  });
  await assert.rejects(receiver.acceptSession({
    session: { ...issued.session, binding: { method: "qr-relay", assurance: "ephemeral-key-possession", relayAudience: "relay-prod" } },
    pairingSecret: issued.pairingSecret,
  }), /QR relay binding requires an eligible browser endpoint/);
  assert.equal(receiver.getSession(issued.session.sessionId), null);
  assert.throws(() => owner.issueSession({
    worldId: "world-1", worldVersion: "v1", receiverId: "receiver-1",
    binding: { method: "qr-relay", assurance: "platform-session", relayAudience: "relay-prod" },
  }), /QR relay binding/);
});

test("SessionContract source has no persistence, network listener, or discovery implementation", async () => {
  const source = await readFile(new URL("../src/contracts/session-contract.js", import.meta.url), "utf8");
  for (const forbidden of [/localStorage/, /sessionStorage/, /indexedDB/, /document\.cookie/, /fetch\s*\(/, /new\s+WebSocket/, /EventSource/, /RTCPeerConnection/, /createServer/, /listen\s*\(/]) {
    assert.equal(forbidden.test(source), false, "forbidden capability present: " + forbidden);
  }
});
