import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createLivingRealityProjection } from '../src/core/demo-projection.js';
import { createWorldMovement } from '../src/render/world-movement.js';
import { createObjectSpaceRuntime } from '../src/render/object-space-runtime.js';
import { createObjectInteriorScene } from '../src/render/object-interior.js';

function fixture(t, { reducedMotion = false, transitionTimeoutMs = 5000 } = {}) {
  const block = createLivingRealityProjection().world.entities.find(record =>
    record.kind === 'semantic-block' && record.contents.length);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 8);
  const controls = { target: new THREE.Vector3(), enabled: true, minDistance: 1, maxDistance: 100,
    update() {}, addEventListener() {}, removeEventListener() {} };
  let time = 0, commits = 0, disposals = 0;
  const shell = { visible: true };
  const movement = createWorldMovement({ THREE, camera, controls, worldVersion: 'clock-test-world',
    now: () => time, documentRoot: { addEventListener() {}, removeEventListener() {} },
    getObjectIndex: () => ({ worldVersion: 'clock-test-world', objectIds: new Set([block.id]) }),
  });
  const runtime = createObjectSpaceRuntime({ movement, worldVersion: 'clock-test-world', reducedMotion,
    transitionTimeoutMs, resolveRecord: id => id === block.id ? block : null,
    getSessionContext: () => movement.getSessionContext(),
    mountInterior(record, manifest, context) {
      const regions = manifest.nodes.filter(node => node.parentId === 'information' && node.navigationOnly !== true).map(node => ({
        id: node.id, label: node.label, kind: node.content[0].kind, entries: node.content, count: node.content.length,
      }));
      const interior = createObjectInteriorScene({ THREE, scene, record,
        position: new THREE.Vector3(0, 2, 0), autoMount: false,
        contentIndex: { objectId: record.id, objectRevision: context.objectRevision,
          worldVersion: 'clock-test-world', sessionId: context.sessionId, regions },
      });
      return { ...interior, entry: { x: 3, y: 2, z: 0 }, inside: { x: 0, y: 2, z: 0.4 },
        target: { x: 0, y: 2, z: 0 }, solids: [], occluders: [shell], scale: 1, durationMs: 900,
        commit() { commits++; interior.commit(); },
        dispose() { disposals++; interior.dispose(); },
      };
    },
  });
  t.after(async () => { await runtime.destroy(); movement.destroy(); });
  return { block, scene, camera, controls, shell, movement, runtime,
    step(ms, dt = .035) { time += ms; movement.update(dt); },
    get commits() { return commits; }, get disposals() { return disposals; },
  };
}

function once(movement, type) {
  return new Promise(resolve => {
    const stop = movement.subscribe(type, event => { stop(); resolve(event); });
  });
}

for (const reducedMotion of [false, true]) {
  test(`canonical ObjectSpace entry reads real content and restores the world across sparse frames (reduced motion: ${reducedMotion})`, async t => {
    const f = fixture(t, { reducedMotion });
    const exterior = f.camera.position.toArray(), target = f.controls.target.toArray();
    const started = once(f.movement, 'interior-enter-start');
    const entering = f.runtime.enterInside(f.block.id);
    await started;
    assert.equal(f.commits, 0);
    assert.equal(f.scene.children.length, 0, 'geometry stays staged until camera entry completes');
    f.step(reducedMotion ? 80 : 450, .035 * (reducedMotion ? .22 : 1));
    assert.equal(f.commits, 0);
    f.step(reducedMotion ? 80 : 450, .035 * (reducedMotion ? .22 : 1));
    await entering;
    assert.equal(f.commits, 1);
    assert.equal(f.scene.children.length, 1);
    assert.equal(f.shell.visible, false);
    const state = f.runtime.getInsideSnapshot();
    const content = state.current.region.content.find(item => item.present === true && /^contents\[\d+\]$/.test(item.sourcePath));
    assert.ok(content);
    assert.deepEqual(f.runtime.openContent(content.id).content.value, f.block.contents[0]);
    const exiting = f.runtime.exitInside();
    f.step(reducedMotion ? 160 : 900, .035 * (reducedMotion ? .22 : 1));
    await exiting;
    assert.equal(f.runtime.getInsideSnapshot().inside, false);
    assert.equal(f.scene.children.length, 0);
    assert.equal(f.shell.visible, true);
    assert.deepEqual(f.camera.position.toArray(), exterior);
    assert.deepEqual(f.controls.target.toArray(), target);
  });
}

test('a paused entry still times out, disposes staging and cannot commit when rendering resumes', async t => {
  const f = fixture(t, { transitionTimeoutMs: 30 });
  const exterior = f.camera.position.toArray(), target = f.controls.target.toArray();
  const started = once(f.movement, 'interior-enter-start');
  const entering = f.runtime.enterInside(f.block.id);
  const rejected = assert.rejects(entering, /OBJECT_SPACE_TRANSITION_TIMEOUT:interior-entered/);
  await started;
  assert.equal(f.shell.visible, false);
  await rejected;
  f.step(10000);
  assert.equal(f.commits, 0);
  assert.equal(f.disposals, 1);
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
  assert.equal(f.movement.isInsideObject, false);
  assert.equal(f.scene.children.length, 0);
  assert.equal(f.shell.visible, true);
  assert.deepEqual(f.camera.position.toArray(), exterior);
  assert.deepEqual(f.controls.target.toArray(), target);
});
