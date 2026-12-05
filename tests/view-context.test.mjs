import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import {
  VIEW_CONTEXT_SCHEMA,
  createViewContextSnapshot,
  createViewContextUpdate,
  applyViewContextUpdate,
  applyViewContextUpdates,
  assertViewContextPermission,
  VIEW_CONTEXT_READ_PERMISSION,
  VIEW_CONTEXT_CONTROL_PERMISSION,
} from "../src/domains/view-context.js";

const objectIndex = { worldVersion: "world-v42", objectIds: new Set(["lens", "wallet", "agent"]) };

function snapshot(overrides = {}) {
  return createViewContextSnapshot({
    worldId: "world:matumbo",
    worldVersion: "world-v42",
    sessionId: "session:cast-1",
    presenterId: "phone:tumbo",
    receiverId: "cast:living-room",
    cameraAuthority: "phone:tumbo",
    cameraMode: "presenter",
    viewRevision: 0,
    camera: {
      position: { x: 0, y: 10, z: 30 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      target: { x: 0, y: 1, z: 0 },
    },
    selectedObjectId: "lens",
    ...overrides,
  }, objectIndex);
}

test("creates an immutable, version-pinned ViewContext v1 snapshot", () => {
  const value = snapshot();
  assert.equal(value.schema, VIEW_CONTEXT_SCHEMA);
  assert.equal(value.worldVersion, "world-v42");
  assert.equal(value.cameraAuthority, "phone:tumbo");
  assert.equal(value.cameraMode, "presenter");
  assert.equal(value.viewRevision, 0);
  assert.equal(value.selectedObjectId, "lens");
  assert.ok(Object.isFrozen(value));
  assert.ok(Object.isFrozen(value.camera.position));
});

test("rejects a selection not present in the pinned world version", () => {
  assert.throws(() => snapshot({ selectedObjectId: "not-in-world-v42" }), /pinned world version/);
  assert.throws(() => createViewContextSnapshot({
    worldId: "world:matumbo", worldVersion: "world-v43", sessionId: "session:cast-1",
    presenterId: "phone:tumbo", receiverId: "cast:living-room", cameraAuthority: "phone:tumbo",
    cameraMode: "presenter", viewRevision: 0,
    camera: { position: { x: 0, y: 10, z: 30 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 1, z: 0 } },
    selectedObjectId: "lens",
  }, objectIndex), /object index worldVersion/);
});

test("requires object index evidence when a selected object is supplied", () => {
  assert.throws(() => createViewContextSnapshot({
    worldId: "world", worldVersion: "v1", sessionId: "s1",
    presenterId: "phone", cameraAuthority: "phone", cameraMode: "presenter",
    viewRevision: 0,
    camera: { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 0, z: 0 } },
    selectedObjectId: "lens",
  }, { worldVersion: "v1" }), /objectIds or hasObjectId is required/);
});

test("presenter camera authority must match presenter identity", () => {
  assert.throws(() => snapshot({ cameraAuthority: "cast:living-room" }), /requires presenterId/);
});

test("independent view requires a non-presenter authority", () => {
  assert.throws(() => snapshot({ cameraMode: "independent" }), /bound receiverId/);
  const independent = snapshot({ cameraMode: "independent", cameraAuthority: "cast:living-room" });
  assert.throws(() => snapshot({ cameraMode: "independent", receiverId: "cast:other-room", cameraAuthority: "cast:living-room" }), /bound receiverId/);
  assert.equal(independent.cameraAuthority, "cast:living-room");
});

test("creates and applies the next ordered camera update", () => {
  const current = snapshot();
  const update = createViewContextUpdate(current, {
    camera: {
      position: { x: 2, y: 11, z: 27 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      target: { x: 1, y: 1, z: 0 },
    },
  }, objectIndex);
  assert.equal(update.baseRevision, 0);
  assert.equal(update.viewRevision, 1);
  const next = applyViewContextUpdate(current, update, objectIndex);
  assert.equal(next.viewRevision, 1);
  assert.equal(next.camera.position.x, 2);
  assert.equal(next.selectedObjectId, "lens");
});

test("synchronizes selection only when it exists in the pinned world", () => {
  const current = snapshot();
  const update = createViewContextUpdate(current, { selectedObjectId: "wallet" }, objectIndex);
  const next = applyViewContextUpdate(current, update, objectIndex);
  assert.equal(next.selectedObjectId, "wallet");
  assert.throws(() => createViewContextUpdate(current, { selectedObjectId: "foreign-object" }, objectIndex), /pinned world version/);
});

test("rejects replayed, duplicate, skipped and out-of-order revisions", () => {
  const current = snapshot();
  const update = createViewContextUpdate(current, { selectedObjectId: "wallet" }, objectIndex);
  const next = applyViewContextUpdate(current, update, objectIndex);
  assert.throws(() => applyViewContextUpdate(next, update, objectIndex), /stale or out-of-order/);
  assert.throws(() => applyViewContextUpdate(current, { ...update, baseRevision: 1, viewRevision: 2 }, objectIndex), /stale or out-of-order/);
});

test("rejects cross-world, cross-session and forged-authority updates", () => {
  const current = snapshot();
  const update = createViewContextUpdate(current, { selectedObjectId: "wallet" }, objectIndex);
  assert.throws(() => applyViewContextUpdate(current, { ...update, worldVersion: "world-v43" }, objectIndex), /worldVersion/);
  assert.throws(() => applyViewContextUpdate(current, { ...update, sessionId: "other-session" }, objectIndex), /sessionId/);
  assert.throws(() => applyViewContextUpdate(current, { ...update, actorId: "cast:living-room" }, objectIndex), /does not own cameraAuthority/);
});

test("identity and authority changes require a new authorized snapshot", () => {
  const current = snapshot();
  assert.throws(() => createViewContextUpdate(current, {
    cameraMode: "independent",
    cameraAuthority: "cast:living-room",
  }, objectIndex), /require a new authorized snapshot/);
});

test("applies an ordered update batch and rejects a reordered batch", () => {
  const first = snapshot();
  const update1 = createViewContextUpdate(first, { selectedObjectId: "wallet" }, objectIndex);
  const second = applyViewContextUpdate(first, update1, objectIndex);
  const update2 = createViewContextUpdate(second, {
    camera: {
      position: { x: 3, y: 12, z: 24 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      target: { x: 1, y: 2, z: 0 },
    },
  }, objectIndex);
  const result = applyViewContextUpdates(first, [update1, update2], objectIndex);
  assert.equal(result.viewRevision, 2);
  assert.equal(result.selectedObjectId, "wallet");
  assert.equal(result.camera.position.x, 3);
  assert.throws(() => applyViewContextUpdates(first, [update2, update1], objectIndex), /stale or out-of-order/);
});

test("read-only receivers may read but cannot publish camera or selection updates", () => {
  assert.equal(assertViewContextPermission("view.snapshot.read", [VIEW_CONTEXT_READ_PERMISSION]), true);
  assert.throws(() => assertViewContextPermission("view.camera.update", [VIEW_CONTEXT_READ_PERMISSION]), /CONTROL_FORBIDDEN/);
  assert.throws(() => assertViewContextPermission("view.selection.update", [VIEW_CONTEXT_READ_PERMISSION]), /CONTROL_FORBIDDEN/);
  assert.equal(assertViewContextPermission("view.camera.update", [VIEW_CONTEXT_CONTROL_PERMISSION]), true);
  assert.throws(() => assertViewContextPermission("world.object.mutate", [VIEW_CONTEXT_CONTROL_PERMISSION]), /COMMAND_FORBIDDEN/);
});

test("rejects invalid camera values and non-monotonic revisions", () => {
  assert.throws(() => snapshot({ viewRevision: -1 }), /non-negative safe integer/);
  assert.throws(() => snapshot({ camera: {
    position: { x: 0, y: Number.NaN, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    target: { x: 0, y: 0, z: 0 },
  } }), /finite number/);
  assert.throws(() => snapshot({ camera: {
    position: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 2 },
    target: { x: 0, y: 0, z: 0 },
  } }), /must be normalized/);
});

test("published JSON Schema declares snapshot and ordered-update contracts", async () => {
  const schemaUrl = new URL("../schemas/matumbo.view-context.v1.schema.json", import.meta.url);
  const schema = JSON.parse(await readFile(schemaUrl, "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.deepEqual(schema.oneOf, [{ $ref: "#/$defs/snapshot" }, { $ref: "#/$defs/update" }]);
  assert.ok(schema.$defs.snapshot.required.includes("cameraAuthority"));
  assert.ok(schema.$defs.snapshot.required.includes("viewRevision"));
  assert.ok(schema.$defs.update.anyOf.some((rule) => rule.required.includes("camera")));
  assert.ok(schema.$defs.update.anyOf.some((rule) => rule.required.includes("selectedObjectId")));
});

test("QR relay and Cast sessions share identical view semantics without transport-specific fields", () => {
  const cast = snapshot({
    sessionId: "session:cast:one",
    receiverId: "receiver:cast:living-room",
    viewRevision: 7,
  });
  const qr = snapshot({
    sessionId: "session:qr:one",
    receiverId: "receiver:browser:living-room",
    viewRevision: 7,
  });

  // Transport binding changes session identity only. The world, presenter,
  // camera authority/mode, camera pose, selection and revision semantics match.
  for (const key of ["worldId", "worldVersion", "presenterId", "cameraAuthority",
    "cameraMode", "viewRevision", "camera", "selectedObjectId"]) {
    assert.deepEqual(qr[key], cast[key], `shared ViewContext field: ${key}`);
  }
  assert.notEqual(qr.sessionId, cast.sessionId);
  assert.notEqual(qr.receiverId, cast.receiverId);
  assert.equal(Object.hasOwn(qr, "transport"), false);
  assert.equal(Object.hasOwn(cast, "transport"), false);
});
