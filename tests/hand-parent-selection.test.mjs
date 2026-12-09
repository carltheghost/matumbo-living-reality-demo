import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createObjectSpaceHandController } from '../src/presentation/object-space-hand-controller.js';

// Real Three.js picking and production hand controller; the rejection is the
// same canonical-parent gate returned by the existing host for a non-child.
function fixture(t) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .01, 100);
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0);
  const target = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .5), new THREE.MeshBasicMaterial());
  target.userData = { canonicalObjectId: 'neighbor', pinned: true };
  scene.add(target);
  let selected = 'parent', nestedCalls = 0, path = ['parent'];
  const selections = [];
  const movement = {
    setSelectedObjectId(id) { selected = id; selections.push(id); }, orbit() { return true; },
    getSnapshot() { return { worldId: 'w', worldVersion: 'v', viewContext: { selectedObjectId: selected } }; },
  };
  const host = {
    snapshot() { return { runtime: { inside: true, objectPath: path.map(objectId => ({ objectId })) } }; },
    enterSelected() { throw new Error('unexpected exterior entry'); },
    enterNested() { nestedCalls++; throw new Error('NESTED_OBJECT_NOT_REFERENCED_BY_CANONICAL_PARENT'); },
    exit() {},
  };
  const controller = createObjectSpaceHandController({
    THREE, scene, camera, canvas: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
      ownerDocument: { defaultView: { innerWidth: 500, innerHeight: 500 } },
    }, movement, host,
    getRecords: () => ['parent', 'neighbor', 'child'].map(id => ({ id, worldId: 'w', worldVersion: 'v' })),
  });
  controller.setActive(true);
  t.after(() => { controller.destroy(); target.geometry.dispose(); target.material.dispose(); });
  return {
    controller, scene, target, selections,
    get selected() { return selected; }, get nestedCalls() { return nestedCalls; },
    get path() { return path; }, changePath: value => { path = value; selected = value.at(-1); },
  };
}
test('pinching a pinned non-child does not replace accepted parent selection before or after rejection', async t => {
  const f = fixture(t);
  f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  assert.equal(f.selected, 'parent', 'pending nested candidate must not publish child ID with parent interior');
  f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
  await f.controller.whenIdle();
  assert.equal(f.nestedCalls, 1);
  assert.equal(f.controller.getTrackingSnapshot().state, 'navigation-rejected');
  assert.equal(f.selected, 'parent');
  assert.deepEqual(f.path, ['parent']);
  assert.equal(f.selections.includes('neighbor'), false);
  assert.equal(f.target.parent, f.scene);
  assert.equal(f.target.userData.pinned, true);
});
test('canceled neighbor pinch preserves current parent selection and never requests entry', async t => {
  const f = fixture(t);
  f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  f.controller.handleTrackingInput({ type: 'cancel', reason: 'hand-lost' });
  f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
  await f.controller.whenIdle();
  assert.equal(f.selected, 'parent');
  assert.equal(f.nestedCalls, 0);
  assert.equal(f.target.parent, f.scene);
});
test('a held contact is canceled if another native path changes the current interior', async t => {
  const f = fixture(t);
  f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 });
  f.changePath(['parent', 'child']);
  f.controller.handleTrackingInput({ type: 'up', x: .5, y: .5 });
  await f.controller.whenIdle();
  assert.equal(f.selected, 'child');
  assert.equal(f.nestedCalls, 0);
  assert.deepEqual(f.path, ['parent', 'child']);
});
