import test from "node:test";
import assert from "node:assert/strict";
import { createObjectSpacePresentationSnapshot } from "../src/presentation/object-space-presentation.js";
import {
  createObjectSpaceReceiverFrame,
  validateObjectSpaceReceiverSession,
} from "../src/presentation/object-space-receiver-frame.js";
import {
  applyObjectSpaceReceiverSnapshot,
  installObjectSpaceWorldReceiver,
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

// Join the real frame and installed receiver; browser/platform objects are doubles.
function receiverBridgeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    emit(type, event) { for (const callback of listeners.get(type) ?? []) callback(event); },
  };
}

function joinedReceiverModules(t, fixture, session, { holdAppliedAcknowledgements = false } = {}) {
  const origin = "https://matumbo.example";
  const local = fakeRuntime(fixture.interior.content);
  const parentToChild = [], childToParent = [], statuses = [], waiters = new Set();
  function changed() {
    for (const waiter of [...waiters]) {
      if (waiter.predicate()) {
        waiters.delete(waiter);
        clearTimeout(waiter.timeout);
        waiter.resolve();
      }
    }
  }
  function waitFor(predicate, label = "receiver message") {
    if (predicate()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve };
      waiter.timeout = setTimeout(() => {
        waiters.delete(waiter);
        reject(new Error("Timed out waiting for " + label));
      }, 2000);
      waiters.add(waiter);
    });
  }
  const parent = {
    ...receiverBridgeEventTarget(),
    location: { origin, href: origin + "/" + (session.transport === "cast" ? "cast-receiver.html" : "presentation-receiver.html") },
  };
  const child = {
    ...receiverBridgeEventTarget(), location: { origin },
    __MATUMBO_RECEIVER_SESSION__: session,
    __TUMBO_OBJECT_SPACE__: local.runtime,
    __TUMBO_WORLD_MOVEMENT__: fakeMovement(),
    __TUMBO_WORLD_CAMERA__: fakeCamera(),
    __TUMBO_WORLD_CONTROLS__: fakeControls(),
    __TUMBO_WORLD_RENDERER__: { isWebGLRenderer: true, domElement: { ...receiverBridgeEventTarget(), tagName: "CANVAS" } },
    __TUMBO_WORLD__: { add() {}, traverse() {} },
    __TUMBO_CANONICAL_OBJECT_RECORDS__: fixture.records,
    document: receiverBridgeEventTarget(),
  };
  const frame = {
    hidden: false, style: {}, src: "",
    contentWindow: {
      postMessage(message, targetOrigin) {
        assert.equal(targetOrigin, origin);
        parentToChild.push(message);
        queueMicrotask(() => {
          child.emit("message", { source: child.parent, origin, data: message });
          changed();
        });
        changed();
      },
    },
  };
  function deliverChild(message, overrides = {}) {
    parent.emit("message", { source: frame.contentWindow, origin, data: message, ...overrides });
    changed();
  }
  function deliverParent(message, overrides = {}) {
    child.emit("message", { source: child.parent, origin, data: message, ...overrides });
    changed();
  }
  child.parent = {
    postMessage(message, targetOrigin) {
      assert.equal(targetOrigin, origin);
      childToParent.push(message);
      if (!(holdAppliedAcknowledgements && message.type === "matumbo:receiver-snapshot-applied")) {
        queueMicrotask(() => deliverChild(message));
      }
      changed();
    },
  };
  class TestTransformControls {
    getHelper() { return { visible: false }; }
    addEventListener() {}
    removeEventListener() {}
    attach(object) { this.object = object; }
    detach() { this.object = null; }
    dispose() {}
  }
  const fallback = { hidden: false };
  const bridge = createObjectSpaceReceiverFrame({
    globalRoot: parent, frame, fallback, receiverId: session.receiverId,
    onStatus: value => { statuses.push({ surface: "frame", ...value }); changed(); },
  });
  bridge.present(fixture.snapshot, session);
  const receiver = installObjectSpaceWorldReceiver({
    globalRoot: child,
    THREE: { Raycaster: class {}, Vector2: class {} },
    TransformControlsClass: TestTransformControls,
    onStatus: value => { statuses.push({ surface: "receiver", ...value }); changed(); },
  });
  t.after(() => {
    for (const waiter of waiters) clearTimeout(waiter.timeout);
    waiters.clear();
    receiver.destroy();
    bridge.destroy();
  });
  return { bridge, receiver, child, local, frame, fallback, parentToChild, childToParent, statuses,
    deliverParent, deliverChild, waitFor };
}

function receiverBridgeSession(transport) {
  if (transport === "cast") return castSession();
  return {
    transport: "presentation", receiverId: "presentation-projector",
    sessionId: "presentation-session-12", connectionId: "presentation-session-12",
    presenterId: "phone-owner", authenticated: true, readOnly: true,
  };
}

async function receiverBridgeRevision(fixture, revision, { clearInterior = false } = {}) {
  return createObjectSpacePresentationSnapshot({
    viewContext: { ...fixture.snapshot.viewContext, viewRevision: revision,
      ...(clearInterior ? { selectedObjectId: null } : {}) },
    objectSpace: clearInterior ? null : fixture.snapshot.objectSpace,
    interior: clearInterior ? null : fixture.snapshot.interior,
    ...(clearInterior ? { clearInterior: true } : {}),
    objectIndex: { worldVersion, objectIds: fixture.records.map(record => record.identity.objectId) },
  });
}

for (const transport of ["cast", "presentation"]) {
  test(transport + " frame delivers its bound session to the installed receiver and waits for the exact digest acknowledgement", async t => {
    const session = receiverBridgeSession(transport);
    const fixture = await makeFixture({ sessionId: session.sessionId, receiverId: session.receiverId });
    const joined = joinedReceiverModules(t, fixture, session, { holdAppliedAcknowledgements: true });
    await joined.waitFor(() => joined.parentToChild.some(message => message.type === "matumbo:receiver-snapshot"));
    const envelope = joined.parentToChild.find(message => message.type === "matumbo:receiver-snapshot");
    assert.equal(envelope.sessionId, session.sessionId, "the installed receiver requires the transport session on the envelope");
    await joined.waitFor(() => joined.receiver.getSnapshot().appliedRevision === fixture.snapshot.viewRevision, "canonical snapshot application");
    const acknowledgement = joined.childToParent.find(message => message.type === "matumbo:receiver-snapshot-applied");
    assert.equal(acknowledgement.contentDigest, fixture.snapshot.contentDigest);
    assert.equal(joined.fallback.hidden, false, "application without an acknowledged digest must keep the fallback");
    joined.deliverChild({ ...acknowledgement, contentDigest: "sha256:" + "0".repeat(64) });
    assert.equal(joined.fallback.hidden, false);
    joined.deliverChild(acknowledgement, { origin: "https://foreign.example" });
    assert.equal(joined.fallback.hidden, false);
    joined.deliverChild(acknowledgement, { source: {} });
    assert.equal(joined.fallback.hidden, false);
    joined.deliverChild({ ...acknowledgement, sessionId: "other-session" });
    assert.equal(joined.fallback.hidden, false);
    joined.deliverChild(acknowledgement);
    assert.equal(joined.fallback.hidden, true);
    assert.equal(joined.frame.style.visibility, "visible");
    assert.equal(joined.bridge.getSnapshot().appliedRevision, fixture.snapshot.viewRevision);
    assert.equal(joined.receiver.getSnapshot().runtimeDepth, 1);
    assert.equal(joined.receiver.getSnapshot().transformEnabled, false);
    let resolveGrant;
    joined.child.__MATUMBO_AUTHORIZE_PRESENTATION_CONTROL__ = () => new Promise(resolve => { resolveGrant = resolve; });
    joined.child.__TUMBO_COMMIT_CANONICAL_OBJECT_TRANSFORM__ = async () => ({ committed: true });
    const pendingGrant = joined.receiver.refreshTransformAuthorization();
    delete joined.child.__MATUMBO_AUTHORIZE_PRESENTATION_CONTROL__;
    assert.equal(await joined.receiver.refreshTransformAuthorization(), false);
    resolveGrant({ authenticated: true, sessionId: session.sessionId, objectId,
      permissions: ["object:transform"] });
    assert.equal(await pendingGrant, false, "an older grant cannot restore a removed authorization provider");
    assert.equal(joined.receiver.getSnapshot().transformEnabled, false);
  });

  test(transport + " receiver rejects foreign, stale and tampered updates then applies a newer canonical clear", async t => {
    const session = receiverBridgeSession(transport);
    const fixture = await makeFixture({ sessionId: session.sessionId, receiverId: session.receiverId });
    const joined = joinedReceiverModules(t, fixture, session);
    await joined.waitFor(() => joined.parentToChild.some(message => message.type === "matumbo:receiver-snapshot"));
    const initialEnvelope = joined.parentToChild.find(message => message.type === "matumbo:receiver-snapshot");
    assert.equal(initialEnvelope.sessionId, session.sessionId);
    await joined.waitFor(() => joined.bridge.getSnapshot().appliedRevision === 12, "first full-world acknowledgement");
    const highRevision = await receiverBridgeRevision(fixture, 9999);
    const highEnvelope = { ...initialEnvelope, snapshot: highRevision };
    joined.deliverParent(highEnvelope, { origin: "https://foreign.example" });
    joined.deliverParent(highEnvelope, { source: {} });
    joined.deliverParent({ ...highEnvelope, sessionId: "other-session" });
    joined.deliverParent({ ...highEnvelope, receiverId: "other-receiver" });
    assert.equal(joined.receiver.getSnapshot().appliedRevision, 12);
    assert.equal(joined.bridge.getSnapshot().fallbackVisible, false);

    const olderRevision = await receiverBridgeRevision(fixture, 11);
    joined.deliverParent({ ...initialEnvelope, snapshot: olderRevision });
    await joined.waitFor(() => joined.childToParent.some(message => message.reason === "OBJECT_SPACE_PRESENTATION_STALE_OR_INVALID_REVISION"));
    assert.equal(joined.receiver.getSnapshot().appliedRevision, 12);
    const validThirteen = await receiverBridgeRevision(fixture, 13);
    joined.bridge.present({ ...validThirteen, contentDigest: "sha256:" + "0".repeat(64) }, session);
    await joined.waitFor(() => joined.childToParent.some(message => message.type === "matumbo:receiver-snapshot-rejected" && message.revision === 13), "tampered digest rejection");
    assert.equal(joined.receiver.getSnapshot().appliedRevision, 12);
    assert.equal(joined.bridge.getSnapshot().fallbackVisible, true);
    assert.equal(joined.local.path.length, 1, "rejected input must preserve the mounted canonical path");

    const next = await receiverBridgeRevision(fixture, 14);
    joined.bridge.present(next, session);
    await joined.waitFor(() => joined.bridge.getSnapshot().appliedRevision === 14, "new canonical revision");
    assert.equal(joined.bridge.getSnapshot().fallbackVisible, false);
    joined.child.__MATUMBO_AUTHORIZE_PRESENTATION_CONTROL__ = async request => ({
      authenticated: true, sessionId: session.sessionId, objectId: request.objectId,
      permissions: ["object:transform"],
    });
    joined.child.__TUMBO_COMMIT_CANONICAL_OBJECT_TRANSFORM__ = async () => ({ committed: true });
    assert.equal(await joined.receiver.refreshTransformAuthorization(), true);
    assert.equal(joined.receiver.getSnapshot().transformEnabled, true);
    const clear = await receiverBridgeRevision(fixture, 15, { clearInterior: true });
    joined.bridge.present(clear, session);
    await joined.waitFor(() => joined.bridge.getSnapshot().appliedRevision === 15, "canonical clear acknowledgement");
    assert.deepEqual(joined.local.path, []);
    assert.equal(joined.receiver.getSnapshot().selectedObjectId, null);
    assert.equal(joined.receiver.getSnapshot().transformEnabled, false);
    assert.equal(joined.bridge.getSnapshot().fallbackVisible, false);
  });
}

test("duplicate authenticated ready does not resend or reject the applying canonical snapshot", async t => {
  const session = receiverBridgeSession("presentation");
  const fixture = await makeFixture({ sessionId: session.sessionId, receiverId: session.receiverId });
  const joined = joinedReceiverModules(t, fixture, session);
  const waiting = joined.bridge.presentAndWait(fixture.snapshot, session);
  waiting.catch(() => {});
  await joined.waitFor(() => joined.parentToChild.some(message => message.type === "matumbo:receiver-snapshot"));
  const ready = joined.childToParent.find(message => message.type === "matumbo:receiver-world-ready");
  assert.ok(ready);
  joined.deliverChild({ ...ready });
  const receipt = await waiting;
  assert.equal(receipt.applied, true);
  assert.equal(receipt.viewRevision, fixture.snapshot.viewRevision);
  assert.equal(receipt.contentDigest, fixture.snapshot.contentDigest);
  joined.deliverChild({ ...ready });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(joined.parentToChild.filter(message => message.type === "matumbo:receiver-snapshot").length, 1);
  assert.equal(joined.childToParent.filter(message => message.type === "matumbo:receiver-snapshot-rejected").length, 0);
  assert.equal(joined.bridge.getSnapshot().appliedRevision, fixture.snapshot.viewRevision);
  assert.equal(joined.frame.style.visibility, "visible");
});
