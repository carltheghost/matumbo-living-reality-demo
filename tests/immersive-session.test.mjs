import test from "node:test";
import assert from "node:assert/strict";
import { createImmersiveSession, XR_SESSION_OPTIONS } from "../src/render/immersive-session.js";
import { createXrObserverAdapter } from "../src/presentation/object-space-presentation.js";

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
  }
  add(child) { this.children.push(child); child.parent = this; return child; }
  addEventListener() {}
  removeEventListener() {}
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
  return {
    children: [],
    hidden: false,
    disabled: false,
    style: {},
    dataset: {},
    textContent: "",
    append(...nodes) { this.children.push(...nodes); },
    addEventListener() {},
    removeEventListener() {},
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
        assert.equal(mode, "immersive-ar");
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

test("XR entry does not claim device support before it is checked", async () => {
  const harness = createHarness();
  const session = createImmersiveSession({
    THREE: FakeThree,
    renderer: harness.renderer,
    scene: harness.scene,
    camera: harness.camera,
    controls: harness.controls,
    documentRoot: harness.documentRoot,
    navigatorRoot: harness.navigatorRoot,
  });
  assert.equal(harness.body.children[0].children.at(-1).textContent,"XR checking · same local world retained");
  await session.destroy();
});

test("XR entry reports when this browser has no WebXR API", async () => {
  const harness = createHarness();
  harness.navigatorRoot.xr.requestSession = undefined;
  const session = createImmersiveSession({
    THREE: FakeThree,
    renderer: harness.renderer,
    scene: harness.scene,
    camera: harness.camera,
    controls: harness.controls,
    documentRoot: harness.documentRoot,
    navigatorRoot: harness.navigatorRoot,
  });
  assert.equal(harness.body.children[0].children.at(-1).textContent,"XR unavailable · desktop field retained");
  await session.destroy();
});

test("XR capability results gate the matching buttons without requesting a session", async () => {
  const harness = createHarness();
  let requested = 0;
  harness.navigatorRoot.xr.isSessionSupported = async (mode) => mode === "immersive-vr";
  harness.navigatorRoot.xr.requestSession = async () => { requested += 1; throw new Error("should not start from a capability probe"); };
  const session = createImmersiveSession({
    THREE: FakeThree,
    renderer: harness.renderer,
    scene: harness.scene,
    camera: harness.camera,
    controls: harness.controls,
    documentRoot: harness.documentRoot,
    navigatorRoot: harness.navigatorRoot,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const toolbar = harness.body.children[0];
  assert.equal(toolbar.children[0].disabled, false);
  assert.equal(toolbar.children[1].disabled, true);
  assert.match(toolbar.children.at(-1).textContent, /VR ready/);
  assert.equal(requested, 0);
  await session.destroy();
});

test("shared immersive session starts AR on the canonical renderer and restores desktop state", async () => {
  const harness = createHarness();
  const statuses = [];
  const selected = [];

  const session = createImmersiveSession({
    THREE: FakeThree,
    renderer: harness.renderer,
    scene: harness.scene,
    camera: harness.camera,
    controls: harness.controls,
    targets: [harness.target],
    onSelect: (object, metadata) => selected.push({ object, metadata }),
    onStatus: (status) => statuses.push(status),
    documentRoot: harness.documentRoot,
    navigatorRoot: harness.navigatorRoot,
  });

  assert.equal(harness.renderer.xr.enabled, true);
  assert.equal(session.active, false);
  assert.equal(session.getSnapshot().controllerCount, 2);

  const lensBackground = { id: "active Reality Lens background" };
  harness.scene.background = lensBackground;
  harness.renderer.setClearAlpha(0.73);

  const started = await session.start("immersive-ar");
  assert.equal(started, true);
  assert.equal(session.active, true);
  assert.equal(session.mode, "immersive-ar");
  assert.equal(harness.scene.background, null);
  assert.equal(harness.renderer.getClearAlpha(), 0);

  const active = statuses.find((entry) => entry.state === "active");
  assert.equal(active.mode, "immersive-ar");
  assert.equal(active.localOnly, true);
  assert.equal(active.externalExecution, false);

  harness.controllers[0].dispatchEvent?.({ type: "select" });
  assert.equal(selected.length, 0);

  await session.destroy();
  assert.equal(harness.ended, true);
  assert.equal(session.active, false);
  assert.equal(harness.scene.background, lensBackground);
  assert.equal(harness.renderer.getClearAlpha(), 0.73);
});

test("reset without an XR attempt leaves the active Reality Lens presentation alone", async () => {
  const harness = createHarness();
  const session = createImmersiveSession({
    THREE: FakeThree,
    renderer: harness.renderer,
    scene: harness.scene,
    camera: harness.camera,
    controls: harness.controls,
    documentRoot: harness.documentRoot,
    navigatorRoot: harness.navigatorRoot,
  });
  const lensBackground = { id: "current lens background" };
  harness.scene.background = lensBackground;
  harness.renderer.setClearAlpha(0.6);

  session.reset();
  await session.destroy();

  assert.equal(harness.scene.background, lensBackground);
  assert.equal(harness.renderer.getClearAlpha(), 0.6);
});

test("XR session end restores desktop controls and observer presentation",async()=>{
 const harness=createHarness();
 const session=createImmersiveSession({
  THREE:FakeThree,renderer:harness.renderer,scene:harness.scene,camera:harness.camera,
  controls:harness.controls,documentRoot:harness.documentRoot,navigatorRoot:harness.navigatorRoot,
 });
 const background={id:"desktop-background"};harness.scene.background=background;harness.renderer.setClearAlpha(.6);
 assert.equal(await session.start("immersive-ar"),true);
 assert.equal(session.active,true);assert.equal(harness.controls.enabled,false);
 await harness.endSession();
 assert.equal(session.active,false);assert.equal(session.mode,null);
 assert.equal(harness.controls.enabled,true);
 assert.equal(harness.scene.background,background);assert.equal(harness.renderer.getClearAlpha(),.6);
 await session.destroy();
});

test("XR observer queues a bound presentation snapshot, applies it after gesture entry, and disconnects on exit",async()=>{
 const harness=createHarness(),applied=[];
 let observer=null;
 const session=createImmersiveSession({
  THREE:FakeThree,renderer:harness.renderer,scene:harness.scene,camera:harness.camera,controls:harness.controls,
  documentRoot:harness.documentRoot,navigatorRoot:harness.navigatorRoot,
  onPresentationSnapshot:snapshot=>applied.push(snapshot),
  onSessionStarted:async()=>observer.connect(),
  onSessionEnded:async()=>observer.disconnect(),
 });
 observer=createXrObserverAdapter({immersiveSession:session,applySnapshot:snapshot=>session.applyPresentationSnapshot(snapshot)});
 const source={
  schema:"matumbo.object-space-presentation/1",worldId:"w",worldVersion:"v1",sessionId:"s1",
  presenterId:"phone",receiverId:"local-xr-observer",viewRevision:4,
  viewContext:{worldId:"w",worldVersion:"v1",sessionId:"s1",presenterId:"phone",
   receiverId:"local-xr-observer",viewRevision:4,selectedObjectId:"obj-1"},
  objectSpace:{objectId:"obj-1",items:[{id:"evidence-1",kind:"evidence"}]},
  interior:{objectId:"obj-1",regionId:"core",content:[{contentId:"evidence-1"}],contentCount:1},
  readOnly:true,canonicalMutation:false,
 };
 const bound=await observer.bindSnapshot(source);
 assert.equal(await observer.verifyBinding(source,bound),true);
 const queued=await observer.publishSnapshot(bound);
 assert.equal(queued.queued,true);
 assert.equal(applied.length,0);
 assert.equal(await session.start("immersive-ar"),true);
 assert.equal(session.active,true);
 assert.equal(applied.length,1);
 assert.equal(applied[0].viewRevision,4);
 assert.equal(session.getPresentationSnapshot().applied,true);
 await harness.endSession();
 assert.equal(session.active,false);
 assert.equal(observer.getSnapshot().connected,false);
 assert.equal(session.getPresentationSnapshot().applied,false);
 await session.destroy();
});
