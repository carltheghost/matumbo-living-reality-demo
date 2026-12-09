import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createObjectSpacePresentationHost } from '../src/presentation/object-space-presentation-host.js';
import { createMultiEndpointObjectSpacePublisher } from '../src/presentation/object-space-presentation.js';

// Host + publisher are production modules. Movement/runtime and acknowledged
// transport are deterministic fixtures for queue ordering, not device evidence.
test('slow display coalesces pending camera views and applies Back without replaying obsolete poses', async t => {
  const objectId = 'object:parent', worldId = 'review:world', worldVersion = 'v1';
  const record = { id: objectId, identity: { objectId }, revision: { aggregate: 1 },
    information: { evidence: { sixLenses: { writers: { value: 'Canonical source', status: 'verified' } } } } };
  let revision = 1, selected = null, regionId = 'information';
  const path = [], listeners = new Map(), sent = [];
  let holdNext = false, releaseHeld = null;
  const view = () => ({
    schema: 'matumbo.view-context/v1', worldId, worldVersion, sessionId: 'sender-session',
    presenterId: 'phone', receiverId: 'phone', cameraAuthority: 'phone', cameraMode: 'presenter',
    viewRevision: revision, selectedObjectId: selected,
    camera: { position: { x: revision / 100, y: 1, z: 5 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 0, z: 0 } },
  });
  const movement = {
    isInsideObject: false, interiorObjectId: null,
    getSnapshot: () => ({ worldId, worldVersion, viewRevision: revision, viewContext: view() }),
    getLivePose: () => ({ camera: view().camera, selectedObjectId: selected, viewRevision: revision }),
    setSelectedObjectId(id, { publishChange = true } = {}) {
      selected = id;
      if (publishChange) { revision++; movement.emit('view'); }
    },
    subscribe(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
      return () => listeners.get(type)?.delete(callback);
    },
    emit(type) { for (const callback of [...(listeners.get(type) ?? [])]) callback({ type }); },
    advanceCamera() { revision++; movement.emit('view'); },
  };
  const runtime = {
    async enterInside(id, region = null) {
      path.push(id); regionId = region ?? 'information'; revision++;
      movement.isInsideObject = true; movement.interiorObjectId = id; return true;
    },
    async enterNested(id) { return this.enterInside(id); },
    async exitInside() {
      path.pop(); selected = path.at(-1) ?? null; revision++;
      movement.isInsideObject = path.length > 0; movement.interiorObjectId = selected;
      movement.emit('view'); movement.emit(path.length ? 'nested-interior-exited' : 'interior-exited');
      return true;
    },
    selectRegion(region) { regionId = region; return true; },
    getInsideSnapshot: () => ({
      inside: path.length > 0, depth: path.length, objectPath: path.map(objectId => ({ objectId })),
      current: path.length ? { region: { id: regionId, content: [] }, currentRegionId: regionId,
        navigation: { currentNodeId: regionId } } : null,
    }),
  };
  const endpoint = {
    id: 'display',
    async bindSnapshot(snapshot) {
      return { ...snapshot, receiverId: this.id,
        viewContext: { ...snapshot.viewContext, receiverId: this.id } };
    },
    async verifyBinding() { return true; },
    publishSnapshot(snapshot) {
      sent.push(snapshot);
      if (!holdNext) return Promise.resolve({ applied: true });
      holdNext = false;
      return new Promise(resolve => { releaseHeld = () => { releaseHeld = null; resolve({ applied: true }); }; });
    },
    publishUpdate(snapshot) { return this.publishSnapshot(snapshot); },
  };
  const publisher = createMultiEndpointObjectSpacePublisher({
    getViewContext: view, getObjectIndex: () => ({ worldVersion, objectIds: [objectId] }), endpoints: [endpoint],
  });
  const scene = new THREE.Scene(), neighbor = new THREE.Group();
  neighbor.userData = { pinned: true }; scene.add(neighbor);
  const host = createObjectSpacePresentationHost({
    runtime, movement, THREE, resolveRecord: id => id === objectId ? record : null,
    resolveChildren: () => [], publisher,
    sceneAdapter: { mount: group => scene.add(group), unmount: group => group.parent?.remove(group) },
  });
  t.after(async () => { releaseHeld?.(); await host.destroy({ exitRuntime: false }); });
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  async function waitFor(predicate) {
    const deadline = Date.now() + 1500;
    while (!predicate()) { assert.ok(Date.now() < deadline, 'test fixture settled before timeout'); await tick(); }
  }
  await host.enterSelected(objectId);
  assert.equal(sent.length, 1, 'initial selected world was accepted');

  holdNext = true;
  movement.advanceCamera();
  await waitFor(() => releaseHeld !== null);
  const heldRevision = sent.at(-1).viewRevision;
  for (let index = 0; index < 7; index++) { movement.advanceCamera(); await tick(); }
  const back = host.exit();
  await tick();
  const finalRevision = revision;
  releaseHeld();
  await back;
  await tick(); await tick();

  assert.equal(sent.length, 3, 'only initial frame, in-flight frame, and latest exterior state are sent');
  assert.equal(sent[1].viewRevision, heldRevision);
  assert.equal(sent.at(-1).viewRevision, finalRevision);
  assert.equal(sent.at(-1).clearInterior, true, 'Back reaches the display without the obsolete camera backlog');
  assert.equal(runtime.getInsideSnapshot().inside, false);
  assert.equal(neighbor.parent, scene, 'pinned neighbor stays mounted');
});
