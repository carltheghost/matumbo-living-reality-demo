import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createObjectSpaceHandController } from '../src/presentation/object-space-hand-controller.js';

function fixture(t) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .01, 100);
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(.8, .8, .8), new THREE.MeshBasicMaterial());
  mesh.userData = { canonicalObjectId: 'object' }; scene.add(mesh);
  const nativeControl = { closest: () => nativeControl };
  let blocked = true, opens = 0, orbits = 0;
  const documentRoot = { defaultView: { innerWidth: 500, innerHeight: 500 },
    elementFromPoint: () => blocked ? nativeControl : canvas };
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }), ownerDocument: documentRoot };
  const movement = { setSelectedObjectId() {}, orbit() { orbits++; return true; },
    getSnapshot: () => ({ worldId: 'w', worldVersion: 'v' }) };
  const host = { snapshot: () => ({ runtime: { objectPath: [] } }),
    enterSelected() { opens++; return true; }, enterNested() {}, exit() {} };
  const controller = createObjectSpaceHandController({ THREE, scene, camera, canvas, movement, host,
    getRecords: () => [{ id: 'object', worldId: 'w', worldVersion: 'v' }] });
  controller.setActive(true);
  t.after(() => { controller.destroy(); mesh.geometry.dispose(); mesh.material.dispose(); });
  return { controller, get opens() { return opens; }, get orbits() { return orbits; },
    setBlocked: value => { blocked = value; } };
}

test('native controls in front of the canvas block object opening and camera movement', async t => {
  const f = fixture(t);
  f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
  await f.controller.whenIdle();
  assert.equal(f.opens, 0, 'pinch must not click through a visible native control');
  f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  f.controller.handleTrackingInput({ type: 'move', x: .55, y: .5 });
  f.controller.handleTrackingInput({ type: 'scale', x: .55, y: .5, factor: 1.1 });
  f.controller.handleTrackingInput({ type: 'rotate', x: .55, y: .5, radians: .1 });
  assert.equal(f.orbits, 0, 'blocked coordinates must not start the empty-canvas orbit path');
  assert.equal(f.controller.getTrackingSnapshot().held, false);
});

test('a newly covering native control cancels an old contact, then a new clear-canvas pinch works', async t => {
  const f = fixture(t);
  f.setBlocked(false);
  f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  f.setBlocked(true);
  f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
  await f.controller.whenIdle();
  assert.equal(f.opens, 0);
  f.setBlocked(false);
  f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
  await f.controller.whenIdle();
  assert.equal(f.opens, 1);
});
