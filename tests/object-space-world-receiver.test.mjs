import test from "node:test";
import assert from "node:assert/strict";
import { createObjectSpacePresentationSnapshot } from "../src/presentation/object-space-presentation.js";
import {
  createObjectSpaceReceiverFrame,
  validateObjectSpaceReceiverSession,
} from "../src/presentation/object-space-receiver-frame.js";
import {
  applyObjectSpaceReceiverSnapshot,
  resolveCanonicalObjectPath,
} from "../src/presentation/object-space-world-receiver.js";
import { projectObjectInformation } from "../src/render/object-space-information.js";

const objectId = "object:canonical-root";
const childId = "object:canonical-child";
const worldId = "matumbo:living-reality";
const worldVersion = "world-version-12";

function canonicalRecord(id, parentObjectId = null) {
  return {
    id,
    label: "Canonical " + id,
    identity: { objectId: id, parentObjectId, label: "Canonical " + id },
    revision: { aggregate: 3 },
    information: {
      evidence: {
        sixLenses: {
          writers: { status: "verified", value: { text: "writer source", sourceRevision: 3 } },
          h2h: { status: "verified", value: { text: "head-to-head source", sourceRevision: 3 } },
          form: { status: "verified", value: { text: "form source", sourceRevision: 3 } },
          transitive: { status: "verified", value: { text: "transitive source", sourceRevision: 3 } },
          ownRead: { status: "verified", value: { text: "owner note", sourceRevision: 3 } },
          possession: { status: "verified", value: { text: "possession source", sourceRevision: 3 } },
        },
      },
      history: [{
        eventId: "event-" + id,
        occurredAt: "2026-12-04T10:00:00Z",
        label: "Created",
        summary: "Canonical creation event",
        sourceRevision: 3,
      }],
      content: [{
        id: "document-" + id,
        kind: "document",
        label: "Attached document",
        value: { text: "canonical document value" },
        sourceRevision: 3,
      }],
      provenance: [{ id: "provenance-" + id, value: { source: "owner" }, sourceRevision: 3 }],
      transformations: [{ id: "transform-" + id, description: "creation", revision: 3 }],
    },
    integrity: { id: "integrity-" + id, hash: "sha256:canonical-integrity" },
    settlementCapsule: { id: "settlement-" + id, state: "sealed" },
  };
}

function view(selectedObjectId, sessionId = "cast-session-12", receiverId = "cast-receiver") {
  return {
    schema: "matumbo.view-context/v1",
    worldId,
    worldVersion,
    sessionId,
    presenterId: "phone-owner",
    receiverId,
    cameraAuthority: "phone-owner",
    cameraMode: "presenter",
    viewRevision: 12,
    camera: {
      position: { x: 4, y: 3, z: 8 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      target: { x: 0, y: 1, z: 0 },
    },
    selectedObjectId,
  };
}

function testTypedVisualKind(kind) {
  if (["evidence", "history", "object"].includes(kind)) return kind;
  if (kind === "nested-object-reference") return "object";
  if (["integrity", "settlement", "integrity-commitment", "settlement-commitment", "deed-commitments"].includes(kind)) return "integrity-commitment";
  if (["collectible-title", "canonical-identity", "immutable-genesis", "lifecycle", "nested-object-index", "interior-index"].includes(kind)) return "record";
  if (kind === "ownership-history") return "history";
  if (["deed-index", "transformation-deeds", "provenance-deeds", "deed"].includes(kind)) return "deed";
  if (["provenance", "provenance-deed"].includes(kind)) return "provenance";
  if (kind === "document" || kind === "embedded-content") return "document";
  if (["media", "audio", "video", "image"].includes(kind)) return "media";
  if (kind === "link" || kind === "record") return kind;
  throw new Error("UNSUPPORTED_CANONICAL_RESOURCE_KIND:" + kind);
}

function makeInterior(record, projection) {
  const resources = projection.resources.map(item => ({
    ...item, id: item.resourceId, sourceId: item.sourceId, kind: testTypedVisualKind(item.kind),
  }));
  const evidence = projection.evidenceStates.map(item => ({ ...item, id: item.id, kind: "evidence" }));
  const history = projection.history.map(item => ({ ...item, id: item.id, kind: "history" }));
  const nested = projection.nestedObjects.map(item => ({ ...item, id: item.id, kind: "object" }));
  const items = [...evidence, ...history, ...nested, ...resources];
  return {
    objectId: record.identity.objectId,
    regionId: "object:information",
    content: items.map(item => ({
      contentId: item.id,
      kind: item.metadata?.canonicalKind ?? item.kind,
      label: item.label ?? item.id,
      value: item.present === false ? null : item.value ?? item.summary ?? null,
      sourcePath: item.sourcePath ?? item.metadata?.sourcePath ?? ("ObjectSpace.items." + item.id),
      sourceRevision: item.sourceRevision ?? projection.sourceRevision ?? null,
      ownerObjectId: record.identity.objectId,
      present: item.present ?? true,
    })),
  };
}

async function makeFixture({
  id = objectId,
  sessionId = "cast-session-12",
  receiverId = "cast-receiver",
} = {}) {
  const records = [
    canonicalRecord(objectId),
    canonicalRecord(childId, objectId),
  ];
  const record = records.find(item => item.identity.objectId === id);
  const children = records.filter(item => item.identity.parentObjectId === id);
  const projection = projectObjectInformation(record, { children });
  const interior = makeInterior(record, projection);
  const snapshot = await createObjectSpacePresentationSnapshot({
    viewContext: view(id, sessionId, receiverId),
    objectSpace: projection.objectSpace,
    interior,
    objectIndex: { worldVersion, objectIds: records.map(item => item.identity.objectId) },
  });
  return { snapshot, records, interior };
}

function castSession(sessionId = "cast-session-12") {
  return {
    transport: "cast",
    receiverId: "cast-receiver",
    sessionId,
    presenterId: "phone-owner",
    senderId: "cast-sender-9",
    authenticated: true,
    readOnly: true,
  };
}

function fakeCamera() {
  const position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
  const quaternion = {
    x: 0, y: 0, z: 0, w: 1,
    set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; },
  };
  return { position, quaternion, updateMatrixWorld() {} };
}

function fakeControls() {
  const target = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
  return { target, update() {} };
}

function fakeRuntime(localRegionContent = []) {
  const path = [];
  let regionId = "information";
  const runtime = {
    async enterInside(id, requestedRegion = null) {
      path.push(id);
      regionId = requestedRegion ?? "information";
      return true;
    },
    async enterNested(id) {
      path.push(id);
      regionId = "information";
      return true;
    },
    async exitInside() {
      path.pop();
      regionId = "identity";
      return true;
    },
    selectRegion(id) {
      regionId = id;
      return true;
    },
    getInsideSnapshot() {
      return {
        depth: path.length,
        objectPath: path.map(id => ({ objectId: id })),
        current: path.length ? {
          currentRegionId: regionId,
          region: { id: regionId, content: localRegionContent },
        } : null,
      };
    },
  };
  return { runtime, path, get regionId() { return regionId; } };
}

function fakeMovement() {
  let selectedObjectId = null;
  let syncCount = 0;
  return {
    getSnapshot() { return { worldId, worldVersion, sessionId: "receiver-local-session" }; },
    setSelectedObjectId(id) { selectedObjectId = id; },
    syncFromRenderer() { syncCount += 1; return true; },
    get selectedObjectId() { return selectedObjectId; },
    get syncCount() { return syncCount; },
  };
}

test("receiver session requires a platform-bound sender or Presentation connection", () => {
  assert.equal(validateObjectSpaceReceiverSession(castSession(), "cast-receiver").senderId, "cast-sender-9");
  assert.throws(() => validateObjectSpaceReceiverSession({ ...castSession(), authenticated: false }, "cast-receiver"),
    /TRANSPORT_AUTHENTICATION_REQUIRED/);
  assert.throws(() => validateObjectSpaceReceiverSession({ ...castSession(), senderId: "" }, "cast-receiver"),
    /CAST_SENDER_ID_REQUIRED/);
  assert.throws(() => validateObjectSpaceReceiverSession({
    transport: "presentation",
    receiverId: "presentation-projector",
    sessionId: "presentation-1",
    connectionId: "presentation-2",
    presenterId: "phone-owner",
    authenticated: true,
    readOnly: true,
  }, "presentation-projector"), /CONNECTION_SESSION_MISMATCH/);
});

test("receiver frame keeps the information fallback until the full world applies the same session snapshot", async () => {
  const origin = "https://matumbo.example";
  const listeners = new Map();
  const root = {
    location: { origin, href: origin + "/cast-receiver.html" },
    addEventListener(type, handler) {
      const values = listeners.get(type) ?? new Set();
      values.add(handler);
      listeners.set(type, values);
    },
    removeEventListener(type, handler) { listeners.get(type)?.delete(handler); },
    emit(type, event) { for (const handler of listeners.get(type) ?? []) handler(event); },
  };
  const sent = [];
  const frame = {
    hidden: false,
    src: "",
    style: { visibility: "hidden", pointerEvents: "none", zIndex: "1" },
    contentWindow: { postMessage(message, targetOrigin) { sent.push({ message, targetOrigin }); } },
  };
  const fallback = { hidden: false };
  const bridge = createObjectSpaceReceiverFrame({
    globalRoot: root, frame, fallback, receiverId: "cast-receiver",
  });
  const { snapshot } = await makeFixture();
  bridge.present(snapshot, castSession());
  assert.equal(frame.style.visibility, "hidden");
  assert.equal(fallback.hidden, false);
  assert.match(frame.src, /object-space-receiver=1/);

  root.emit("message", {
    source: frame.contentWindow,
    origin,
    data: { type: "matumbo:receiver-world-request", receiverId: "cast-receiver" },
  });
  assert.equal(sent.at(-1).message.type, "matumbo:receiver-session");
  assert.equal(sent.at(-1).message.session.sessionId, snapshot.sessionId);

  root.emit("message", {
    source: frame.contentWindow,
    origin,
    data: {
      type: "matumbo:receiver-world-ready",
      receiverId: "cast-receiver",
      sessionId: snapshot.sessionId,
      renderer: "three-webgl",
    },
  });
  assert.equal(sent.at(-1).message.type, "matumbo:receiver-snapshot");

  root.emit("message", {
    source: frame.contentWindow,
    origin,
    data: {
      type: "matumbo:receiver-snapshot-applied",
      receiverId: "cast-receiver",
      sessionId: snapshot.sessionId,
      revision: snapshot.viewRevision,
      contentDigest: snapshot.contentDigest,
    },
  });
  assert.equal(frame.style.visibility, "visible");
  assert.equal(frame.style.pointerEvents, "auto");
  assert.equal(fallback.hidden, true);
  assert.equal(bridge.getSnapshot().appliedRevision, 12);
  bridge.destroy();
});

test("receiver frame rejects a session change and messages from a foreign origin", async () => {
  const origin = "https://matumbo.example";
  const listeners = new Map();
  const root = {
    location: { origin, href: origin + "/presentation-receiver.html" },
    addEventListener(type, handler) {
      const values = listeners.get(type) ?? new Set();
      values.add(handler);
      listeners.set(type, values);
    },
    removeEventListener(type, handler) { listeners.get(type)?.delete(handler); },
    emit(type, event) { for (const handler of listeners.get(type) ?? []) handler(event); },
  };
  const frame = {
    hidden: false,
    src: "",
    style: { visibility: "hidden", pointerEvents: "none" },
    contentWindow: { postMessage() {} },
  };
  const fallback = { hidden: false };
  const bridge = createObjectSpaceReceiverFrame({
    globalRoot: root, frame, fallback, receiverId: "cast-receiver",
  });
  const { snapshot } = await makeFixture();
  bridge.present(snapshot, castSession());
  const rebound = await makeFixture({ sessionId: "other-session" });
  assert.throws(() => bridge.present(rebound.snapshot, castSession("other-session")),
    /SESSION_REBIND_REQUIRES_NEW_RECEIVER/);
  root.emit("message", {
    source: frame.contentWindow,
    origin: "https://attacker.invalid",
    data: { type: "matumbo:receiver-snapshot-applied", receiverId: "cast-receiver" },
  });
  assert.equal(fallback.hidden, false);
  bridge.destroy();
});

test("canonical object path is derived from the receiver's own parent links", () => {
  const records = [
    { id: objectId, parentObjectId: null },
    { id: childId, parentObjectId: objectId },
  ];
  assert.deepEqual(resolveCanonicalObjectPath(records, childId), [objectId, childId]);
  assert.throws(() => resolveCanonicalObjectPath([{ id: childId, parentObjectId: "missing" }], childId),
    /CANONICAL_PARENT_NOT_PINNED/);
  assert.throws(() => resolveCanonicalObjectPath([
    { id: objectId, parentObjectId: childId },
    { id: childId, parentObjectId: objectId },
  ], childId), /CANONICAL_OBJECT_PARENT_CYCLE/);
});

test("received snapshot enters the actual runtime, verifies the local canonical projection, and applies the production camera", async () => {
  const fixture = await makeFixture();
  const local = fakeRuntime(fixture.interior.content);
  const movement = fakeMovement();
  const camera = fakeCamera();
  const controls = fakeControls();
  const result = await applyObjectSpaceReceiverSnapshot({
    snapshot: fixture.snapshot,
    receiverSession: castSession(),
    runtime: local.runtime,
    movement,
    camera,
    controls,
    records: fixture.records,
  });
  assert.equal(result.objectId, objectId);
  assert.equal(result.regionId, fixture.snapshot.interior.regionId);
  assert.deepEqual(local.path, [objectId]);
  assert.equal(movement.selectedObjectId, objectId);
  assert.equal(movement.syncCount, 1);
  assert.deepEqual(
    { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    { x: 4, y: 3, z: 8 },
  );
  assert.deepEqual(
    { x: controls.target.x, y: controls.target.y, z: controls.target.z },
    { x: 0, y: 1, z: 0 },
  );
});

test("nested receiver entry follows canonical parent links and rolls back if mounted region content differs", async () => {
  const fixture = await makeFixture({ id: childId });
  const local = fakeRuntime(fixture.interior.content);
  const movement = fakeMovement();
  const result = await applyObjectSpaceReceiverSnapshot({
    snapshot: fixture.snapshot,
    receiverSession: castSession(),
    runtime: local.runtime,
    movement,
    camera: fakeCamera(),
    controls: fakeControls(),
    records: fixture.records,
  });
  assert.deepEqual(result.objectPath, [objectId, childId]);
  assert.deepEqual(local.path, [objectId, childId]);

  const wrongContent = fixture.interior.content.map(item => ({ ...item }));
  wrongContent[0].sourcePath = "wrong.source.path";
  const tamperedSnapshot = await createObjectSpacePresentationSnapshot({
    viewContext: fixture.snapshot.viewContext,
    objectSpace: fixture.snapshot.objectSpace,
    interior: { ...fixture.interior, content: wrongContent },
    objectIndex: { worldVersion, objectIds: fixture.records.map(record => record.identity.objectId) },
  });
  const badLocal = fakeRuntime();
  await assert.rejects(applyObjectSpaceReceiverSnapshot({
    snapshot: tamperedSnapshot,
    receiverSession: castSession(),
    runtime: badLocal.runtime,
    movement: fakeMovement(),
    camera: fakeCamera(),
    controls: fakeControls(),
    records: fixture.records,
  }), /CANONICAL_PRESENTATION_CONTENT_MISMATCH/);
  assert.deepEqual(badLocal.path, []);
});

test("receiver rejects a forged ObjectSpace projection even when the object ID is locally known", async () => {
  const fixture = await makeFixture();
  const forgedRecords = fixture.records.map(record => {
    if (record.identity.objectId !== objectId) return record;
    return {
      ...record,
      information: {
        ...record.information,
        evidence: {
          sixLenses: {
            ...record.information.evidence.sixLenses,
            writers: { status: "verified", value: { text: "different source value", sourceRevision: 3 } },
          },
        },
      },
    };
  });
  const local = fakeRuntime(fixture.interior.content);
  await assert.rejects(applyObjectSpaceReceiverSnapshot({
    snapshot: fixture.snapshot,
    receiverSession: castSession(),
    runtime: local.runtime,
    movement: fakeMovement(),
    camera: fakeCamera(),
    controls: fakeControls(),
    records: forgedRecords,
  }), /CANONICAL_OBJECT_SPACE_CONTENT_MISMATCH/);
  assert.deepEqual(local.path, []);
});

test("receiver rejects snapshots from a different world or a different receiver session", async () => {
  const fixture = await makeFixture();
  const local = fakeRuntime(fixture.interior.content);
  await assert.rejects(applyObjectSpaceReceiverSnapshot({
    snapshot: { ...fixture.snapshot, sessionId: "other-session" },
    receiverSession: castSession(),
    runtime: local.runtime,
    movement: fakeMovement(),
    camera: fakeCamera(),
    controls: fakeControls(),
    records: fixture.records,
  }), /VIEW_BINDING_MISMATCH|SESSION_MISMATCH/);
});
