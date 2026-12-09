import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createWorldMovement } from '../src/render/world-movement.js';

function fixture(t, solids = []) {
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 0, 6);
  const controls = { target: new THREE.Vector3(), minDistance: .1, maxDistance: 20, enabled: true,
    update() { camera.lookAt(this.target); }, addEventListener() {}, removeEventListener() {} };
  let now = 0;
  const movement = createWorldMovement({ THREE, camera, controls, worldId: 'world', worldVersion: 'v1',
    sessionId: 'session', presenterId: 'phone', now: () => (now += 100), documentRoot: { addEventListener() {}, removeEventListener() {} },
    getObjectIndex: () => ({ worldVersion: 'v1', objectIds: new Set(['parent']) }) });
  movement.enterInterior({ objectId: 'parent', entry: { x: 0, y: 0, z: 4 }, inside: { x: 0, y: 0, z: 2 },
    target: { x: 0, y: 0, z: 0 }, solids, clearanceRadius: .1, reducedMotion: true });
  for (let frame = 0; frame < 10; frame++) movement.update(.05);
  t.after(() => movement.destroy());
  return { camera, controls, movement };
}

test('interior programmatic orbit uses the existing camera and publishes bounded view state', t => {
  const { camera, controls, movement } = fixture(t);
  const identity = camera, target = controls.target.toArray();
  assert.equal(movement.orbit({ azimuth: .1, zoom: -.1 }), true);
  assert.equal(camera, identity);
  assert.deepEqual(controls.target.toArray(), target);
  assert.equal(movement.getSnapshot().reason, 'interior-orbit');
  assert.equal(movement.getSnapshot().view.worldMutation, false);
  assert.equal(movement.orbit({ zoom: -1000 }), true);
  assert.ok(camera.position.distanceTo(controls.target) >= controls.minDistance - 1e-9);
  assert.equal(movement.orbit({ zoom: 1000 }), true);
  assert.ok(camera.position.distanceTo(controls.target) <= controls.maxDistance + 1e-9);
});

test('interior orbit collision rejects camera and target atomically', t => {
  const { camera, controls, movement } = fixture(t, [{ x: 1, y: 0, z: 1, radius: .3 }]);
  const before = camera.position.toArray(), target = controls.target.toArray();
  assert.equal(movement.orbit({ azimuth: Math.PI / 2 }), false);
  assert.deepEqual(camera.position.toArray(), before);
  assert.deepEqual(controls.target.toArray(), target);
});

test('invalid and destroyed view input cannot change camera state', t => {
  const { camera, controls, movement } = fixture(t);
  const before = camera.position.toArray(), target = controls.target.toArray();
  assert.equal(movement.orbit({ azimuth: NaN }), false);
  assert.equal(movement.orbit({ zoom: Infinity }), false);
  assert.deepEqual(camera.position.toArray(), before);
  assert.deepEqual(controls.target.toArray(), target);
  movement.destroy();
  const destroyedPosition = camera.position.toArray(), destroyedTarget = controls.target.toArray();
  assert.equal(movement.orbit({ azimuth: .1 }), false);
  assert.deepEqual(camera.position.toArray(), destroyedPosition);
  assert.deepEqual(controls.target.toArray(), destroyedTarget);
});
