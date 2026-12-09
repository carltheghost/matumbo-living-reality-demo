import test from 'node:test';
import assert from 'node:assert/strict';
import { createMultiEndpointObjectSpacePublisher, validateObjectSpacePresentationSnapshot } from '../src/presentation/object-space-presentation.js';
import { projectObjectInformation } from '../src/render/object-space-information.js';
import { createGoogleCastSenderAdapter, createGoogleCastReceiverAdapter, mountOneTapPresentationControl } from '../src/presentation/platform-endpoint-adapters.js';

// Production publisher, controls and Cast adapters. SDK, DOM and renderer
// application gates are explicit fixtures, not physical device evidence.
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate, label) { for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 2)); } throw new Error('Fixture not reached: ' + label); }
function events() { const listeners = new Map(); return {
  addEventListener(name, fn) { const set = listeners.get(name) ?? new Set(); set.add(fn); listeners.set(name, set); },
  removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
  emit(name, data = {}) { return Promise.all([...listeners.get(name) ?? []].map(fn => fn(data))); },
}; }
function container() { const doc = { createElement(tag) { return { ...events(), ownerDocument: doc, tagName: tag.toUpperCase(),
  children: [], disabled: false, textContent: '', value: '', parent: null, setAttribute() {},
  append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } },
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); this.parent = null; },
  click() { assert.equal(this.disabled, false, this.textContent + ' is operable'); return this.emit('click'); },
}; } }; return doc.createElement('div'); }

function fixture(t, { heldOther = false } = {}) {
  const namespace = 'urn:x-cast:com.matumbo.objectspace.v1';
  const states = Object.fromEntries(['SESSION_STARTED', 'SESSION_RESUMED', 'SESSION_ENDED', 'NO_SESSION', 'SESSION_START_FAILED'].map(v => [v, v]));
  let current = null, chooserCalls = 0, closeCalls = 0, rejectNextSend = false;
  const sent = [], applications = [], replies = [], allSessions = [], reports = [], hands = [];
  const objectId = 'object:cast-join', worldVersion = 'cast-join-v1';
  const record = { id: objectId, identity: { objectId }, revision: { aggregate: 1 },
    information: { evidence: { sixLenses: { writers: { status: 'verified', value: 'Canonical fixture source' } } } } };
  const projection = projectObjectInformation(record);
  const interior = { objectId, regionId: 'object:information', content: projection.evidenceStates.map(item => ({
    contentId: item.id, kind: item.kind, label: item.label, value: item.value, sourcePath: item.sourcePath,
    sourceRevision: item.sourceRevision, ownerObjectId: objectId, present: item.present,
  })) };
  let view = { schema: 'matumbo.view-context/v1', worldId: 'cast-join-world', worldVersion,
    sessionId: 'phone-local', presenterId: 'phone-owner', receiverId: 'phone', cameraAuthority: 'phone-owner', cameraMode: 'presenter',
    viewRevision: 1, selectedObjectId: objectId,
    camera: { position: { x: 0, y: 1, z: 5 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 0, z: 0 } } };
  const objectIndex = () => ({ worldVersion, objectIds: [objectId] });
  const context = { ...events(), setOptions() {}, getCurrentSession: () => current,
    getSessionState: () => current?.getSessionState() ?? states.NO_SESSION,
    async requestSession() { chooserCalls++; current = makeSession(); await context.emit('SESSION_STATE_CHANGED', { sessionState: states.SESSION_STARTED }); },
    async endCurrentSession() { await current?.endSession(); },
  };
  function makeSession() {
    const id = 'cast:session:' + (allSessions.length + 1), callbacks = new Set();
    let state = states.SESSION_STARTED, receive = null;
    const session = {
      getSessionId: () => id, getSessionState: () => state,
      addMessageListener(channel, callback) { assert.equal(channel, namespace); callbacks.add(callback); },
      removeMessageListener(channel, callback) { callbacks.delete(callback); },
      emitReply(data) { for (const fn of [...callbacks]) fn(namespace, JSON.stringify(data)); },
      async sendMessage(channel, payload) {
        assert.equal(channel, namespace);
        if (rejectNextSend) { rejectNextSend = false; throw new Error('fixture send failed'); }
        sent.push({ session, snapshot: payload.snapshot });
        void receive?.({ senderId: 'sender:phone', data: payload });
      },
      async endSession() { closeCalls++; state = states.SESSION_ENDED; if (current === session) current = null; receiver.destroy(); await context.emit('SESSION_STATE_CHANGED', { sessionState: state }); },
      async remoteEnd() { state = states.SESSION_ENDED; if (current === session) current = null; receiver.destroy(); await context.emit('SESSION_STATE_CHANGED', { sessionState: state }); },
      listenerCount: () => callbacks.size,
    };
    const receiverContext = {
      addCustomMessageListener(channel, callback) { assert.equal(channel, namespace); receive = callback; },
      removeCustomMessageListener() { receive = null; }, start() {}, stop() {},
      getSenders: () => state === states.SESSION_STARTED ? [{ senderId: 'sender:phone' }] : [],
      sendCustomMessage(channel, senderId, data) { assert.equal(channel, namespace); assert.equal(senderId, 'sender:phone'); replies.push(data); session.emitReply(data); },
    };
    const receiver = createGoogleCastReceiverAdapter({ receiverContext,
      validateSnapshot: (snapshot, transport) => validateObjectSpacePresentationSnapshot(snapshot, {
        objectIndex: objectIndex(), expectedSessionId: transport.sessionId, expectedReceiverId: 'cast-receiver',
      }),
      onSnapshot(snapshot) { const gate = deferred(); applications.push({ snapshot, gate, session }); return gate.promise; },
    });
    receiver.start(); allSessions.push(session); return session;
  }
  const sender = createGoogleCastSenderAdapter({ applicationId: 'fixture-registered-app',
    castRoot: { framework: { CastContext: { getInstance: () => context }, CastContextEventType: { SESSION_STATE_CHANGED: 'SESSION_STATE_CHANGED' },
      SessionState: states, AutoJoinPolicy: { ORIGIN_SCOPED: 'origin' } } }, acknowledgementTimeoutMs: 2000,
    connectTimeoutMs: 500, disconnectTimeoutMs: 500, onStatus: state => reports.push(state),
  });
  const otherGate = deferred(), otherReached = deferred();
  const other = { id: 'other:held-display', async bindSnapshot(snapshot) {
    return { ...snapshot, sessionId: 'other-session', receiverId: this.id,
      viewContext: { ...snapshot.viewContext, sessionId: 'other-session', receiverId: this.id } };
  }, async verifyBinding() { return true; }, publishSnapshot() { otherReached.resolve(); return otherGate.promise; },
  publishUpdate() { return otherGate.promise; } };
  const publisher = createMultiEndpointObjectSpacePublisher({ getViewContext: () => view, getObjectIndex: objectIndex, endpoints: [...(heldOther ? [other] : []), sender] });
  const controls = mountOneTapPresentationControl({ container: container(), castAdapter: sender,
    onConnected: (_path, adapter) => publisher.reconnect(adapter.id, { alreadyConnected: true }),
    onDisconnected: (_path, adapter) => publisher.disconnect(adapter.id),
    onControlHands: value => { hands.push(value); return value; }, onBack: async () => {},
  });
  t.after(async () => { otherGate.resolve(); controls.destroy(); await publisher.disconnect(sender.id).catch(() => {}); for (const a of applications) a.gate.resolve({ applied: false }); });
  const apply = index => { const a = applications[index]; a.gate.resolve({ applied: true, viewRevision: a.snapshot.viewRevision, contentDigest: a.snapshot.contentDigest }); };
  return { otherReached: otherReached.promise, releaseOther: () => otherGate.resolve(), sender, publisher, controls, reports, hands, sent, replies, applications, allSessions, projection, interior, apply,
    publish: () => publisher.publish(interior, projection.objectSpace),
    advance() { view = { ...view, viewRevision: view.viewRevision + 1, camera: { ...view.camera, position: { x: 1, y: 1, z: 5 } } }; },
    failSend() { rejectNextSend = true; }, chooserCalls: () => chooserCalls, closeCalls: () => closeCalls,
  };
}

test('cached canonical activation holds publisher and controls until receiver application, then a new view needs a fresh ACK', async t => {
  const f = fixture(t), cached = await f.publish();
  assert.equal(cached.deliveries[0].delivered, false); assert.equal(f.chooserCalls(), 0);
  const activation = f.controls.element.click(); await until(() => f.applications.length === 1, 'first application');
  assert.equal(f.sender.getSnapshot().connected, true); assert.equal(f.sender.getSnapshot().worldSynced, false);
  assert.equal(f.sender.getSnapshot().pending, true); assert.equal(f.controls.stopElement.disabled, false);
  assert.equal(f.controls.element.disabled, true); assert.match(f.controls.statusElement.textContent, /Applying world/);
  assert.equal(f.publisher.status(f.sender.id).lastDigest, null);
  const actual = f.applications[0].snapshot;
  f.allSessions[0].emitReply({ type: 'matumbo:presentation-applied', sessionId: actual.sessionId, receiverId: actual.receiverId,
    presenterId: actual.presenterId, viewRevision: actual.viewRevision, contentDigest: 'wrong digest' });
  await tick(); assert.equal(f.sender.getSnapshot().worldSynced, false); assert.equal(f.publisher.status(f.sender.id).lastDigest, null);
  f.apply(0); await activation;
  assert.equal(f.chooserCalls(), 1); assert.equal(f.publisher.status(f.sender.id).lastDigest, cached.snapshot.contentDigest);
  assert.match(f.controls.statusElement.textContent, /World synchronized/);
  f.advance(); const update = f.publish(); await until(() => f.applications.length === 2, 'new application');
  assert.equal(f.sender.getSnapshot().worldSynced, false); assert.match(f.controls.statusElement.textContent, /Applying world/);
  f.allSessions[0].emitReply(f.replies[0]); await tick(); assert.equal(f.sender.getSnapshot().worldSynced, false);
  f.apply(1); assert.equal((await update).deliveries[0].delivered, true);
  assert.equal(f.sender.getSnapshot().appliedRevision, 2); assert.match(f.controls.statusElement.textContent, /World synchronized/);
  assert(f.reports.every(s => typeof s.connected === 'boolean' && typeof s.worldSynced === 'boolean' && typeof s.pending === 'boolean' && typeof s.phase === 'string'));
});

test('failed transport delivery stays unsynchronized and explicit Sync retries the retained canonical view without another chooser', async t => {
  const f = fixture(t); await f.controls.element.click(); f.failSend();
  const failed = await f.publish(); assert.equal(failed.deliveries[0].delivered, false);
  assert.equal(f.sender.getSnapshot().connected, true); assert.equal(f.sender.getSnapshot().worldSynced, false);
  assert.equal(f.sender.getSnapshot().pending, false); assert.equal(f.controls.element.disabled, false);
  assert.match(f.controls.element.textContent, /Sync display/); assert.doesNotMatch(f.controls.statusElement.textContent, /World synchronized/);
  const retry = f.controls.element.click(); await until(() => f.applications.length === 1, 'retry application');
  assert.equal(f.chooserCalls(), 1); f.apply(0); await retry;
  assert.equal(f.sender.getSnapshot().worldSynced, true); assert.match(f.controls.statusElement.textContent, /World synchronized/);
});

test('remote loss during publication rejects the delivery, stops hand control and rebinds cached state only after explicit reconnect', async t => {
  const f = fixture(t); await f.controls.element.click(); await f.controls.handsElement.click();
  const publication = f.publish(); await until(() => f.applications.length === 1, 'pending application');
  const first = f.allSessions[0]; await first.remoteEnd();
  assert.equal((await publication).deliveries[0].delivered, false);
  assert.deepEqual(f.hands, [true, false]); assert.equal(f.sender.getSnapshot().connected, false);
  assert.equal(f.controls.handsElement.disabled, true); assert.equal(f.controls.backElement.disabled, true);
  assert.equal(f.controls.stopElement.disabled, true); assert.equal(f.controls.element.disabled, false);
  assert.match(f.controls.statusElement.textContent, /not connected/); assert.equal(first.listenerCount(), 0);
  const retry = f.controls.element.click(); await until(() => f.applications.length === 2, 'reconnected application');
  assert.equal(f.chooserCalls(), 2); f.apply(0); await tick();
  assert.equal(f.sender.getSnapshot().worldSynced, false, 'old disposed receiver cannot synchronize the new session');
  f.apply(1); await retry; assert.equal(f.sender.getSnapshot().worldSynced, true);
});

test('Stop while canonical activation awaits renderer application cannot be undone by its late receipt', async t => {
  const f = fixture(t); await f.publish();
  const activation = f.controls.element.click(); await until(() => f.applications.length === 1, 'activation pending application');
  await f.controls.stopElement.click(); f.apply(0); await activation; await tick();
  assert.equal(f.closeCalls(), 1); assert.equal(f.sender.getSnapshot().connected, false);
  assert.equal(f.publisher.status(f.sender.id).connected, false); assert.equal(f.publisher.status(f.sender.id).lastDigest, null);
  assert.equal(f.controls.element.disabled, false); assert.equal(f.controls.stopElement.disabled, true);
  assert.match(f.controls.statusElement.textContent, /not connected/); assert.equal(f.replies.length, 0);
});


test('destroyed controls fence a cached activation queued behind another endpoint before any Cast send', async t => {
  const f = fixture(t, { heldOther: true });
  const publication = f.publish(); await f.otherReached;
  let settled = false;
  const activation = f.controls.element.click().finally(() => { settled = true; });
  await until(() => f.sender.getSnapshot().connected, 'connected activation'); await tick();
  assert.equal(f.sent.length, 0, 'activation is queued behind the held publication');
  f.controls.destroy(); f.releaseOther(); await publication;
  await until(() => settled || f.sent.length > 0, 'disposed activation completion');
  assert.equal(f.sent.length, 0, 'disposed controls must not deliver a new cached world');
  await activation;
  assert.equal(f.sender.getSnapshot().connected, false);
  assert.equal(f.publisher.status(f.sender.id).connected, false);
});


test('destroy during an outstanding application ACK settles activation without waiting for the renderer gate', async t => {
  const f = fixture(t); await f.publish();
  let settled = false;
  const activation = f.controls.element.click().finally(() => { settled = true; });
  await until(() => f.applications.length === 1, 'pending renderer ACK');
  f.controls.destroy();
  await until(() => settled, 'destroy settles activation without renderer ACK');
  await activation;
  assert.equal(f.sender.getSnapshot().connected, false); assert.equal(f.sender.getSnapshot().pending, false);
  assert.equal(f.publisher.status(f.sender.id).connected, false); assert.equal(f.publisher.status(f.sender.id).lastDigest, null);
  f.apply(0); await tick(); assert.equal(f.replies.length, 0, 'disposed receiver cannot send a late applied receipt');
});

test('destroy after completed activation preserves the established session for the existing runtime handoff owner', async t => {
  const f = fixture(t); await f.publish();
  const activation = f.controls.element.click(); await until(() => f.applications.length === 1, 'complete activation');
  f.apply(0); await activation;
  assert.equal(f.sender.getSnapshot().worldSynced, true);
  const sent = f.sent.length;
  f.controls.destroy(); await tick();
  assert.equal(f.sender.getSnapshot().connected, true); assert.equal(f.sender.getSnapshot().worldSynced, true);
  assert.equal(f.publisher.status(f.sender.id).connected, true); assert.equal(f.closeCalls(), 0);
  assert.equal(f.sent.length, sent); assert.equal(f.controls.element.parent, null);
});
