import test from "node:test";
import assert from "node:assert/strict";
import { createTestPresentationAdapter } from "../src/cast/test-presentation-adapter.js";

test("test presentation adapter accepts only the pinned read-only world", async () => {
  const adapter = createTestPresentationAdapter({ worldId: "world-1", worldVersion: "v1" });
  await assert.rejects(adapter.attach({
    session: { sessionId: "s1", worldId: "world-2", worldVersion: "v1" },
    receiverId: "receiver-1",
    readOnly: true,
  }), /WORLD_BINDING_MISMATCH/);
  await assert.rejects(adapter.attach({
    session: { sessionId: "s1", worldId: "world-1", worldVersion: "v1" },
    receiverId: "receiver-1",
    readOnly: false,
  }), /READ_ONLY/);
  await adapter.attach({
    session: { sessionId: "s1", worldId: "world-1", worldVersion: "v1" },
    receiverId: "receiver-1",
    readOnly: true,
  });
  const snapshot = await adapter.acceptSnapshot({
    worldId: "world-1", worldVersion: "v1", sessionId: "s1",
    viewRevision: 0, selectedObjectId: null,
  });
  assert.equal(snapshot.viewRevision, 0);
  assert.equal(adapter.getSnapshot().fixtureOnly, true);
});

test("test adapter enforces monotonic ViewContext updates and detaches cleanly", async () => {
  const adapter = createTestPresentationAdapter({ worldId: "world-1", worldVersion: "v1" });
  await adapter.attach({
    session: { sessionId: "s1", worldId: "world-1", worldVersion: "v1" },
    receiverId: "receiver-1",
    readOnly: true,
  });
  await adapter.acceptSnapshot({
    worldId: "world-1", worldVersion: "v1", sessionId: "s1",
    viewRevision: 4, selectedObjectId: null,
  });
  await assert.rejects(adapter.applyViewUpdate({
    worldId: "world-1", worldVersion: "v1", sessionId: "s1",
    baseRevision: 3, viewRevision: 5, selectedObjectId: "lens",
  }), /STALE_OR_UNBOUND/);
  const updated = await adapter.applyViewUpdate({
    worldId: "world-1", worldVersion: "v1", sessionId: "s1",
    baseRevision: 4, viewRevision: 5, selectedObjectId: "lens",
  });
  assert.equal(updated.selectedObjectId, "lens");
  await adapter.detach({ reason: "test-complete" });
  assert.equal(adapter.getSnapshot().connected, false);
  assert.equal(adapter.getSnapshot().snapshot, null);
});
