import test from "node:test";
import assert from "node:assert/strict";
import { createImmersiveSession, XR_SESSION_OPTIONS } from "../src/render/immersive-session.js";

class FakeVector3 {
  constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  applyMatrix4() { return this; }
  setFromMatrixPosition() { return this; }
}

class FakeMatrix4 {
  identity() { return this; }
  extractRotation() { return this; }
}

class FakeGeometry {
  setFromPoints() { return this; }
  dispose() {}
}

class FakeMaterial {
  constructor(options = {}) { this.options = options; }
  dispose() {}
}

class FakeObject {
  constructor() {
    this.children = [];
    this.parent = null;
    this.visible = true;
    this.userData = {};
    this.matrixWorld = {};
    this.scale = new FakeVector3(1, 1, 1);
    this.listeners = new Map();
  }
  add(child) { this.children.push(child); child.parent = this; return child; }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }
  removeEventListener(type, handler) { this.listeners.get(type)?.delete(handler); }
  dispatchEvent(event) {
    for (const handler of this.listeners.get(event.type) ?? []) handler(event);
  }
  remove(child) {
    this.children = this.children.filter((entry) => entry !== child);
    if (child.parent === this) child.parent = null;
  }
  updateWorldMatrix() {}
}

class FakeLine extends FakeObject {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

class FakeRaycaster {
  constructor() { this.ray = { origin: new FakeVector3(), direction: new FakeVector3() }; }
  intersectObjects(objects) {
    return objects.length ? [{ object: objects[0], distance: 1 }] : [];
  }
}

const FakeThree = {
  Raycaster: FakeRaycaster,
  Matrix4: FakeMatrix4,
  Vector3: FakeVector3,
  BufferGeometry: FakeGeometry,
  LineBasicMaterial: FakeMaterial,
  Line: FakeLine,
};

function fakeElement() {
  const listeners = new Map();
  return {
    children: [],
    hidden: false,
    disabled: false,
    style: {},
    dataset: {},
    textContent: "",
    append(...nodes) { this.children.push(...nodes); },
    addEventListener(type, handler) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(handler); },
    removeEventListener(type, handler) { listeners.get(type)?.delete(handler); },
    dispatchEvent(event) { for (const handler of listeners.get(event.type) ?? []) handler(event); },
    setAttribute() {},
    remove() {},
  };
}

function createHarness() {
  const body = fakeElement();
  const documentRoot = {
    body,
    createElement: () => fakeElement(),
  };

  const scene = new FakeObject();
  scene.background = { id: "background" };

  const controllers = [new FakeObject(), new FakeObject()];
  const renderer = {
    xr: {
      enabled: false,
      referenceSpace: null,
      session: null,
      getController(index) { return controllers[index]; },
      setReferenceSpaceType(type) { this.referenceSpace = type; },
      async setSession(session) { this.session = session; },
      isPresenting: false,
    },
    getClearAlpha() { return this.clearAlpha ?? 1; },
    setClearAlpha(value) { this.clearAlpha = value; },
  };

  const target = new FakeObject();
  let endHandler = null;
  let ended = false;

  const navigatorRoot = {
    xr: {
      async isSessionSupported(mode) {
        return mode === "immersive-vr" || mode === "immersive-ar";
      },
      async requestSession(mode, options) {
        assert.equal(mode, "immersive-vr");
        assert.deepEqual(options.optionalFeatures, XR_SESSION_OPTIONS.optionalFeatures);
        assert.deepEqual(options.domOverlay, { root: body });
        return {
          inputSources: [],
          addEventListener(type, handler) {
            if (type === "end") endHandler = handler;
          },
          async end() {
            ended = true;
            endHandler?.();
          },
        };
      },
    },
  };

  return {
    body,
    documentRoot,
    scene,
    renderer,
    controllers,
    camera: {},
    controls: { enabled: true },
    target,
    navigatorRoot,
    async endSession() { ended = true; endHandler?.(); },
    get ended() { return ended; },
  };
}


function primaryAction(controller) {
  controller.dispatchEvent({ type: "selectstart" });
  controller.dispatchEvent({ type: "select" });
  controller.dispatchEvent({ type: "selectend" });
}
function makeOwner(harness, selected = []) {
  return createImmersiveSession({
    THREE: FakeThree, ...harness, allowedModes: ["immersive-vr"],
    targets: [harness.target],
    onSelect: (object, metadata) => selected.push({ object, metadata }),
  });
}

test("complete XR primary action opens one object once, on completed selection", async (t) => {
  const harness = createHarness(), selected = [], owner = makeOwner(harness, selected);
  t.after(() => owner.destroy());
  assert.equal(await owner.start("immersive-vr"), true);
  harness.controllers[0].dispatchEvent({ type: "selectstart" });
  assert.equal(selected.length, 0, "press begins without prematurely navigating");
  harness.controllers[0].dispatchEvent({ type: "select" });
  harness.controllers[0].dispatchEvent({ type: "selectend" });
  assert.equal(selected.length, 1, "one press/release enters only one object level");
  assert.equal(selected[0].object, harness.target, "selection uses canonical target reference");
});

test("canceled or disconnected XR primary action does not open an object", async (t) => {
  const harness = createHarness(), selected = [], owner = makeOwner(harness, selected);
  t.after(() => owner.destroy());
  assert.equal(await owner.start("immersive-vr"), true);
  harness.controllers[0].dispatchEvent({ type: "selectstart" });
  harness.controllers[0].dispatchEvent({ type: "selectend" });
  assert.equal(selected.length, 0, "without select, primary action was not completed");
});

test("two controllers and repeated primary actions remain independently usable", async (t) => {
  const harness = createHarness(), selected = [], owner = makeOwner(harness, selected);
  t.after(() => owner.destroy());
  await owner.start("immersive-vr");
  primaryAction(harness.controllers[0]);
  primaryAction(harness.controllers[1]);
  primaryAction(harness.controllers[0]);
  assert.equal(selected.length, 3, "each full primary action produces one activation");
  assert.ok(selected.every(entry => entry.object === harness.target));
});

test("runtime hand primary action follows the same single-activation path", async (t) => {
  const harness = createHarness(), selected = [];
  const request = harness.navigatorRoot.xr.requestSession;
  harness.navigatorRoot.xr.requestSession = async (...args) => {
    const session = await request(...args);
    session.inputSources = [{ handedness: "left", hand: {} }];
    session.enabledFeatures = ["local-floor", "hand-tracking"];
    return session;
  };
  const owner = makeOwner(harness, selected);
  t.after(() => owner.destroy());
  await owner.start("immersive-vr");
  primaryAction(harness.controllers[0]);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].metadata.source, "xr");
  assert.equal(selected[0].metadata.handTracking, true);
  assert.equal(selected[0].metadata.localOnly, true);
  // This checks the runtime primary-action contract. It does not validate hand joints or physical tracking.
});

test("no object selection escapes before XR entry or after session suspension", async (t) => {
  const harness = createHarness(), selected = [], owner = makeOwner(harness, selected);
  t.after(() => owner.destroy());
  primaryAction(harness.controllers[0]);
  assert.equal(selected.length, 0, "no active XR session");
  await owner.start("immersive-vr");
  primaryAction(harness.controllers[0]);
  assert.equal(selected.length, 1);
  await owner.suspend();
  primaryAction(harness.controllers[0]);
  assert.equal(selected.length, 1, "late queued primary events after suspend are inert");
  assert.equal(harness.controls.enabled, true);
  await owner.start("immersive-vr");
  primaryAction(harness.controllers[0]);
  assert.equal(selected.length, 2, "explicit restart restores interaction once");
});

test("destroy removes both controllers and their selection listeners", async () => {
  const harness = createHarness(), selected = [], owner = makeOwner(harness, selected);
  await owner.start("immersive-vr");
  await owner.destroy();
  await owner.destroy();
  primaryAction(harness.controllers[0]);
  primaryAction(harness.controllers[1]);
  assert.equal(selected.length, 0);
  for (const controller of harness.controllers) {
    assert.equal(controller.parent, null);
    assert.equal(controller.listeners.get("select")?.size ?? 0, 0);
    assert.equal(controller.listeners.get("selectstart")?.size ?? 0, 0);
  }
  assert.equal(harness.controls.enabled, true);
});

test("native button activation preserves user activation before async XR setup", async (t) => {
  const harness = createHarness();
  let activated = false, requests = 0;
  const request = harness.navigatorRoot.xr.requestSession;
  harness.navigatorRoot.xr.requestSession = (...args) => {
    requests++;
    assert.equal(activated, true, "requestSession must occur during the button's native activation callback");
    return request(...args);
  };
  const owner = makeOwner(harness);
  t.after(() => owner.destroy());
  await new Promise(resolve => setTimeout(resolve, 0));
  const [vr, ar] = harness.body.children[0].children;
  assert.equal(vr.type, "button", "native button semantics permit keyboard activation");
  assert.equal(vr.disabled, false);
  assert.equal(ar.disabled, true, "production VR-first gate is retained");
  activated = true;
  vr.dispatchEvent({ type: "click" });
  activated = false;
  assert.equal(requests, 1);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(owner.active, true);
  // Browser Enter/Space/focus acceptance remains a separate real browser test.
});
