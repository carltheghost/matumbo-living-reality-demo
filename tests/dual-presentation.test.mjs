import test from "node:test";
import assert from "node:assert/strict";
import { createDualPresentationController } from "../src/presentation/dual-path.js";

test("unified Project to TV uses Cast when available", async () => {
  let connected = false;
  const controller = createDualPresentationController({
    castSender: {
      async initialize() {},
      async connect() { connected = true; },
      async disconnect() { connected = false; },
    },
    async startQrPresentation() { throw new Error("QR should not start"); },
  });
  await controller.initialize();
  const result = await controller.projectToTv();
  assert.equal(result.path, "cast");
  assert.equal(controller.getSnapshot().activePath, "cast");
});

test("unified Project to TV falls back to QR after Cast is unavailable or canceled", async () => {
  let qrStarted = false;
  const qr = { tvUrl: "https://world.example/lens/receive#pair", expiresAt: Date.now() + 600000,
    client: { async connect() { qrStarted = true; }, async close() {} } };
  const controller = createDualPresentationController({
    castSender: {
      async initialize() {},
      async connect() { throw new Error("CAST_NO_RECEIVER"); },
      async disconnect() {},
    },
    async startQrPresentation() { return qr; },
  });
  await controller.initialize();
  const result = await controller.projectToTv();
  assert.equal(result.path, "qr");
  assert.equal(qrStarted, true);
  assert.equal(controller.getSnapshot().activePath, "qr");
  await controller.disconnect();
  assert.equal(controller.getSnapshot().connected, false);
});

test("unified Project to TV reports manual fallback if both transports fail", async () => {
  const states = [];
  const controller = createDualPresentationController({
    castSender: { async initialize() {}, async connect() { throw new Error("no-cast"); }, async disconnect() {} },
    async startQrPresentation() { throw new Error("relay-offline"); },
    onState: (snapshot) => states.push(snapshot.state),
  });
  await controller.initialize();
  await assert.rejects(controller.projectToTv(), /relay-offline/);
  assert.ok(states.includes("manual-fallback"));
});
