import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createRelayAesGcmCodec, createPresentationRelayRoom,
} from "../src/presentation/relay-client.js";
import { parseRelayFragment, createRelayEnvelope, parseRelayEnvelope } from "../src/presentation/relay-protocol.js";

test("QR relay E2E codec encrypts and authenticates payloads", async () => {
  const encryptionKey = "A".repeat(43);
  const sender = await createRelayAesGcmCodec({ encryptionKey, room: "B".repeat(24), cryptoProvider: webcrypto });
  const receiver = await createRelayAesGcmCodec({ encryptionKey, room: "B".repeat(24), cryptoProvider: webcrypto });
  const ciphertext = await sender.seal({ type: "view.update", viewRevision: 4, selectedObjectId: "lens" });
  assert.notEqual(ciphertext.includes("selectedObjectId"), true);
  assert.deepEqual(await receiver.open(ciphertext), {
    type: "view.update", viewRevision: 4, selectedObjectId: "lens",
  });
  const wrongKey = await createRelayAesGcmCodec({ encryptionKey: "C".repeat(43), room: "B".repeat(24), cryptoProvider: webcrypto });
  await assert.rejects(wrongKey.open(ciphertext));
});

test("QR fragment keeps relay join credential and E2E key in URL fragment", () => {
  const room = "A".repeat(24);
  const join = "B".repeat(43);
  const key = "C".repeat(43);
  assert.deepEqual(parseRelayFragment("#" + new URLSearchParams({ room, join, key })), { room, join, key });
  assert.throws(() => parseRelayFragment("#room=" + room + "&join=" + join), /INVALID/);
});

test("relay envelope is versioned and bounded", () => {
  const message = createRelayEnvelope("view.update", { ciphertext: "encrypted-payload" });
  assert.deepEqual(parseRelayEnvelope(JSON.stringify(message)), message);
  assert.throws(() => parseRelayEnvelope({ schema: "wrong", type: "x", payload: {} }), /INVALID/);
});

test("phone creates raw credentials locally and sends only credential hashes to hosted room API", async () => {
  let requestBody = null;
  const result = await createPresentationRelayRoom({
    apiUrl: "https://relay.example.test",
    tvOrigin: "https://world.example.test",
    ownerAccessToken: "owner-auth-token",
    cryptoProvider: webcrypto,
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return new Response(JSON.stringify({ room: requestBody.room, expiresAt: Date.now() + 600000 }), { status: 201 });
    },
  });
  assert.equal(requestBody.presenterHash.length, 64);
  assert.equal(requestBody.receiverHash.length, 64);
  assert.equal("presenterCredential" in requestBody, false);
  assert.equal("receiverCredential" in requestBody, false);
  assert.equal(result.tvUrl.includes(result.encryptionKey), true);
  assert.equal(result.tvUrl.includes(result.receiverCredential), true);
  assert.equal(result.tvUrl.includes("#"), true);
});
