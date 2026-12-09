import test from 'node:test';
import assert from 'node:assert/strict';
import { createLivingRealityProjection } from '../src/core/demo-projection.js';
import { projectObjectInformation } from '../src/render/object-space-information.js';
import { classifyInteriorContent } from '../src/domains/interior-content-status.js';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createWorldMovement } from '../src/render/world-movement.js';
import { createObjectSpaceRuntime } from '../src/render/object-space-runtime.js';
import { createObjectInteriorScene } from '../src/render/object-interior.js';

test('the actual world projection exposes its existing block contents without manufacturing evidence', () => {
  const world = createLivingRealityProjection().world;
  const blocks = world.entities.filter(record => record.kind === 'semantic-block' && record.contents.length);
  assert.ok(blocks.length > 0);
  for (const block of blocks) {
    const projection = projectObjectInformation(block);
    const resources = projection.resources.filter(resource => resource.sourcePath.startsWith('contents['));
    assert.equal(resources.length, block.contents.length);
    resources.forEach((resource, index) => {
      assert.equal(resource.ownerObjectId, block.id);
      assert.equal(resource.sourceId, block.contents[index].id);
      assert.deepEqual(resource.value, block.contents[index]);
      assert.equal(resource.value.simulation, true);
      assert.equal(resource.value.executable, false);
      assert.equal(classifyInteriorContent(resource).acceptanceEligible, false);
      const item = projection.objectSpace.items.find(entry => entry.id === resource.resourceId);
      assert.deepEqual(JSON.parse(item.summary), block.contents[index]);
    });
    assert.ok(projection.evidenceStates.every(lens => lens.present === false), 'Absent six-lens evidence remains explicitly missing');
  }
});

test('blank blocks stay blank and another block cannot supply their contents', () => {
  const block = createLivingRealityProjection().world.entities.find(record => record.kind === 'semantic-block' && record.contents.length);
  const blank = projectObjectInformation({ ...block, contents: [] });
  assert.equal(blank.resources.filter(item => item.sourcePath.startsWith('contents[')).length, 0);
  assert.throws(() => projectObjectInformation({ ...block, contents: [{ ...block.contents[0], ownerBlockId: 'another-object' }] }), /SEMANTIC_BLOCK_CONTENT_OWNER_MISMATCH/);
  assert.throws(() => projectObjectInformation({ ...block, contents: [{ ...block.contents[0], kind: 'remote-authority' }] }), /SEMANTIC_BLOCK_CONTENT_OWNER_MISMATCH/);
});

test('real canonical block content enters and exits using the existing movement runtime and Three geometry', async t => {
  const world = createLivingRealityProjection().world;
  const block = world.entities.find(record => record.kind === 'semantic-block' && record.contents.length);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(); camera.position.set(0, 2, 8);
  const controls = { target: new THREE.Vector3(), enabled: true, minDistance: 1, maxDistance: 100,
    update() {}, addEventListener() {}, removeEventListener() {} };
  const movement = createWorldMovement({ THREE, camera, controls, worldVersion: 'test-current-world',
    documentRoot: { addEventListener() {}, removeEventListener() {} },
    getObjectIndex: () => ({ worldVersion: 'test-current-world', objectIds: new Set([block.id]) }),
    resolveObjectPosition: () => new THREE.Vector3(0, 2, 0),
  });
  const runtime = createObjectSpaceRuntime({ movement, worldVersion: 'test-current-world',
    resolveRecord: id => id === block.id ? block : null,
    getSessionContext: () => movement.getSessionContext(), reducedMotion: true,
    mountInterior(record, manifest, context) {
      const regions = manifest.nodes.filter(node => node.parentId === 'information' && node.navigationOnly !== true).map(node => ({
        id: node.id, label: node.label, kind: node.content[0].kind, entries: node.content, count: node.content.length,
      }));
      const interior = createObjectInteriorScene({ THREE, scene, record,
        position: new THREE.Vector3(0, 2, 0), autoMount: false,
        contentIndex: { objectId: record.id, objectRevision: context.objectRevision,
          worldVersion: 'test-current-world', sessionId: context.sessionId, regions },
      });
      return { ...interior, entry: { x: 3, y: 2, z: 0 }, inside: { x: 0, y: 2, z: 0.4 },
        target: { x: 0, y: 2, z: 0 }, solids: [], scale: 1 };
    },
  });
  const timer = setInterval(() => movement.update(0.05), 2);
  t.after(() => { clearInterval(timer); runtime.destroy(); movement.destroy(); });
  await runtime.enterInside(block.id);
  const state = runtime.getInsideSnapshot();
  const content = state.current.region.content.find(item => item.present === true && /^contents\[\d+\]$/.test(item.sourcePath));
  assert.ok(content);
  assert.deepEqual(runtime.openContent(content.id).content.value, block.contents[0]);
  assert.equal(scene.children.length, 1);
  assert.equal(movement.isInsideObject, true);
  await runtime.exitInside();
  assert.equal(movement.isInsideObject, false);
  assert.equal(scene.children.length, 0);
  assert.equal(controls.enabled, true);
});
