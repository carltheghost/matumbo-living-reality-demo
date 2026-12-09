import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { trackingCanvasPoint } from '../src/render/reality-tracking-input.js';
import { createObjectSpaceHandController } from '../src/presentation/object-space-hand-controller.js';

// The shared camera/Assembly contract supplies canvas-normalized input. Use
// real ray intersections so a viewport/canvas mismatch cannot pass unnoticed.
function fixture(t) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 2, .01, 100);
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(.8, .8, .8), new THREE.MeshBasicMaterial());
  mesh.userData = { canonicalObjectId: 'object' }; scene.add(mesh);
  let rect = { left: 120, top: 40, width: 600, height: 300 }, blocked = false, opens = 0, orbits = 0;
  const samples = [], nativeControl = { closest: () => nativeControl };
  const documentRoot = { defaultView: { innerWidth: 1200, innerHeight: 800 },
    elementFromPoint(x, y) {
      samples.push([x, y]);
      return blocked && x === 420 && y === 190 ? nativeControl : canvas;
    } };
  const canvas = { getBoundingClientRect: () => rect, ownerDocument: documentRoot };
  const movement = { setSelectedObjectId() {}, orbit() { orbits++; return true; },
    getSnapshot: () => ({ worldId: 'w', worldVersion: 'v' }) };
  const host = { snapshot: () => ({ runtime: { objectPath: [] } }),
    enterSelected() { opens++; return true; }, enterNested() {}, exit() {} };
  const controller = createObjectSpaceHandController({ THREE, scene, camera, canvas, movement, host,
    getRecords: () => [{ id: 'object', worldId: 'w', worldVersion: 'v' }] });
  controller.setActive(true);
  t.after(() => { controller.destroy(); mesh.geometry.dispose(); mesh.material.dispose(); });
  return { controller, canvas, samples, get opens() { return opens; }, get orbits() { return orbits; },
    setBlocked(value) { blocked = value; }, setRect(value) { rect = value; } };
}

test('canonical hand rays retain the existing normalized-canvas contract after canvas offset and resize', async t => {
  const f = fixture(t);
  assert.deepEqual(trackingCanvasPoint({ x: .5, y: .5 }, f.canvas), { clientX: 420, clientY: 190, x: .5, y: .5 });
  for (const rect of [{ left: 120, top: 40, width: 600, height: 300 }, { left: 40, top: 210, width: 800, height: 400 }]) {
    f.setRect(rect);
    const hover = f.controller.handleTrackingInput({ type: 'hover', x: .5, y: .5 });
    assert.equal(hover.target?.objectId, 'object', 'canvas center must still hit the canonical center mesh');
    f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
    f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
    await f.controller.whenIdle();
  }
  assert.equal(f.opens, 2);
});

test('canonical obstruction checks use the same inset-canvas client point as the ray', async t => {
  const f = fixture(t); f.setBlocked(true);
  const down = f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  f.controller.handleTrackingInput({ type: 'scale', x: .5, y: .5, factor: 1.1 });
  f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
  await f.controller.whenIdle();
  assert.deepEqual(f.samples, [[420, 190], [420, 190], [420, 190]], 'DOM hit tests must use the normalized canvas point');
  assert.equal(down.reason, 'native-control-obstructed');
  assert.equal(f.controller.getTrackingSnapshot().held, false);
  assert.equal(f.opens, 0); assert.equal(f.orbits, 0);
});

test('an unmeasurable canvas cancels contact and cannot turn an empty hit into camera motion', t => {
  const f = fixture(t);
  for (const rect of [{ left: 120, top: 40, width: 0, height: 300 }, { left: NaN, top: 40, width: 600, height: 300 }]) {
    f.controller.handleTrackingInput({ type: 'cancel' }); f.setRect(rect);
    assert.equal(trackingCanvasPoint({ x: .5, y: .5 }, f.canvas), null);
    f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
    f.controller.handleTrackingInput({ type: 'move', x: .6, y: .5 });
    assert.equal(f.controller.getTrackingSnapshot().held, false, 'invalid canvas geometry cannot retain a contact');
    assert.equal(f.orbits, 0, 'camera motion requires valid canvas coordinates');
  }
});
