import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { installObjectSpaceWorldReceiver } from "../src/presentation/object-space-world-receiver.js";
import { validateObjectSpaceReceiverSession } from "../src/presentation/object-space-receiver-frame.js";
import { createWorldMovement } from "../src/render/world-movement.js";
import { createRealityLensNavigation } from "../src/render/reality-lens-navigation.js";
import * as THREE from "../vendor/three-r179.1/build/three.module.js";

// Execute the production startup handoff with bounded renderer/owner fixtures.
// Real trusted mouse/touch/keyboard dispatch remains the browser CI gate.
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const startup = main.slice(main.indexOf("// The clean landing is owned by Reality Assembly itself."),
  main.indexOf("renderer.setAnimationLoop(animate)"));
const historyStart = main.indexOf("globalThis.addEventListener?.('popstate', () => {");
const historyRestore = main.slice(historyStart,
  main.indexOf("if (new URLSearchParams(globalThis.location?.search ?? '').get('panel') === 'asset-market')", historyStart));

function session(transport = "cast") {
  return { authenticated: true, readOnly: true, transport, presenterId: "presenter",
    receiverId: transport === "cast" ? "cast-receiver" : "presentation-projector",
    sessionId: "transport-session", ...(transport === "cast" ? { senderId: "sender" } : { connectionId: "transport-session" }) };
}

function start({ search = "?feature=reality-lens", receiverSession = null, receiverMarker = false, installed = true } = {}) {
  const opens = [], closed = [], spaces = [], selections = [], listeners = new Map(), camera = { position: { set() {} } };
  const controls = { target: { set() {} }, update() {} };
  const context = {
    location: { search, hash: "" }, URLSearchParams, validateObjectSpaceReceiverSession,
    addEventListener: (name, handler) => listeners.set(name, handler),
    document: { documentElement: { dataset: receiverMarker ? { objectSpaceReceiver: "true" } : {} } },
    window: { __MATUMBO_RECEIVER_SESSION__: receiverSession,
      __MATUMBO_OBJECT_SPACE_WORLD_RECEIVER__: installed ? { getSnapshot() {} } : null },
    featureNavigator: { close: () => closed.push("navigator"), getSnapshot: () => ({ activeId: "reality-lens" }),
      select: (...args) => selections.push(args) },
    realityAssembly: { open: options => opens.push(options ?? null), update() {},
      openSpace: id => spaces.push(id), overview: () => spaces.push(null) },
    setBlockWorldPresentation() {}, exposeRealityAssemblyFeaturePanel: () => false,
    camera, controls, desiredCameraPosition: { copy() {} }, desiredTarget: { copy() {} },
    cameraPositionTween: 1, cameraTween: 1,
    CLEAN_LANDING_CAMERA: { position: [0, 10, 190], target: [0, 0, 0] },
  };
  context.window.location = context.location;
  context.realityLensNavigation = createRealityLensNavigation({
    getAssembly: () => context.realityAssembly, getNavigator: () => context.featureNavigator, windowRoot: context.window,
  });
  runInNewContext(startup, context, { timeout: 1000 });
  runInNewContext(historyRestore, context, { timeout: 1000 });
  return { opens, closed, context, spaces, selections,
    restoreHistory(search) { context.location.search = search; listeners.get('popstate')(); } };
}

for (const transport of ["cast", "presentation"]) {
  test(transport + " authenticated receiver keeps the existing Assembly owner inactive at startup", () => {
    const result = start({ receiverSession: session(transport), receiverMarker: true });
    assert.equal(result.opens.length, 0, "the receiver's world must not be covered by the landing feature card");
    assert.deepEqual(result.closed, ["navigator"]);
    assert.equal(result.context.cameraTween, 0);
    assert.equal(result.context.cameraPositionTween, 0);
  });
}

test("ordinary clean root still opens the canonical Reality Assembly", () => {
  const result = start({ search: "" });
  assert.deepEqual(result.opens, [null]);
  assert.deepEqual(result.closed, ["navigator"]);
});

test("ordinary explicit feature still opens its existing Assembly surface", () => {
  const result = start();
  assert.equal(result.opens.length, 1);
  assert.equal(result.opens[0].featureId, null, "the existing Reality Lens owner opens its overview without selecting itself as a child");
  assert.equal(result.opens[0].lensMode, true);
});

for (const transport of ["cast", "presentation"]) {
  test(transport + " keeps ordinary space routes from taking over its authenticated world on startup or history", () => {
    const routes = ['worlds', 'people', 'network', 'value', 'agents', 'experiences', 'unknown', 'agents&space=worlds']
      .map(space => '?feature=reality-lens&space=' + space);
    for (const search of routes) {
      const result = start({ search, receiverSession: session(transport), receiverMarker: true });
      for (const route of routes) result.restoreHistory(route);
      assert.deepEqual(result.opens, [], 'ordinary navigation must not mount an Assembly card over a receiver');
      assert.deepEqual(result.spaces, []);
      assert.deepEqual(result.selections, [], 'ordinary navigation cannot change the receiver selection');
    }
  });
}

test("ordinary space URLs and Back retain the real navigation adapter", () => {
  const result = start({ search: '?feature=reality-lens&space=agents' });
  assert.deepEqual(result.spaces, ['agents']);
  result.restoreHistory('?feature=reality-lens&space=worlds');
  assert.deepEqual(result.spaces, ['agents', 'worlds']);
  result.restoreHistory('?feature=reality-lens&space=unknown');
  assert.deepEqual(result.spaces, ['agents', 'worlds', null]);
});

test("a URL flag or incomplete session cannot claim the receiver startup branch", () => {
  for (const options of [
    { search: "?feature=reality-lens&object-space-receiver=1" },
    { receiverSession: session(), receiverMarker: false },
    { receiverSession: { ...session(), authenticated: false }, receiverMarker: true },
    { receiverSession: { ...session(), readOnly: false }, receiverMarker: true },
    { receiverSession: { ...session(), sessionId: "" }, receiverMarker: true },
    { receiverSession: { ...session(), transport: "presentation" }, receiverMarker: true },
    { receiverSession: session(), receiverMarker: true, installed: false },
  ]) assert.equal(start(options).opens.length, 1);
});

function target() {
  const listeners = new Map();
  return {
    addEventListener(type, callback) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(callback); },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    emit(type, event) { for (const callback of listeners.get(type) ?? []) callback(event); },
  };
}

async function receiverFixture(t, initialTabIndex = null, { nativeMovement = false, startSelected = true } = {}) {
  const document = { ...target(), activeElement: null, body: { tagName: "BODY" } };
  const attributes = new Map(initialTabIndex === null ? [] : [["tabindex", initialTabIndex]]);
  const canvas = { ...target(), tagName: "CANVAS",
    getAttribute: key => attributes.get(key) ?? null,
    setAttribute: (key, value) => attributes.set(key, String(value)),
    removeAttribute: key => attributes.delete(key),
    focus: () => { document.activeElement = canvas; },
  };
  const path = [];
  const runtime = {
    async enterInside(id) { path.push(id); return true; },
    async enterNested(id) { path.push(id); return true; },
    async exitInside() { path.pop(); return true; }, async selectRegion() { return true; },
    getInsideSnapshot: () => ({ depth: path.length, objectPath: path.map(objectId => ({ objectId })) }),
  };
  const root = { ...target(), document, location: { origin: "https://matumbo.example" }, parent: { postMessage() {} },
    __MATUMBO_RECEIVER_SESSION__: session(), __TUMBO_OBJECT_SPACE__: runtime,
    __TUMBO_WORLD_MOVEMENT__: { setSelectedObjectId() {} }, __TUMBO_WORLD_CAMERA__: {},
    __TUMBO_WORLD_CONTROLS__: { target: { set() {} }, update() {} },
    __TUMBO_WORLD_RENDERER__: { isWebGLRenderer: true, domElement: canvas },
    __TUMBO_WORLD__: { add() {}, traverse() {} }, __TUMBO_CANONICAL_OBJECT_RECORDS__: [{ id: "canonical-object" }, { id: "canonical-neighbor" }],
  };
  if (nativeMovement) {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 2, 8);
    const controls = { ...target(), target: new THREE.Vector3(0, 2, 0), update() {} };
    root.__TUMBO_WORLD_CAMERA__ = camera;
    root.__TUMBO_WORLD_CONTROLS__ = controls;
    root.__TUMBO_WORLD_MOVEMENT__ = createWorldMovement({ THREE, camera, controls, documentRoot: document,
      worldId: "world:test", worldVersion: "fixture-v1", sessionId: "transport-session", presenterId: "presenter",
      getSelectedObjectId: () => root.__TUMBO_SELECTED_OBJECT_ID__ ?? null,
      onSelectedObjectId: id => { root.__TUMBO_SELECTED_OBJECT_ID__ = id; },
      getObjectIndex: () => ({ worldVersion: "fixture-v1", objectIds: new Set(root.__TUMBO_CANONICAL_OBJECT_RECORDS__.map(record => record.id)) }),
    });
  }
  class TransformControls { getHelper() { return { visible: false }; } addEventListener() {} removeEventListener() {} detach() {} dispose() {} }
  const receiver = installObjectSpaceWorldReceiver({ globalRoot: root,
    THREE: { Raycaster: class {}, Vector2: class {} }, TransformControlsClass: TransformControls });
  t.after(() => { receiver.destroy(); root.__TUMBO_WORLD_MOVEMENT__.destroy?.(); });
  await Promise.resolve();
  assert.equal(receiver.getSnapshot().worldReady, true);
  if (startSelected) receiver.selectObject("canonical-object");
  function key(key, target = canvas, extra = {}) {
    const event = { key, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
    document.emit("keydown", event);
    return event;
  }
  return { receiver, canvas, document, path, key, root, movement: root.__TUMBO_WORLD_MOVEMENT__ };
}

test("receiver canvas owns focus and Enter/Escape through the installed input handler", async t => {
  const fixture = await receiverFixture(t);
  assert.equal(fixture.canvas.getAttribute("tabindex"), "0", "keyboard users must be able to focus the production canvas");
  fixture.canvas.emit("pointerdown", { button: 0 });
  assert.equal(fixture.document.activeElement, fixture.canvas, "canvas pointer input must establish keyboard focus");
  const enter = fixture.key("Enter");
  await Promise.resolve();
  assert.deepEqual(fixture.path, ["canonical-object"]);
  assert.equal(enter.defaultPrevented, true);
  const escape = fixture.key("Escape");
  await Promise.resolve();
  assert.equal(fixture.path.length, 0);
  assert.equal(escape.defaultPrevented, true);
  fixture.key("Enter", fixture.canvas, { defaultPrevented: true });
  await Promise.resolve();
  assert.equal(fixture.path.length, 0, "an earlier UI owner may still consume the key");
  fixture.receiver.destroy();
  assert.equal(fixture.canvas.getAttribute("tabindex"), null);
});

test("receiver keyboard leaves editing and native UI activation to their existing owners", async t => {
  const fixture = await receiverFixture(t);
  const targets = ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "SUMMARY"].map(tagName => ({ tagName }));
  targets.push({ tagName: "DIV", isContentEditable: true }, { tagName: "SPAN", closest: () => ({ tagName: "BUTTON" }) });
  for (const target of targets) {
    const event = fixture.key("Enter", target);
    await Promise.resolve();
    assert.equal(fixture.path.length, 0, "Enter on " + target.tagName + " must not open the selected world object");
    assert.equal(event.defaultPrevented, false);
  }
  for (const extra of [{ repeat: true }, { isComposing: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
    fixture.key("Enter", fixture.canvas, extra);
    await Promise.resolve();
    assert.equal(fixture.path.length, 0);
  }
});

test("receiver preserves a canvas tabindex owned by another accessibility adapter", async t => {
  const fixture = await receiverFixture(t, "3");
  assert.equal(fixture.canvas.getAttribute("tabindex"), "3");
  fixture.receiver.destroy();
  assert.equal(fixture.canvas.getAttribute("tabindex"), "3");
});

test("native block selection reaches the receiver even when native window capture consumes pointerup", async t => {
  const fixture = await receiverFixture(t, null, { nativeMovement: true, startSelected: false });
  const nativeCanvas = new Map(), nativeWindow = new Map();
  const addCanvasListener = fixture.canvas.addEventListener;
  fixture.canvas.addEventListener = (type, callback, options) => {
    if (options?.capture === true && !nativeCanvas.has(type)) nativeCanvas.set(type, callback);
  };
  let nativeSelectedId = null;
  const block = { id: "canonical-object" };
  const blockWorld = {
    resolveTarget: () => block, resolveContentTarget: () => null,
    beginDirectManipulation(id) { nativeSelectedId = id; return { blockId: id }; },
    completeDirectManipulation: () => ({ action: "direct-drag-cancel", blockId: nativeSelectedId }),
    registerFieldTap() {}, clearFieldTap() {},
  };
  const context = {
    window: fixture.root, worldMovement: fixture.movement, renderer: { domElement: fixture.canvas },
    blockWorld, blockWorldPresentationActive: true, directPointerKind: null,
    personStudio: null, realityAssembly: { active: false }, cubeDive: null,
    mouse: {}, camera: fixture.root.__TUMBO_WORLD_CAMERA__, controls: fixture.root.__TUMBO_WORLD_CONTROLS__, raycaster: { setFromCamera() {} },
    updateMouseFromPointer() {}, raycastVisibleTargets: () => ({ object: {} }),
    sportsEvidenceLayer: null, worldEvidenceLayer: null,
    addEventListener(type, callback, options) { if (options?.capture === true) nativeWindow.set(type, callback); },
  };
  const handlers = main.slice(main.indexOf("let directPointerActive = false;"), main.indexOf("let xrPresentationObserver=null;"));
  try { runInNewContext(handlers, context, { timeout: 1000 }); }
  finally { fixture.canvas.addEventListener = addCanvasListener; }
  const down = { button: 0, pointerId: 7, pointerType: "touch", clientX: 10, clientY: 10,
    target: fixture.canvas, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
  nativeCanvas.get("pointerdown")(down);
  assert.equal(nativeSelectedId, block.id, "the existing native block gesture must remain the selection owner");
  const up = { ...down, stopped: false };
  nativeWindow.get("pointerup")(up);
  assert.equal(up.stopped, true, "the production native window capture handler must still consume its completed gesture");
  // The consumed event never visits document/canvas pointerup listeners.
  assert.equal(fixture.movement.getSnapshot().viewContext.selectedObjectId, block.id);
  assert.equal(fixture.receiver.getSnapshot().selectedObjectId, block.id);
  fixture.key("Enter");
  await Promise.resolve();
  assert.deepEqual(fixture.path, [block.id]);
  fixture.key("Escape");
  await Promise.resolve();
  assert.equal(fixture.path.length, 0);
  block.id = "not-pinned-in-world";
  nativeCanvas.get("pointerdown")({ ...down, stopped: false });
  assert.equal(fixture.movement.getSnapshot().viewContext.selectedObjectId, "canonical-object", "unpublished draft objects must not enter the pinned movement index");
  assert.equal(fixture.receiver.getSnapshot().selectedObjectId, "canonical-object");
});

test("receiver observes movement selection without feedback and releases its subscription", async t => {
  const fixture = await receiverFixture(t, null, { nativeMovement: true, startSelected: false });
  const initialRevision = fixture.movement.getSnapshot().viewRevision;
  fixture.movement.setSelectedObjectId("canonical-object");
  assert.equal(fixture.receiver.getSnapshot().selectedObjectId, "canonical-object");
  assert.equal(fixture.movement.getSnapshot().viewRevision, initialRevision + 1, "adopting native selection cannot publish a second movement update");
  fixture.movement.setSelectedObjectId(null);
  assert.equal(fixture.receiver.getSnapshot().selectedObjectId, null);
  assert.equal(fixture.receiver.getSnapshot().transformEnabled, false);
  fixture.movement.setSelectedObjectId("canonical-neighbor");
  assert.equal(fixture.receiver.getSnapshot().selectedObjectId, "canonical-neighbor");
  fixture.receiver.destroy();
  fixture.movement.setSelectedObjectId("canonical-object");
  assert.equal(fixture.receiver.getSnapshot().selectedObjectId, "canonical-neighbor", "a disposed receiver must stop observing movement selection");
});
