import test from 'node:test';
import assert from 'node:assert/strict';
import { projectObjectInformation } from '../src/render/object-space-information.js';
import { createMultiEndpointObjectSpacePublisher } from '../src/presentation/object-space-presentation.js';
import { createPresentationApiSenderAdapter, mountOneTapPresentationControl } from '../src/presentation/platform-endpoint-adapters.js';

// These are real publisher / adapter / controls modules around deterministic
// platform and DOM fixtures. They prove cancellation ordering, not hardware.
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function events() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      const values = listeners.get(type) ?? new Set(); values.add(fn); listeners.set(type, values);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    emit(type, event = {}) { return Promise.all([...(listeners.get(type) ?? [])].map(fn => fn(event))); },
  };
}
function documentFixture() {
  const doc = { createElement(tag) {
    return { ...events(), ownerDocument: doc, tagName: tag.toUpperCase(), children: [],
      disabled: false, textContent: '', value: '', parent: null,
      setAttribute() {},
      append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter(value => value !== this); this.parent = null; },
      click() { assert.equal(this.disabled, false, this.textContent + ' is usable'); return this.emit('click'); },
    };
  } };
  return doc.createElement('div');
}
async function heldPublicationFixture(t) {
  const held = deferred(), reachedTransport = deferred();
  let chooserCalls = 0;
  const conn = { ...events(), id: 'browser-display-session', state: 'connected', sent: [], ends: 0,
    send(value) { this.sent.push(JSON.parse(value)); },
    terminate() { this.ends++; this.state = 'terminated'; void this.emit('terminate'); },
  };
  class PresentationRequest {
    start() { chooserCalls++; return Promise.resolve(conn); }
  }
  const adapter = createPresentationApiSenderAdapter({
    url: 'https://matumbo.example/presentation-receiver.html', PresentationRequestRoot: PresentationRequest,
    acknowledgementTimeoutMs: 500,
  });
  const slowEndpoint = {
    id: 'other-display',
    async bindSnapshot(snapshot) {
      return { ...snapshot, sessionId: 'other-display-session', receiverId: this.id,
        viewContext: { ...snapshot.viewContext, sessionId: 'other-display-session', receiverId: this.id } };
    },
    async verifyBinding() { return true; },
    publishSnapshot() { reachedTransport.resolve(); return held.promise; },
    publishUpdate() { return held.promise; },
  };
  const objectId = 'object:review', worldVersion = 'review-v1';
  const record = { id: objectId, identity: { objectId }, revision: { aggregate: 1 },
    information: { evidence: { sixLenses: { writers: { status: 'verified', value: 'Canonical fixture source' } } } } };
  const projection = projectObjectInformation(record);
  const interior = { objectId, regionId: 'object:information', content: projection.evidenceStates.map(item => ({
    contentId: item.id, kind: item.kind, label: item.label, value: item.value, sourcePath: item.sourcePath,
    sourceRevision: item.sourceRevision, ownerObjectId: objectId, present: item.present,
  })) };
  const view = {
    schema: 'matumbo.view-context/v1', worldId: 'review-world', worldVersion,
    sessionId: 'phone-session', presenterId: 'phone', receiverId: 'phone',
    cameraAuthority: 'phone', cameraMode: 'presenter', viewRevision: 1, selectedObjectId: objectId,
    camera: { position: { x: 0, y: 1, z: 5 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 0, z: 0 } },
  };
  const publisher = createMultiEndpointObjectSpacePublisher({
    getViewContext: () => view, getObjectIndex: () => ({ worldVersion, objectIds: [objectId] }),
    endpoints: [slowEndpoint, adapter],
  });
  const publication = publisher.publish(interior, projection.objectSpace);
  t.after(async () => { held.resolve({ applied: true }); await publication; await publisher.disconnect(adapter.id); });
  await reachedTransport.promise;
  return { adapter, conn, publisher, publication, release: () => held.resolve({ applied: true }), chooserCalls: () => chooserCalls };
}

test('Stop cancels UI activation queued behind publication without reopening a chooser or sending a late snapshot', async t => {
  const f = await heldPublicationFixture(t), activationQueued = deferred();
  const controls = mountOneTapPresentationControl({
    container: documentFixture(), presentationAdapter: f.adapter,
    onConnected: (_path, adapter) => {
      const activation = f.publisher.reconnect(adapter.id, { alreadyConnected: true });
      activationQueued.resolve();
      return activation;
    },
    onDisconnected: (_path, adapter) => f.publisher.disconnect(adapter.id),
  });
  t.after(() => controls.destroy());
  const presenting = controls.element.click();
  assert.equal(f.chooserCalls(), 1, 'the explicit click starts one chooser synchronously');
  await activationQueued.promise;
  assert.equal(f.adapter.getSnapshot().connected, true);
  assert.equal(f.conn.sent.length, 0, 'canonical activation is waiting for the held publication');

  await controls.stopElement.click();
  assert.equal(f.conn.ends, 1, 'Stop terminates the owned connection');
  f.release();
  await f.publication; await presenting;

  assert.equal(f.chooserCalls(), 1, 'draining the activation queue must never open another chooser');
  assert.equal(f.conn.sent.length, 0, 'canceled activation never binds and applies the cached world');
  assert.equal(f.publisher.status(f.adapter.id).connected, false);
  assert.equal(f.publisher.status(f.adapter.id).lastDigest, null);
  assert.equal(f.adapter.getSnapshot().connected, false);
  assert.equal(controls.element.disabled, false);
  assert.equal(controls.stopElement.disabled, true);
  assert.match(controls.statusElement.textContent, /not connected/i);
});

test('explicit publisher reconnect starts discovery synchronously and Stop invalidates its queued rebind', async t => {
  const f = await heldPublicationFixture(t);
  const reconnecting = f.publisher.reconnect(f.adapter.id);
  const canceled = assert.rejects(reconnecting, /ENDPOINT_RECONNECT_CANCELED/);
  assert.equal(f.chooserCalls(), 1, 'platform activation is not deferred behind a publication');
  await f.adapter.connect();
  assert.equal(f.chooserCalls(), 1, 'joining the in-progress connection never starts another chooser');
  await f.publisher.disconnect(f.adapter.id);
  f.release();
  await f.publication; await canceled;

  assert.equal(f.chooserCalls(), 1);
  assert.equal(f.conn.ends, 1);
  assert.equal(f.conn.sent.length, 0);
  assert.equal(f.publisher.status(f.adapter.id).connected, false);
  assert.equal(f.publisher.status(f.adapter.id).lastDigest, null);
});
