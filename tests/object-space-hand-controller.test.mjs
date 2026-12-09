import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createTrackingInteraction } from '../src/domains/tracking-interaction.js';
import { createWorldMovement } from '../src/render/world-movement.js';
import { createObjectSpaceRuntime } from '../src/render/object-space-runtime.js';
import { createObjectInteriorScene } from '../src/render/object-interior.js';
import { createObjectSpacePresentationHost } from '../src/presentation/object-space-presentation-host.js';
import { createMultiEndpointObjectSpacePublisher } from '../src/presentation/object-space-presentation.js';
import { applyObjectSpaceReceiverSnapshot } from '../src/presentation/object-space-world-receiver.js';
import { createObjectSpaceHandController } from '../src/presentation/object-space-hand-controller.js';
import { canonicalProjectionControllerUrl } from '../services/vivo/web/phone/canonical-projection-route.mjs';

// Real Three.js geometry + real tracking arbitration, movement, ObjectSpace,
// host, publisher and receiver applier. Transport and hand samples are in-process
// fixtures. This suite makes no physical camera/phone/TV acceptance claim.
function fixture(t, { publish = true, onInspect } = {}) {
  const records = ['outside', 'parent', 'child'].map(id => ({
    id, identity: { objectId: id, parentObjectId: id === 'child' ? 'parent' : null },
    worldId: 'world-1', worldVersion: 'v1', revision: { aggregate: 3 },
    description: id + ' canonical description',
    information: {
      evidence: { sixLenses: { writers: { value: id + ' source', status: 'verified' } } },
      history: [{ eventId: id + '-created', occurredAt: '2026-12-01T00:00:00Z', summary: id + ' created' }],
    },
  }));
  const canonicalBefore = JSON.stringify(records);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .01, 100);
  camera.position.set(0, 2, 8);
  const controls = { target: new THREE.Vector3(0, 2, 0), enabled: true, minDistance: .1, maxDistance: 100,
    update() { camera.lookAt(this.target); }, addEventListener() {}, removeEventListener() {} };
  controls.update();
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
    ownerDocument: { defaultView: { innerWidth: 500, innerHeight: 500 } } };
  let now = 0, canonicalPublisher = null;
  const getObjectIndex = () => ({ worldVersion: 'v1', objectIds: new Set(records.map(record => record.id)) });
  const movement = createWorldMovement({ THREE, camera, controls, worldId: 'world-1', worldVersion: 'v1',
    sessionId: 'phone-session', presenterId: 'phone', getObjectIndex, now: () => now,
    documentRoot: { addEventListener() {}, removeEventListener() {} } });
  movement.setSelectedObjectId('outside');
  const runtime = createObjectSpaceRuntime({ movement, worldId: 'world-1', worldVersion: 'v1', reducedMotion: true,
    getPresentationPublisher: () => canonicalPublisher,
    resolveRecord: id => records.find(record => record.id === id),
    resolveChildren: id => records.filter(record => record.identity.parentObjectId === id),
    getSessionContext: () => movement.getSessionContext(),
    mountInterior(record, manifest, context) {
      const regions = manifest.nodes.filter(node => node.navigationOnly !== true && node.parentId === 'information')
        .map(node => ({ id: node.id, label: node.label, entries: node.content, count: node.content.length }));
      const interior = createObjectInteriorScene({ THREE, scene, record, position: new THREE.Vector3(0, 2, 0),
        autoMount: false, contentIndex: { objectId: record.id, objectRevision: context.objectRevision,
          worldVersion: 'v1', sessionId: context.sessionId, regions } });
      return { ...interior, entry: { x: 3, y: 2, z: 0 }, inside: { x: 0, y: 2, z: .4 },
        target: { x: 0, y: 2, z: 0 }, solids: [], scale: 1 };
    },
  });
  const received = [], publications = new Set();
  const endpoint = { id: 'presentation-projector',
    async bindSnapshot(snapshot) { return { ...snapshot, sessionId: 'display-session', receiverId: this.id,
      viewContext: { ...snapshot.viewContext, sessionId: 'display-session', receiverId: this.id } }; },
    async verifyBinding() { return true; },
    async publishSnapshot(snapshot) { received.push(snapshot); },
    async publishUpdate(snapshot) { received.push(snapshot); },
  };
  const publisher = createMultiEndpointObjectSpacePublisher({ getViewContext: () => movement.getSnapshot().viewContext,
    getObjectIndex, endpoints: [endpoint] });
  const track = promise => { publications.add(promise); promise.finally(() => publications.delete(promise)).catch(() => {}); return promise; };
  canonicalPublisher = publish ? { ...publisher,
    publish: (...args) => track(publisher.publish(...args)), clear: () => track(publisher.clear()) } : null;
  const host = createObjectSpacePresentationHost({ runtime, movement, THREE,
    resolveRecord: id => records.find(record => record.id === id),
    resolveChildren: id => records.filter(record => record.identity.parentObjectId === id), publisher: canonicalPublisher, onInspect,
    sceneAdapter: { mount: group => scene.add(group), unmount: group => group.parent?.remove(group) } });
  const material = new THREE.MeshBasicMaterial({ color: 0xffcc33 });
  const geometry = new THREE.BoxGeometry(.08, .08, .08);
  const neighbor = new THREE.Mesh(geometry, material); neighbor.position.set(2, 3, -2); neighbor.userData = { pinned: true, objectId: 'outside' }; scene.add(neighbor);
  const neighborBefore = JSON.stringify({ position: neighbor.position.toArray(), rotation: neighbor.rotation.toArray(), scale: neighbor.scale.toArray(), visible: neighbor.visible });
  let target = null;
  const controller = createObjectSpaceHandController({ THREE, scene, camera, canvas, movement, host, getRecords: () => records, clock: () => now });
  const interaction = createTrackingInteraction({ dispatch: input => controller.handleTrackingInput(input), isActive: () => controller.active, clock: () => now });
  controller.setActive(true); interaction.configure({ enabled: true, arrange: true });
  function frame(events = [], hands = ['Left']) {
    now += 16;
    interaction.handleHands({ source: { id: 'synthetic-local-hand-input' }, timestamp: now,
      hands: hands.map(handedness => ({ handedness, landmarks: Array.from({ length: 21 }, () => ({ x: .5, y: .5, z: 0 })) })),
      lensEvents: events });
  }
  function placeTarget(data) {
    if (target) scene.remove(target);
    target = new THREE.Mesh(geometry, material); target.userData = data;
    const direction = camera.getWorldDirection(new THREE.Vector3());
    target.position.copy(camera.position).addScaledVector(direction, .15); scene.add(target); scene.updateMatrixWorld(true);
    return target;
  }
  async function pinch() {
    frame(); frame([{ type: 'pinchstart', hand: 'Left', x: .5, y: .5 }]);
    frame([{ type: 'pinchend', hand: 'Left', x: .5, y: .5 }]);
    await controller.whenIdle(); await flush();
  }
  async function flush() {
    // Projection preparation precedes publisher delivery. Wait for the host's
    // coalesced publication, including its final pose, before inspecting ACKs.
    await host.publishCurrent();
    while (publications.size) await Promise.allSettled([...publications]);
  }
  function assertPreserved() {
    assert.equal(JSON.stringify(records), canonicalBefore, 'hand navigation must not rewrite canonical records');
    assert.equal(JSON.stringify({ position: neighbor.position.toArray(), rotation: neighbor.rotation.toArray(), scale: neighbor.scale.toArray(), visible: neighbor.visible }), neighborBefore, 'pinned neighboring object is unchanged');
    assert.equal(neighbor.parent, scene);
  }
  const tick = setInterval(() => { now += 50; movement.update(.05); }, 1);
  t.after(async () => { controller.destroy(); clearInterval(tick); await host.destroy({ exitRuntime: false }); runtime.destroy(); movement.destroy(); geometry.dispose(); material.dispose(); });
  return { records, runtime, host, movement, controller, interaction, camera, controls, scene, received,
    frame, placeTarget, pinch, flush, assertPreserved, setClock: value => { now = value; } };
}

const receiverSession = { transport: 'presentation', receiverId: 'presentation-projector',
  sessionId: 'display-session', presenterId: 'phone', connectionId: 'display-session', authenticated: true, readOnly: true };

test('in-process hand pinch opens real canonical content and receiver applies the same object', async t => {
  const sender = fixture(t), receiver = fixture(t, { publish: false });
  sender.placeTarget({ canonicalObjectId: 'parent' });
  sender.frame();
  assert.equal(sender.controller.getTrackingSnapshot().target.objectId, 'parent');
  await sender.pinch();
  assert.equal(sender.runtime.getInsideSnapshot().objectPath.at(-1).objectId, 'parent');
  assert.ok(sender.received.length > 0);
  const snapshot = sender.received.at(-1);
  await applyObjectSpaceReceiverSnapshot({ snapshot, receiverSession, runtime: receiver.runtime,
    movement: receiver.movement, camera: receiver.camera, controls: receiver.controls, records: receiver.records });
  assert.equal(receiver.runtime.getInsideSnapshot().objectPath.at(-1).objectId, 'parent');
  assert.equal(receiver.movement.getSnapshot().viewContext.selectedObjectId, 'parent');
  sender.assertPreserved(); receiver.assertPreserved();
});

test('hand nested entry and explicit Back preserve canonical parent and exterior return', async t => {
  const f = fixture(t);
  f.placeTarget({ canonicalObjectId: 'parent' }); await f.pinch();
  f.placeTarget({ canonicalObjectId: 'child' }); await f.pinch();
  assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item => item.objectId), ['parent', 'child']);
  await f.controller.back(); await f.flush();
  assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item => item.objectId), ['parent']);
  await f.controller.back(); await f.flush();
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
  assert.equal(f.received.at(-1).clearInterior, true);
  f.assertPreserved();
});

test('hand selection of canonical region and content follows host verification', async t => {
  const f = fixture(t);
  f.placeTarget({ canonicalObjectId: 'parent' }); await f.pinch();
  f.placeTarget({ canonicalObjectId: 'parent', interiorRegion: 'evidence' }); await f.pinch();
  assert.equal(f.host.snapshot().regionId, 'evidence');
  f.placeTarget({ canonicalObjectId: 'parent', objectSpaceArtifact: true, contentId: 'lens:writers' }); await f.pinch();
  assert.equal(f.controller.getTrackingSnapshot().state, 'navigation-complete');
  assert.equal(f.runtime.getInsideSnapshot().objectPath.at(-1).objectId, 'parent');
  f.assertPreserved();
});

test('bounded two-hand camera rotation and zoom publish without object transforms', async t => {
  const f = fixture(t);
  f.placeTarget({ canonicalObjectId: 'parent' }); await f.pinch();
  const before = f.camera.position.toArray(), revision = f.movement.getSnapshot().viewRevision;
  f.frame([], ['Left', 'Right']);
  f.frame([{ type: 'pinchstart', hand: 'Left', x: .5, y: .5 }, { type: 'pinchstart', hand: 'Right', x: .75, y: .5 }], ['Left', 'Right']);
  f.frame([{ type: 'pinchmove', hand: 'Right', x: .8, y: .55 }], ['Left', 'Right']);
  await f.flush();
  assert.notDeepEqual(f.camera.position.toArray(), before);
  assert.ok(f.movement.getSnapshot().viewRevision > revision);
  assert.equal(f.received.at(-1).viewRevision, f.movement.getSnapshot().viewRevision);
  assert.equal(f.controller.getTrackingSnapshot().objectTransforms, false);
  f.assertPreserved();
});

test('unknown foreground identity and invalid coordinates cannot select through canonical geometry', async t => {
  const f = fixture(t);
  f.placeTarget({ canonicalObjectId: 'not-in-world' });
  await f.pinch();
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
  assert.equal(f.controller.getTrackingSnapshot().target, null);
  assert.equal(f.controller.handleTrackingInput({ type: 'down', x: Infinity, y: .5 }).reason, 'invalid-point');
  f.assertPreserved();
});

test('hand loss and stale frames cancel a pinch without opening content', async t => {
  const f = fixture(t);
  f.placeTarget({ canonicalObjectId: 'parent' });
  f.frame(); f.frame([{ type: 'pinchstart', hand: 'Left', x: .5, y: .5 }]);
  f.frame([{ type: 'pinchend', hand: 'Left', x: .5, y: .5 }], []);
  await f.controller.whenIdle();
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
  f.setClock(2000);
  f.interaction.handleHands({ source: { id: 'synthetic-local-hand-input' }, timestamp: 0, hands: [], lensEvents: [] });
  assert.equal(f.controller.getTrackingSnapshot().held, false);
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
});

test('deactivation and disposal fence queued navigation without touching neighbors', async t => {
  const f = fixture(t);
  f.movement.setSelectedObjectId('parent');
  const queued = f.controller.openSelected();
  f.controller.setActive(false);
  assert.equal(await queued, false);
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
  f.controller.setActive(true);
  const queuedBeforeDestroy = f.controller.openSelected();
  f.controller.destroy();
  assert.equal(await queuedBeforeDestroy, false);
  assert.equal(f.controller.handleTrackingInput({ type: 'down', x: .5, y: .5 }).handled, false);
  f.assertPreserved();
});

test('phone handoff retains the known deployment prefix and refuses unconfigured aliases', () => {
  assert.equal(canonicalProjectionControllerUrl({ pageUrl: 'https://example.test/foundry/services/vivo/web/phone/index.html?private=do-not-copy' }),
    'https://example.test/foundry/index.html?feature=reality-lens&projection-controller=1');
  assert.equal(canonicalProjectionControllerUrl({ pageUrl: 'https://example.test/phone/' }), null);
  assert.equal(canonicalProjectionControllerUrl({ pageUrl: 'https://example.test/phone/', configuredUrl: '/foundry/index.html' }),
    'https://example.test/foundry/index.html?feature=reality-lens&projection-controller=1');
  assert.equal(canonicalProjectionControllerUrl({ pageUrl: 'https://example.test/phone/', configuredUrl: 'https://foreign.test/' }), null);
});

for (const [name, action] of [
  ['Stop', controller => controller.setActive(false)],
  ['cancel', controller => controller.handleTrackingInput({ type: 'cancel', reason: 'hand-lost' })],
]) {
  test(`real canonical host onInspect ${name} does not enter child afterward`, async t => {
    let f, inspected = 0;
    f = fixture(t, { onInspect() { inspected++; action(f.controller); } });
    f.placeTarget({ canonicalObjectId: 'parent' }); await f.pinch();
    assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item => item.objectId), ['parent']);
    f.placeTarget({ canonicalObjectId: 'parent', objectSpaceArtifact: true, contentId: 'object:child', objectRef: 'child' });
    await f.pinch();
    assert.equal(inspected, 1);
    assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item => item.objectId), ['parent']);
    assert.equal(f.movement.getSnapshot().viewContext.selectedObjectId, 'parent');
    f.assertPreserved();
  });
}

test('real canonical content pinch still enters child once when inspection is current', async t => {
  let inspected = 0;
  const f = fixture(t, { onInspect() { inspected++; } });
  f.placeTarget({ canonicalObjectId: 'parent' }); await f.pinch();
  f.placeTarget({ canonicalObjectId: 'parent', objectSpaceArtifact: true, contentId: 'object:child', objectRef: 'child' });
  await f.pinch();
  assert.equal(inspected, 1);
  assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item => item.objectId), ['parent', 'child']);
  assert.equal(f.movement.getSnapshot().viewContext.selectedObjectId, 'child');
  f.assertPreserved();
});

test('production hand routing rejects a large release when no intermediate move was observed', async t => {
  const f = fixture(t);
  f.placeTarget({ canonicalObjectId: 'parent' });
  f.frame(); f.frame([{ type: 'pinchstart', hand: 'Left', x: .5, y: .5 }]);
  f.frame([{ type: 'pinchend', hand: 'Left', x: .65, y: .5 }]);
  await f.controller.whenIdle();
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
  assert.equal(f.controller.getTrackingSnapshot().pending, false);
  f.assertPreserved();
});

test('Back without an accepted interior does not report completed navigation', async t => {
  const f = fixture(t);
  assert.equal(await f.controller.back(), false);
  assert.equal(f.controller.getTrackingSnapshot().state, 'navigation-blocked');
  assert.equal(f.runtime.getInsideSnapshot().inside, false);
  f.assertPreserved();
});
