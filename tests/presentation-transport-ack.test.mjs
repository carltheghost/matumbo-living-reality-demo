import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../vendor/three-r179.1/build/three.module.js";
import {
  createPresentationApiSenderAdapter,
  createPresentationApiReceiverAdapter,
} from "../src/presentation/platform-endpoint-adapters.js";
import {
  createObjectSpacePresentationSnapshot,
  validateObjectSpacePresentationSnapshot,
  createMultiEndpointObjectSpacePublisher,
} from "../src/presentation/object-space-presentation.js";
import { createObjectSpaceReceiverFrame } from "../src/presentation/object-space-receiver-frame.js";
import { installObjectSpaceWorldReceiver } from "../src/presentation/object-space-world-receiver.js";
import { createObjectSpacePresentationHost } from "../src/presentation/object-space-presentation-host.js";
import { projectObjectInformation, projectObjectInformationRegion } from "../src/render/object-space-information.js";
import { createHandGestures } from "../src/domains/hand-gestures.js";

// In-process platform fixture. Sender, receiver, canonical publisher, frame
// bridge, world receiver and gesture vocabulary are production modules.
// DOM, display transport, ray target and canonical runtime are bounded fixtures.
// This is not browser/phone/TV acceptance or proof of phone-bootstrap wiring.
const origin = "https://matumbo.example";
const receiverId = "presentation-projector";
const sessionId = "presentation:test-session";
const presenterId = "phone:owner";
const worldId = "world:projection-test";
const worldVersion = "projection-test-v1";
const objectId = "object:token";
const neighborId = "object:pinned-neighbor";

function eventOwner() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      const values = listeners.get(type) ?? new Set();
      values.add(listener); listeners.set(type, values);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    emit(type, event) { for (const listener of [...(listeners.get(type) ?? [])]) listener(event); },
  };
}

async function waitFor(predicate, label) {
  const deadline = Date.now() + 1000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("Fixture timeout: " + label);
    await new Promise(resolve => setTimeout(resolve, 2));
  }
}

function connectionPair() {
  const sender = { ...eventOwner(), id: sessionId, state: "connected", sent: [] };
  const receiver = { ...eventOwner(), id: sessionId, state: "connected", sent: [] };
  let holdReplies = false;
  sender.send = data => {
    sender.sent.push(JSON.parse(data));
    queueMicrotask(() => receiver.emit("message", { data }));
  };
  receiver.send = data => {
    receiver.sent.push(JSON.parse(data));
    if (!holdReplies) queueMicrotask(() => sender.emit("message", { data }));
  };
  function end() {
    if (sender.state === "terminated") return;
    sender.state = receiver.state = "terminated";
    sender.emit("terminate", {}); receiver.emit("terminate", {});
  }
  sender.terminate = receiver.terminate = end;
  sender.close = receiver.close = end;
  return { sender, receiver, holdReplies: value => { holdReplies = value; },
    reply: message => sender.emit("message", { data: JSON.stringify(message) }) };
}

function recordsFixture() {
  return [objectId, neighborId].map(id => ({
    id, identity: { objectId: id, parentObjectId: null }, label: id,
    revision: { aggregate: 3 },
    information: { content: [{ id: "document:" + id, kind: "document", label: "Source",
      value: { text: "Local canonical content" }, sourceRevision: 3 }] },
  }));
}

function view(revision = 12, selected = objectId) {
  return { schema: "matumbo.view-context/v1", worldId, worldVersion,
    sessionId: "phone-local-session", presenterId, receiverId: "phone",
    cameraAuthority: presenterId, cameraMode: "presenter", viewRevision: revision,
    camera: { position: { x: 0, y: 1, z: 5 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 0, z: 0 } },
    selectedObjectId: selected };
}

async function snapshotFixture(revision = 12, { clear = false } = {}) {
  const records = recordsFixture();
  const projection = projectObjectInformation(records[0], { children: [] });
  const region = projectObjectInformationRegion(projection, "object:information");
  return createObjectSpacePresentationSnapshot({
    viewContext: view(revision, clear ? null : objectId),
    objectSpace: clear ? null : projection.objectSpace,
    interior: clear ? null : { objectId, regionId: "object:information", content: region.content },
    clearInterior: clear,
    objectIndex: { worldVersion, objectIds: records.map(record => record.id) },
  });
}

function runtimeFixture() {
  const path = [], listeners = new Map();
  let regionId = "information", revision = 10, selected = null;
  const movement = {
    isInsideObject: false, interiorObjectId: null,
    getSnapshot: () => ({ worldId, worldVersion, viewRevision: revision, viewContext: view(revision, selected) }),
    getLivePose: () => ({ camera: view().camera, selectedObjectId: selected, viewRevision: revision }),
    setSelectedObjectId(id, options = {}) {
      selected = id;
      if (options.publishChange !== false) { revision++; movement.emit("view"); }
    },
    syncFromRenderer() { return true; },
    subscribe(type, callback) {
      const values = listeners.get(type) ?? new Set(); values.add(callback); listeners.set(type, values);
      return () => values.delete(callback);
    },
    emit(type) { for (const callback of [...(listeners.get(type) ?? [])]) callback({ type }); },
  };
  const runtime = {
    async enterInside(id, region = null) { path.push(id); regionId = region ?? "information"; movement.isInsideObject = true; movement.interiorObjectId = id; revision++; return true; },
    async enterNested(id) { return this.enterInside(id); },
    async exitInside() { path.pop(); movement.isInsideObject = path.length > 0; movement.interiorObjectId = path.at(-1) ?? null; revision++; movement.emit(path.length ? "nested-interior-exited" : "interior-exited"); return true; },
    selectRegion(region) { regionId = region; return true; },
    getInsideSnapshot: () => ({ depth: path.length, objectPath: path.map(id => ({ objectId: id })),
      current: path.length ? { currentRegionId: regionId, region: { id: regionId, content: [] }, navigation: { currentNodeId: regionId } } : null }),
  };
  return { runtime, movement, path };
}

async function pairedWorld(t, { holdReplies = false, holdWorldAck = false,
  acknowledgementTimeoutMs = 250, rejectSnapshot = false } = {}) {
  const transport = connectionPair(); transport.holdReplies(holdReplies);
  const receiverStatuses = [], frameStatuses = [], senderStatuses = [], worldMessages = [];
  const local = runtimeFixture();
  const records = recordsFixture();
  const parent = { ...eventOwner(), location: { origin, href: origin + "/presentation-receiver.html" } };
  const child = { ...eventOwner(), location: { origin }, document: eventOwner(),
    __MATUMBO_RECEIVER_SESSION__: { transport: "presentation", receiverId, sessionId,
      connectionId: sessionId, presenterId, authenticated: true, readOnly: true },
    __TUMBO_OBJECT_SPACE__: local.runtime, __TUMBO_WORLD_MOVEMENT__: local.movement,
    __TUMBO_WORLD_CAMERA__: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), updateMatrixWorld() {} },
    __TUMBO_WORLD_CONTROLS__: { target: new THREE.Vector3(), update() {} },
    __TUMBO_WORLD_RENDERER__: { isWebGLRenderer: true, domElement: { ...eventOwner(), tagName: "CANVAS" } },
    __TUMBO_WORLD__: new THREE.Scene(), __TUMBO_CANONICAL_OBJECT_RECORDS__: records,
  };
  const frame = { hidden: false, style: {}, src: "", contentWindow: {
    postMessage(message, targetOrigin) {
      assert.equal(targetOrigin, origin);
      queueMicrotask(() => child.emit("message", { source: child.parent, origin, data: message }));
    },
  } };
  function deliverWorld(message, overrides = {}) {
    parent.emit("message", { source: frame.contentWindow, origin, data: message, ...overrides });
  }
  child.parent = { postMessage(message, targetOrigin) {
    assert.equal(targetOrigin, origin); worldMessages.push(message);
    if (!(holdWorldAck && message.type === "matumbo:receiver-snapshot-applied")) queueMicrotask(() => deliverWorld(message));
  } };
  const fallback = { hidden: false };
  const bridge = createObjectSpaceReceiverFrame({ globalRoot: parent, frame, fallback, receiverId,
    onStatus: status => frameStatuses.push(status) });
  const list = { ...eventOwner(), connections: [transport.receiver] };
  let worldReceiver = null;
  const receiver = await createPresentationApiReceiverAdapter({
    navigatorRoot: { presentation: { receiver: { connectionList: Promise.resolve(list) } } },
    validateSnapshot: (snapshot, context) => validateObjectSpacePresentationSnapshot(snapshot, {
      objectIndex: { worldVersion, objectIds: records.map(record => record.id) },
      expectedSessionId: context.connectionId, expectedReceiverId: receiverId,
    }),
    onSnapshot: (snapshot, context) => {
      if (rejectSnapshot) throw new Error("TEST_CANONICAL_APPLICATION_REJECTED");
      const pending = bridge.presentAndWait(snapshot, { transport: "presentation", receiverId,
        sessionId: context.connectionId, connectionId: context.connectionId,
        presenterId: snapshot.presenterId, authenticated: true, readOnly: true });
      if (!worldReceiver) worldReceiver = installObjectSpaceWorldReceiver({ globalRoot: child, THREE,
        TransformControlsClass: TransformControls });
      return pending;
    },
    onStatus: status => receiverStatuses.push(status),
  });
  class TransformControls {
    constructor() { this.helper = new THREE.Group(); }
    getHelper() { return this.helper; } addEventListener() {} removeEventListener() {}
    attach() {} detach() {} dispose() {}
  }
  class PresentationRequest { constructor(urls) { assert.deepEqual(urls, [origin + "/presentation-receiver.html"]); } start() { return Promise.resolve(transport.sender); } }
  const sender = createPresentationApiSenderAdapter({ url: origin + "/presentation-receiver.html",
    PresentationRequestRoot: PresentationRequest, acknowledgementTimeoutMs,
    onStatus: status => senderStatuses.push(status) });
  t.after(async () => { await sender.disconnect(); receiver.destroy(); worldReceiver?.destroy(); bridge.destroy(); });
  await sender.connect();
  return { sender, receiver, bridge, get worldReceiver() { return worldReceiver; }, transport, local, frame, fallback,
    child, parent, records, receiverStatuses, frameStatuses, senderStatuses, worldMessages, deliverWorld };
}

test("paired production transports wait for the existing world revision/digest ACK before reporting synchronized", async t => {
  const f = await pairedWorld(t, { holdWorldAck: true });
  assert.equal(f.sender.getSnapshot().connected, true);
  assert.equal(f.sender.getSnapshot().worldSynced, false);
  const bound = await f.sender.bindSnapshot(await snapshotFixture());
  let settled = false;
  const sent = f.sender.publishSnapshot(bound).finally(() => { settled = true; });
  await waitFor(() => f.worldMessages.some(message => message.type === "matumbo:receiver-snapshot-applied"), "world application");
  const ack = f.worldMessages.find(message => message.type === "matumbo:receiver-snapshot-applied");
  assert.equal(settled, false);
  assert.equal(f.sender.getSnapshot().worldSynced, false);
  assert.equal(f.fallback.hidden, false);
  f.deliverWorld({ ...ack, contentDigest: "wrong" });
  f.deliverWorld(ack, { origin: "https://another.example" });
  assert.equal(settled, false);
  f.deliverWorld(ack);
  await sent;
  assert.equal(f.sender.getSnapshot().worldSynced, true);
  assert.equal(f.sender.getSnapshot().appliedRevision, bound.viewRevision);
  assert.equal(f.sender.getSnapshot().appliedDigest, bound.contentDigest);
  assert.deepEqual(f.local.path, [objectId]);
  assert.equal(f.fallback.hidden, true);
});

test("sender ignores stale, wrong-session, wrong-receiver, wrong-presenter and wrong-digest ACKs", async t => {
  const f = await pairedWorld(t, { holdReplies: true });
  const bound = await f.sender.bindSnapshot(await snapshotFixture());
  let settled = false;
  const pending = f.sender.publishSnapshot(bound).finally(() => { settled = true; });
  await waitFor(() => f.transport.receiver.sent.some(value => value.type === "matumbo:presentation-applied"), "transport ACK");
  const ack = f.transport.receiver.sent.find(value => value.type === "matumbo:presentation-applied");
  for (const change of [{ sessionId: "old" }, { receiverId: "other" }, { presenterId: "other" },
    { viewRevision: bound.viewRevision - 1 }, { contentDigest: "wrong" }]) {
    f.transport.reply({ ...ack, ...change });
    await Promise.resolve();
    assert.equal(settled, false);
    assert.equal(f.sender.getSnapshot().worldSynced, false);
  }
  f.transport.reply(ack); await pending;
  assert.equal(f.sender.getSnapshot().worldSynced, true);
});

test("transport receipt cannot mark a newer canonical update synchronized before its own ACK", async t => {
  const f = await pairedWorld(t);
  const first = await f.sender.bindSnapshot(await snapshotFixture(12));
  await f.sender.publishSnapshot(first);
  const oldAck = f.transport.receiver.sent.find(value => value.type === "matumbo:presentation-applied");
  f.transport.holdReplies(true);
  const next = await f.sender.bindSnapshot(await snapshotFixture(13));
  const updating = f.sender.publishUpdate(next);
  await waitFor(() => f.transport.receiver.sent.some(value => value.viewRevision === 13), "new revision ACK");
  f.transport.reply(oldAck);
  assert.equal(f.sender.getSnapshot().worldSynced, false);
  assert.notEqual(f.sender.getSnapshot().appliedRevision, 13);
  const ack = f.transport.receiver.sent.find(value => value.type === "matumbo:presentation-applied" && value.viewRevision === 13);
  f.transport.reply(ack); await updating;
  assert.equal(f.sender.getSnapshot().appliedRevision, 13);
  assert.equal(f.sender.getSnapshot().worldSynced, true);
});

test("missing display ACK times out without reporting synchronized", async t => {
  const f = await pairedWorld(t, { holdReplies: true, acknowledgementTimeoutMs: 40 });
  const bound = await f.sender.bindSnapshot(await snapshotFixture());
  await assert.rejects(f.sender.publishSnapshot(bound), /TIMEOUT/i);
  assert.equal(f.sender.getSnapshot().worldSynced, false);
});

test("receiver application rejection never returns a successful application ACK", async t => {
  const f = await pairedWorld(t, { rejectSnapshot: true, acknowledgementTimeoutMs: 40 });
  const bound = await f.sender.bindSnapshot(await snapshotFixture());
  await assert.rejects(f.sender.publishSnapshot(bound), /REJECT|TIMEOUT/i);
  assert.equal(f.sender.getSnapshot().worldSynced, false);
  assert.equal(f.transport.receiver.sent.some(value => value.type === "matumbo:presentation-applied"), false);
  assert.deepEqual(f.local.path, []);
});

test("disconnect cancels an outstanding ACK and late receipt cannot restore synchronization", async t => {
  const f = await pairedWorld(t, { holdReplies: true });
  const bound = await f.sender.bindSnapshot(await snapshotFixture());
  const pending = f.sender.publishSnapshot(bound);
  const rejected = assert.rejects(pending, /DISCONNECT|CANCEL|CLOSED/i);
  await waitFor(() => f.transport.receiver.sent.some(value => value.type === "matumbo:presentation-applied"), "held receipt");
  const ack = f.transport.receiver.sent.find(value => value.type === "matumbo:presentation-applied");
  await f.sender.disconnect(); await rejected;
  f.transport.reply(ack);
  assert.equal(f.sender.getSnapshot().connected, false);
  assert.equal(f.sender.getSnapshot().worldSynced, false);
});

test("canonical clear returns the remote runtime to exterior only after the new accepted ACK", async t => {
  const f = await pairedWorld(t);
  await f.sender.publishSnapshot(await f.sender.bindSnapshot(await snapshotFixture(12)));
  const clear = await f.sender.bindSnapshot(await snapshotFixture(13, { clear: true }));
  await f.sender.publishUpdate(clear);
  assert.deepEqual(f.local.path, []);
  assert.equal(f.sender.getSnapshot().appliedRevision, 13);
  assert.equal(f.worldReceiver.getSnapshot().selectedObjectId, null);
  assert.equal(f.sender.getSnapshot().worldSynced, true);
});

test("semantic pinch selection reaches the real canonical host/publisher and acknowledged receiver without transmitting sensor samples", async t => {
  const f = await pairedWorld(t);
  const source = runtimeFixture(), mounted = new Set();
  const neighborBefore = JSON.stringify(f.records[1]);
  const publisher = createMultiEndpointObjectSpacePublisher({
    getViewContext: async () => source.movement.getSnapshot().viewContext,
    getObjectIndex: async () => ({ worldVersion, objectIds: f.records.map(record => record.id) }),
    endpoints: [f.sender],
  });
  const host = createObjectSpacePresentationHost({ runtime: source.runtime, movement: source.movement,
    THREE, resolveRecord: id => f.records.find(record => record.id === id), publisher,
    sceneAdapter: { mount: group => mounted.add(group), unmount: group => mounted.delete(group) } });
  t.after(() => host.destroy({ exitRuntime: false }));
  const gestures = createHandGestures();
  gestures.update([{ type: "posechange", hand: "Right", pose: "pointing", x: 0.5, y: 0.5 },
    { type: "pinchstart", hand: "Right", x: 0.5, y: 0.5 }], 1000);
  const emitted = gestures.update([{ type: "pinchend", hand: "Right", x: 0.5, y: 0.5 }], 1100);
  assert.equal(emitted.filter(event => event.type === "select").length, 1);
  // Explicit fixture dispatch for a known ray hit. Production phone-route
  // wiring and physical hand tracking remain separate acceptance gates.
  await host.enterSelected(objectId);
  assert.deepEqual(source.path, [objectId]);
  assert.deepEqual(f.local.path, [objectId]);
  assert.equal(f.sender.getSnapshot().worldSynced, true);
  assert.equal(JSON.stringify(f.records[1]), neighborBefore);
  assert.equal(mounted.size, 1);
  const payload = f.transport.sender.sent.at(-1);
  assert.equal(payload.schema, "matumbo.object-space-presentation/2");
  assert.equal(payload.objectSpace.objectId, objectId);
  for (const forbidden of ["landmarks", "cameraFrame", "video", "rawHand", "sensorSamples"]) {
    assert.equal(Object.hasOwn(payload, forbidden), false);
  }
});
