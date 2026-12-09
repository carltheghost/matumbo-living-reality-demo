import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';

import { createObjectSpaceHandController } from '../src/presentation/object-space-hand-controller.js';

// Exact production controller + real Three.js hit test. Host operations and
// local hand samples are deterministic fixtures, not camera/display proof.
function fixture(t, { interior = true, deferContent = true, onInspect, onNavigate } = {}) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .01, 100);
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0);
  const geometry = new THREE.PlaneGeometry(20, 20), material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData = interior
    ? { canonicalObjectId: 'parent', objectSpaceArtifact: true, contentId: 'child-link', objectRef: 'child' }
    : { canonicalObjectId: 'parent' };
  scene.add(mesh);
  let path = interior ? ['parent'] : [], available = true, now = 0, resolveInspection;
  const inspection = new Promise(resolve => { resolveInspection = resolve; });
  const calls = [], status = [], records = ['parent', 'child', 'other'].map(id => ({ id, worldId: 'w', worldVersion: 'v' }));
  const canonicalBefore = JSON.stringify(records);
  const host = {
    snapshot: () => ({ runtime: { objectPath: path.map(objectId => ({ objectId })) } }),
    openContent(id) { calls.push(['inspect', id]); onInspect?.(controller); return deferContent ? inspection : { content: { objectRef: 'child' } }; },
    enterNested(id) { calls.push(['nested', id]); path.push(id); return true; },
    enterSelected(id) { calls.push(['selected', id]); path = [id]; return true; },
    exit() { calls.push(['back']); path.pop(); return true; },
    selectRegion(id) { calls.push(['region', id]); return true; },
  };
  const movement = {
    setSelectedObjectId() {}, orbit() { calls.push(['orbit']); return true; },
    getSnapshot: () => ({ worldId: 'w', worldVersion: 'v', viewContext: { selectedObjectId: 'parent' } }),
  };
  const controller = createObjectSpaceHandController({ THREE, scene, camera,
    canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }), ownerDocument: {} },
    movement, host, getRecords: () => records, clock: () => now,
    isAvailable: () => available, onStatus: event => { status.push(event); if (event.state === 'navigating') onNavigate?.(controller); },
  });
  controller.setActive(true);
  t.after(() => { controller.destroy(); geometry.dispose(); material.dispose(); assert.equal(JSON.stringify(records), canonicalBefore); });
  const send = (type, x = .5, y = .5) => controller.handleTrackingInput({ type, x, y });
  return { controller, calls, status, send, resolve: () => resolveInspection({ content: { objectRef: 'child' } }),
    setAvailable: value => { available = value; }, setPath: value => { path = value; }, path: () => [...path], setClock: value => { now = value; } };
}

async function startInspection(f) {
  f.send('down'); f.send('up');
  await Promise.resolve();
  assert.deepEqual(f.calls, [['inspect', 'child-link']]);
  assert.equal(f.controller.getTrackingSnapshot().pending, true);
}

for (const [name, invalidate] of [
  ['Stop', f => f.controller.setActive(false)],
  ['cancel', f => f.controller.handleTrackingInput({ type: 'cancel', reason: 'hand-lost' })],
  ['destroy', f => f.controller.destroy()],
  ['surface unavailable', f => f.setAvailable(false)],
  ['parent path changed', f => f.setPath(['other'])],
  ['cancel and reactivate', f => { f.controller.setActive(false); f.controller.setActive(true); }],
]) {
  test(`no nested entry after ${name} during content inspection`, async t => {
    const f = fixture(t); await startInspection(f); invalidate(f); f.resolve();
    assert.equal(await f.controller.whenIdle(), false);
    assert.deepEqual(f.calls, [['inspect', 'child-link']]);
    assert.equal(f.controller.getTrackingSnapshot().pending, false);
    assert.equal(f.status.some(event => event.state === 'navigation-complete'), false,
      'invalidated navigation must not report completion');
  });
}

test('synchronous inspection callback cancellation fences the next host action', async t => {
  const f = fixture(t, { deferContent: false, onInspect: controller => controller.setActive(false) });
  f.send('down'); f.send('up');
  assert.equal(await f.controller.whenIdle(), false);
  assert.deepEqual(f.calls, [['inspect', 'child-link']]);
});

test('valid inspection still enters exactly once and accepted entry is not rolled back', async t => {
  const f = fixture(t); await startInspection(f); f.resolve();
  assert.equal(await f.controller.whenIdle(), true);
  assert.deepEqual(f.calls, [['inspect', 'child-link'], ['nested', 'child']]);
  f.controller.setActive(false);
  assert.deepEqual(f.path(), ['parent', 'child']);
});

test('fresh pinch after canceled inspection settles can enter successfully', async t => {
  const f = fixture(t); await startInspection(f);
  f.controller.handleTrackingInput({ type: 'cancel', reason: 'hand-lost' }); f.resolve();
  await f.controller.whenIdle();
  assert.deepEqual(f.calls, [['inspect', 'child-link']]);
  f.send('down'); f.send('up'); await f.controller.whenIdle();
  assert.deepEqual(f.calls, [['inspect', 'child-link'], ['inspect', 'child-link'], ['nested', 'child']]);
});

test('start-to-release slop rejects missed move frames in every direction', async t => {
  for (const [dx, dy] of [[.026,0],[-.026,0],[0,.026],[0,-.026],[.02,.02],[-.02,-.02],[.3,.3]]) {
    const f = fixture(t, { interior: false });
    f.send('down'); f.send('up', .5 + dx, .5 + dy); await f.controller.whenIdle();
    assert.deepEqual(f.calls, [], `release offset (${dx}, ${dy}) must not open`);
  }
});

test('within-slop release remains a deliberate pinch without intermediate frames', async t => {
  for (const [dx, dy] of [[0,0],[.024,0],[-.024,0],[0,.024],[.017,.017]]) {
    const f = fixture(t, { interior: false });
    f.send('down'); f.send('up', .5 + dx, .5 + dy); await f.controller.whenIdle();
    assert.deepEqual(f.calls, [['selected', 'parent']], `release offset (${dx}, ${dy}) must still open`);
  }
});

test('a sampled drag that returns to its start remains a drag', async t => {
  const f = fixture(t, { interior: false });
  f.send('down'); f.send('move', .6, .5); f.send('up'); await f.controller.whenIdle();
  assert.deepEqual(f.calls, [['orbit']]);
});

test('invalid or stale releases cancel instead of opening', async t => {
  for (const [x,y] of [[NaN,.5],[Infinity,.5],[-Infinity,.5],[-.01,.5],[1.01,.5],[.5,undefined]]) {
    const f = fixture(t, { interior: false }); f.send('down');
    f.controller.handleTrackingInput({ type: 'up', x, y }); await f.controller.whenIdle();
    assert.deepEqual(f.calls, []); assert.equal(f.controller.getTrackingSnapshot().held, false);
  }
  const f = fixture(t, { interior: false }); f.send('down'); f.setClock(751); f.send('up');
  await f.controller.whenIdle(); assert.deepEqual(f.calls, []);
});

for (const [name, action] of [
  ['Stop', controller => controller.setActive(false)],
  ['cancel', controller => controller.handleTrackingInput({ type: 'cancel', reason: 'hand-lost' })],
  ['destroy', controller => controller.destroy()],
]) {
  test(`navigating callback ${name} cannot initiate a host action`, async t => {
    const f = fixture(t, { interior: false, onNavigate: action });
    f.send('down'); f.send('up');
    assert.equal(await f.controller.whenIdle(), false);
    assert.deepEqual(f.calls, []);
  });
}
