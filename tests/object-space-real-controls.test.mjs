import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";
import { createContext, runInContext, runInNewContext } from "node:vm";
import * as THREE from "../vendor/three-r179.1/build/three.module.js";
import { createLivingRealityProjection } from "../src/core/demo-projection.js";
import { createObjectInteriorScene } from "../src/render/object-interior.js";
import { createWorldMovement } from "../src/render/world-movement.js";
import { createObjectSpaceRuntime } from "../src/render/object-space-runtime.js";
import { isInteriorPathClear } from "../src/domains/object-interior.js";
register("./three-resolve-hooks.mjs", import.meta.url);
const { OrbitControls } = await import("../vendor/three-r179.1/examples/jsm/controls/OrbitControls.js");

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const mountSource = main.slice(main.indexOf("  mountInterior(record, manifest,"), main.indexOf("\n  onSnapshot: ({reason,snapshot})"));
const animate = main.slice(main.indexOf("function animate(){"), main.indexOf("\npersonStudio=createPersonStudio"));
const trailingControlsUpdate = animate.match(/if\(!renderer\.xr\.isPresenting[^\n]*controls\.update\(\);/g).at(-1);

function observer(camera, controls) {
  return { position: camera.position.toArray(), target: controls.target.toArray(), quaternion: camera.quaternion.toArray(),
    near: camera.near, far: camera.far, fov: camera.fov, zoom: camera.zoom,
    enabled: controls.enabled, minDistance: controls.minDistance, maxDistance: controls.maxDistance,
    enableDamping: controls.enableDamping, dampingFactor: controls.dampingFactor };
}
function sameObserver(actual, expected) {
  for (const key of ["position", "target", "quaternion"]) actual[key].forEach((value, index) =>
    assert.ok(Math.abs(value - expected[key][index]) < 1e-9, key + " changed after return"));
  for (const key of Object.keys(actual).filter(key => !["position", "target", "quaternion"].includes(key))) assert.equal(actual[key], expected[key], key);
}
function fixture(t, frameMs) {
  const world = createLivingRealityProjection().world;
  // The exact authored block selected by the failing phone browser journey.
  const record = world.entities.find(item => item.kind === "semantic-block" && item.x === 8 && item.y === 1 && item.z === 0);
  const scene = new THREE.Scene(), position = new THREE.Vector3(0.2, 0.07, -7.2);
  const object = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  object.position.copy(position); scene.add(object);
  const camera = new THREE.PerspectiveCamera(52, 390 / 844, 0.1, 220);
  camera.position.set(0, 10, 30);
  const controls = new OrbitControls(camera, null);
  controls.target.set(0, 1, 0); controls.minDistance = 7; controls.maxDistance = 65;
  controls.enableDamping = true; controls.dampingFactor = 0.055; controls.update();
  let now = 0, geometry;
  const events = [], eventTimes = new Map();
  const movement = createWorldMovement({ THREE, camera, controls, worldVersion: "real-controls-test", now: () => now,
    documentRoot: { addEventListener() {}, removeEventListener() {} },
    getObjectIndex: () => ({ worldVersion: "real-controls-test", objectIds: new Set(world.entities.map(item => item.id)) }) });
  movement.subscribe("*", event => { events.push(event.type); eventTimes.set(event.type, now); });
  const mount = runInNewContext("({" + mountSource + "})", { THREE, scene, protectedInspectionHost: null,
    canonicalObjectIdOf: value => value.id, canonicalObjectRecords: world.entities, raycastTargets: [object],
    resolveMovementObjectPosition: () => position.clone(), resolveCanonicalSceneObject: () => object,
    objectSpaceWorldVersion: "real-controls-test", worldMovement: movement, createObjectInteriorScene });
  const runtime = createObjectSpaceRuntime({ movement, worldVersion: "real-controls-test", reducedMotion: true,
    resolveRecord: id => id === record.id ? record : null, getSessionContext: () => movement.getSessionContext(),
    mountInterior(...args) { return geometry = mount.mountInterior(...args); } });
  const host = createContext({ renderer: { xr: { isPresenting: false } }, worldMovement: movement, controls });
  function frame() {
    now += frameMs; movement.update(0.035 * 0.22);
    // Use the actual host's trailing OrbitControls update, not a simplified fake.
    runInContext(trailingControlsUpdate, host);
  }
  async function settle(promise) {
    let done = false, result, error;
    promise.then(value => { result = value; done = true; }, value => { error = value; done = true; });
    for (let index = 0; index < 80 && !done; index++) { await new Promise(resolve => setImmediate(resolve)); frame(); }
    assert.equal(done, true, "movement did not settle on its existing frame clock");
    if (error) throw error;
    return result;
  }
  t.after(() => { runtime.destroy(); movement.destroy(); object.geometry.dispose(); object.material.dispose(); });
  return { record, camera, controls, movement, runtime, events, eventTimes, frame, settle,
    otherObjectId: world.entities.find(item => item.kind === "semantic-block" && item.id !== record.id).id,
    get geometry() { return geometry; } };
}

for (const frameMs of [16, 50, 160]) {
  test("real OrbitControls permits immediate Enter/Back at " + frameMs + " ms frames", async t => {
    const f = fixture(t, frameMs), outside = observer(f.camera, f.controls);
    const source = JSON.stringify(f.record);
    await f.settle(f.runtime.enterInside(f.record.id));
    const entered = f.camera.position.clone();
    assert.notEqual(await f.settle(f.runtime.exitInside()), false, "a validated doorway entry must have a collision-clear return");
    assert.equal(f.runtime.depth, 0);
    assert.ok(entered.distanceTo(new THREE.Vector3(f.geometry.inside.x, f.geometry.inside.y, f.geometry.inside.z)) < 1e-9,
      "exterior OrbitControls constraints changed the canonical flight endpoint");
    assert.ok(!f.events.includes("interior-collision"), "an authoritative flight cannot collide with its own controls callback");
    for (const [start, end] of [["interior-enter-start", "interior-entered"], ["interior-exit-start", "interior-exited"]]) {
      assert.ok(f.eventTimes.get(end) - f.eventTimes.get(start) <= 160 + frameMs, "waypoints must share one bounded reduced-motion duration");
    }
    sameObserver(observer(f.camera, f.controls), outside);
    assert.equal(JSON.stringify(f.record), source);
  });
}

test("return reverses the validated doorway and retains free orbit, wall checks and cancellation", async t => {
  const f = fixture(t, 16), outside = observer(f.camera, f.controls);
  await f.settle(f.runtime.enterInside(f.record.id));
  assert.equal(f.movement.isInteriorTransitioning, false);
  assert.equal(f.controls.enabled, true);
  const inside = observer(f.camera, f.controls);
  // The direct chord hits the cylinder. The already accepted doorway route is clear.
  const from = f.camera.position, to = { x: outside.position[0], y: outside.position[1], z: outside.position[2] };
  assert.equal(isInteriorPathClear(from, to, f.geometry.solids, f.geometry.clearanceRadius), false);
  assert.equal(isInteriorPathClear(from, f.geometry.entry, f.geometry.solids, f.geometry.clearanceRadius), true);
  assert.equal(isInteriorPathClear(f.geometry.entry, to, f.geometry.solids, f.geometry.clearanceRadius), true);
  f.camera.position.x += 0.01; f.controls.update();
  assert.notEqual(f.camera.position.x, inside.position[0], "free interior orbit must remain active after arrival");
  const beforeBlockedOrbit = f.camera.position.clone();
  const solid = f.geometry.solids[0]; f.camera.position.set(solid.x, solid.y, solid.z); f.controls.update();
  assert.ok(f.camera.position.distanceTo(beforeBlockedOrbit) < 1e-9, "free orbit still rejects solid geometry");
  const beforeExit = observer(f.camera, f.controls);
  assert.equal(f.movement.exitInterior({ solids: f.geometry.solids, clearanceRadius: f.geometry.clearanceRadius, reducedMotion: true }), true);
  f.frame(); assert.equal(f.movement.isInteriorTransitioning, true);
  assert.equal(f.movement.cancelInteriorTransition(), true);
  assert.equal(f.movement.isInteriorTransitioning, false);
  sameObserver(observer(f.camera, f.controls), beforeExit);
  assert.notEqual(await f.settle(f.runtime.exitInside()), false);
  sameObserver(observer(f.camera, f.controls), outside);
});

test("real nested entry cancellation and return preserve parent and exterior observer routes", async t => {
  const f = fixture(t, 16), outside = observer(f.camera, f.controls);
  await f.settle(f.runtime.enterInside(f.record.id));
  const parent = observer(f.camera, f.controls), p = f.geometry.inside;
  const enterChild = () => f.movement.enterNestedInterior({ objectId: f.otherObjectId,
    entry: { x: p.x + 0.4, y: p.y, z: p.z + 0.6 },
    inside: { x: p.x + 0.6, y: p.y + 0.3, z: p.z + 0.4 },
    target: { x: p.x + 0.6, y: p.y + 0.3, z: p.z }, solids: [], durationMs: 900, reducedMotion: true });
  assert.equal(enterChild(), true); f.frame();
  assert.equal(f.controls.enabled, false, "pointer handlers cannot become a second camera writer during nested flight");
  assert.equal(f.movement.cancelInteriorTransition(), true);
  sameObserver(observer(f.camera, f.controls), parent);
  assert.equal(f.movement.interiorDepth, 1);
  assert.equal(enterChild(), true);
  for (let index = 0; index < 11 && f.movement.isInteriorTransitioning; index++) f.frame();
  assert.equal(f.movement.interiorDepth, 2);
  assert.equal(f.movement.exitNestedInterior({ reducedMotion: true }), true);
  for (let index = 0; index < 11 && f.movement.isInteriorTransitioning; index++) f.frame();
  assert.equal(f.movement.interiorDepth, 1);
  sameObserver(observer(f.camera, f.controls), parent);
  assert.notEqual(await f.settle(f.runtime.exitInside()), false);
  sameObserver(observer(f.camera, f.controls), outside);
});

test("pending real orbit and pan damping cannot change the restored exterior observer", async t => {
  const f = fixture(t, 16), outside = observer(f.camera, f.controls);
  await f.settle(f.runtime.enterInside(f.record.id));
  // Seed the exact vendor accumulators written by its pointer handlers. Keep
  // the real update/damping implementation throughout entry, return and host frames.
  f.controls._rotateLeft(0.01);
  f.controls._panOffset.set(0.01, 0.02, 0);
  f.controls.update();
  assert.notEqual(await f.settle(f.runtime.exitInside()), false);
  f.frame();
  sameObserver(observer(f.camera, f.controls), outside);
});

test("pending exterior pan cannot change the canonical interior target on arrival", async t => {
  const f = fixture(t, 16);
  f.controls._rotateLeft(0.01); f.controls._panOffset.set(0.01, 0.02, 0); f.controls.update();
  const enabledBeforeFlight = f.controls.enabled;
  let exteriorAtFlightStart;
  f.movement.subscribe("interior-enter-start", () => { exteriorAtFlightStart = { ...observer(f.camera, f.controls), enabled: enabledBeforeFlight }; });
  await f.settle(f.runtime.enterInside(f.record.id));
  assert.ok(f.controls.target.distanceTo(f.geometry.target) < 1e-9, "flushing old pan cannot move the selected interior's target");
  assert.notEqual(await f.settle(f.runtime.exitInside()), false);
  sameObserver(observer(f.camera, f.controls), exteriorAtFlightStart);
});
