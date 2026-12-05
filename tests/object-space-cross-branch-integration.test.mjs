import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createWorldMovement } from '../src/render/world-movement.js';
import { createObjectSpaceRuntime } from '../src/render/object-space-runtime.js';
import { createObjectInteriorScene } from '../src/render/object-interior.js';
import { createObjectSpacePresentationHost } from '../src/presentation/object-space-presentation-host.js';
import { createMultiEndpointObjectSpacePublisher } from '../src/presentation/object-space-presentation.js';
import { applyObjectSpaceReceiverSnapshot } from '../src/presentation/object-space-world-receiver.js';

function fixture(t, { publish = true, linkSelection = false, runtimePublish = false } = {}) {
  const records = ['outside', 'parent', 'child'].map(id => ({
    id, identity: { objectId: id, parentObjectId: id === 'child' ? 'parent' : null },
    worldId: 'world-1', worldVersion: 'v1', revision: { aggregate: 3 },
    description: id + ' canonical description',
    information: {
      evidence: { sixLenses: { writers: { value: id + ' source', status: 'verified' } } },
      history: [{ eventId: id + '-created', occurredAt: '2026-12-01T00:00:00Z', summary: id + ' created' }],
    },
  }));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 8);
  const controls = { target: new THREE.Vector3(), enabled: true, minDistance: 1, maxDistance: 100,
    update() {}, addEventListener() {}, removeEventListener() {} };
  let externalSelection = 'outside', fail = null;
  const getObjectIndex = () => ({ worldVersion: 'v1', objectIds: new Set(records.map(record => record.id)) });
  const movement = createWorldMovement({ THREE, camera, controls, worldId: 'world-1', worldVersion: 'v1',
    sessionId: 'phone-session', presenterId: 'phone', getObjectIndex,
    documentRoot: { addEventListener() {}, removeEventListener() {} },
    getSelectedObjectId: () => linkSelection ? externalSelection : null,
    onSelectedObjectId: id => { externalSelection = id; },
  });
  movement.setSelectedObjectId('outside');
  let canonicalPublisher = null;
  const runtime = createObjectSpaceRuntime({ movement, worldId: 'world-1', worldVersion: 'v1', reducedMotion: true,
    getPresentationPublisher: () => runtimePublish ? canonicalPublisher : null,
    resolveRecord: id => records.find(record => record.id === id),
    resolveChildren: id => records.filter(record => record.identity.parentObjectId === id),
    getSessionContext: () => movement.getSessionContext(),
    mountInterior(record, manifest, context) {
      const regions = manifest.nodes.filter(node => node.navigationOnly !== true && node.parentId === 'information')
        .map(node => ({ id: node.id, label: node.label, entries: node.content, count: node.content.length }));
      const interior = createObjectInteriorScene({ THREE, scene, record, position: new THREE.Vector3(0, 2, 0),
        autoMount: false, contentIndex: { objectId: record.id, objectRevision: context.objectRevision,
          worldVersion: 'v1', sessionId: context.sessionId, regions } });
      assert.equal(interior.artifactCount, new Set(manifest.nodes.flatMap(node => node.content.map(item => item.contentId))).size,
        'aggregate regions reuse each canonical artifact instead of doubling device budgets');
      return { ...interior, entry: { x: 3, y: 2, z: 0 }, inside: { x: 0, y: 2, z: .4 },
        target: { x: 0, y: 2, z: 0 }, solids: [], scale: 1 };
    },
  });
  const received = [], mounted = new Set(), targets = new Set();
  const endpoint = { id: 'cast-receiver',
    async bindSnapshot(snapshot) { return { ...snapshot, sessionId: 'cast-session', receiverId: this.id,
      viewContext: { ...snapshot.viewContext, sessionId: 'cast-session', receiverId: this.id } }; },
    async verifyBinding() { return true; },
    async publishSnapshot(snapshot) { received.push(snapshot); },
    async publishUpdate(snapshot) { received.push(snapshot); },
  };
  const publisher = createMultiEndpointObjectSpacePublisher({ getViewContext: () => movement.getSnapshot().viewContext,
    getObjectIndex, endpoints: [endpoint] });
  const pendingPublications = new Set();
  const trackPublication = promise => {
    pendingPublications.add(promise);
    promise.finally(() => pendingPublications.delete(promise)).catch(() => {});
    return promise;
  };
  canonicalPublisher = { ...publisher,
    publish: (...args) => trackPublication(publisher.publish(...args)),
    clear: () => trackPublication(publisher.clear()),
  };
  const host = createObjectSpacePresentationHost({ runtime, movement, THREE,
    resolveRecord: id => records.find(record => record.id === id),
    resolveChildren: id => records.filter(record => record.identity.parentObjectId === id),
    publisher: publish ? { getSnapshot: publisher.getSnapshot, publish(...args) {
      if (fail === 'publish') { fail = null; throw new Error('INJECTED_PUBLISH_FAILURE'); }
      return canonicalPublisher.publish(...args);
    } } : null,
    sceneAdapter: {
      mount(group) { scene.add(group); mounted.add(group);
        if (fail === 'mount') { fail = null; throw new Error('INJECTED_MOUNT_FAILURE'); } },
      unmount(group) { group.parent?.remove(group); mounted.delete(group); },
      registerTarget(target) {
        if (fail === 'register') { fail = null; throw new Error('INJECTED_REGISTER_FAILURE'); }
        targets.add(target); return () => targets.delete(target);
      },
    },
  });
  const tick = setInterval(() => movement.update(.05), 1);
  t.after(async () => { await host.destroy({ exitRuntime: false }); clearInterval(tick); runtime.destroy(); movement.destroy(); });
  return { records, movement, runtime, host, scene, camera, controls, received, mounted, targets,
    async flush() { while (pendingPublications.size) await Promise.allSettled([...pendingPublications]); },
    setFail(value) { fail = value; }, get externalSelection() { return externalSelection; } };
}

test('real movement, ObjectSpace and presentation preserve nested evidence and exterior selection', async t => {
  const f = fixture(t, { linkSelection: true });
  const before = f.camera.position.toArray();
  await f.host.enterSelected('parent');
  await f.host.enterNested('child', { regionId: 'evidence' });
  assert.equal(f.host.snapshot().regionId, 'evidence');
  assert.equal(f.runtime.getInsideSnapshot().current.currentRegionId, 'object:evidence');
  assert.equal(f.movement.getSnapshot().viewContext.selectedObjectId, 'child');
  assert.equal(f.externalSelection, 'child');
  assert.equal(f.received.at(-1).interior.regionId, 'evidence');
  await f.host.exit();
  assert.equal(f.movement.getSnapshot().viewContext.selectedObjectId, 'parent');
  assert.equal(f.received.at(-1).interior.regionId, 'object:information');
  await f.host.exit();
  assert.equal(f.movement.getSnapshot().viewContext.selectedObjectId, 'outside');
  assert.equal(f.externalSelection, 'outside');
  assert.deepEqual(f.camera.position.toArray(), before);
  assert.equal(f.mounted.size, 0);
  assert.equal(f.targets.size, 0);
});

for (const action of ['nested', 'region']) {
  for (const failure of ['mount', 'register', 'publish']) {
    test(`${action} ${failure} failure restores the same canonical parent, artifacts and listeners before retry`, async t => {
      const f = fixture(t);
      await f.host.enterSelected('parent');
      const mounted = [...f.mounted], targets = [...f.targets], beforeRegion = f.runtime.getInsideSnapshot().current.currentRegionId;
      f.setFail(failure);
      const attempt = () => action === 'nested'
        ? f.host.enterNested('child', { regionId: 'evidence' }) : f.host.selectRegion('evidence');
      await assert.rejects(attempt(), new RegExp('INJECTED_' + failure.toUpperCase() + '_FAILURE'));
      assert.equal(f.host.snapshot().mountedObjectId, 'parent');
      assert.equal(f.host.snapshot().regionId, 'object:information');
      assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item => item.objectId), ['parent']);
      assert.equal(f.runtime.getInsideSnapshot().current.currentRegionId, beforeRegion);
      assert.deepEqual([...f.mounted], mounted);
      assert.deepEqual([...f.targets], targets);
      assert.equal(f.movement.getSnapshot().viewContext.selectedObjectId, 'parent');
      assert.equal(f.host.openContent('lens:writers').content.value.value, 'parent source');
      await attempt();
      assert.equal(f.host.snapshot().regionId, 'evidence');
      assert.equal(f.runtime.getInsideSnapshot().current.currentRegionId, 'object:evidence');
    });
  }
}

test('sender evidence and sibling history snapshots enter the real receiver runtime with canonical parity', async t => {
  const sender = fixture(t), receiver = fixture(t, { publish: false });
  const session = { transport: 'cast', receiverId: 'cast-receiver', sessionId: 'cast-session', presenterId: 'phone',
    senderId: 'test-platform-sender', authenticated: true, readOnly: true };
  const apply = () => applyObjectSpaceReceiverSnapshot({ snapshot: sender.received.at(-1), receiverSession: session,
    runtime: receiver.runtime, movement: receiver.movement, camera: receiver.camera, controls: receiver.controls, records: receiver.records });
  await sender.host.enterSelected('parent');
  await sender.host.enterNested('child', { regionId: 'evidence' });
  await apply();
  assert.equal(receiver.runtime.getInsideSnapshot().current.currentRegionId, 'object:evidence');
  assert.equal(receiver.movement.getSnapshot().viewContext.selectedObjectId, 'child');
  await sender.host.selectRegion('history');
  await apply();
  assert.equal(receiver.runtime.getInsideSnapshot().current.currentRegionId, 'object:history');
  assert.deepEqual(receiver.runtime.getInsideSnapshot().objectPath.map(item => item.objectId), ['parent', 'child']);
  assert.equal(receiver.runtime.getInsideSnapshot().current.region.content[0].value.eventId, 'child-created');
});


test('every snapshot from the shared runtime and host publisher applies to the real receiver', async t => {
  const sender = fixture(t, { runtimePublish: true }), receiver = fixture(t, { publish: false });
  const session = { transport: 'cast', receiverId: 'cast-receiver', sessionId: 'cast-session', presenterId: 'phone',
    senderId: 'test-platform-sender', authenticated: true, readOnly: true };
  let applied = 0, revision = -1;
  for (const action of [
    () => sender.host.enterSelected('parent'),
    () => sender.host.enterNested('child', { regionId: 'evidence' }),
    () => sender.host.selectRegion('history'),
    () => sender.host.selectRegion('information'),
    () => sender.host.selectRegion('object:information'),
    () => sender.host.exit(),
    () => sender.host.exit(),
  ]) {
    try { await action(); await sender.flush(); } catch(error) { error.message += " after " + applied + " accepted frames: " + JSON.stringify(sender.received.map(s => [s.viewRevision,s.interior?.regionId])); throw error; }
    for (const snapshot of sender.received.slice(applied)) {
      assert.ok(snapshot.viewRevision > revision, 'the shared queue emits ordered revisions');
      revision = snapshot.viewRevision;
      if (!snapshot.clearInterior) {
        for (const item of snapshot.interior.content) assert.deepEqual(Object.keys(item).sort(),
          ['contentId', 'kind', 'label', 'value', 'sourcePath', 'sourceRevision', 'ownerObjectId', 'present'].sort());
      }
      await applyObjectSpaceReceiverSnapshot({ snapshot, receiverSession: session,
        runtime: receiver.runtime, movement: receiver.movement, camera: receiver.camera, controls: receiver.controls, records: receiver.records });
    }
    applied = sender.received.length;
    assert.equal(receiver.runtime.getInsideSnapshot().current?.currentRegionId??null,
      sender.runtime.getInsideSnapshot().current?.currentRegionId??null,
      'presenter and receiver retain the same canonical region after every operation');
  }
  assert.ok(applied >= 6, 'test intermediate runtime publications as well as final host publications');
  assert.equal(sender.received.at(-1).clearInterior, true);
  assert.equal(receiver.runtime.getInsideSnapshot().inside, false);
  assert.equal(receiver.movement.getSnapshot().viewContext.selectedObjectId, 'outside');
});
