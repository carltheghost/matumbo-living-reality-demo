import test from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleCastSenderAdapter, createQrRelayEndpointAdapter, mountOneTapPresentationControl } from '../src/presentation/platform-endpoint-adapters.js';
import { createMultiEndpointObjectSpacePublisher } from '../src/presentation/object-space-presentation.js';
import { projectObjectInformation } from '../src/render/object-space-information.js';

// Real endpoint adapters, publisher and controls; deterministic platform/relay
// and DOM fixtures only. This does not establish physical casting or a hosted relay.
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function waitForClose(signal) {
  let timer;
  try { await Promise.race([signal, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('late cleanup was not invoked')), 500); })]); }
  finally { clearTimeout(timer); }
}
function elementFixture() {
  const doc = { createElement(tag) {
    const listeners = new Map(), attributes = new Map();
    return { ownerDocument: doc, tagName: tag.toUpperCase(), children: [], disabled: false, textContent: '', value: '', parent: null,
      addEventListener(type, fn) { const values = listeners.get(type) ?? []; values.push(fn); listeners.set(type, values); },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; },
      emit(type) { return Promise.all((listeners.get(type) ?? []).map(fn => fn({ target: this }))); },
      click() { assert.equal(this.disabled, false, this.textContent + ' must be operable'); return this.emit('click'); },
    };
  } };
  return doc.createElement('div');
}

function endpointFixture(kind, { heldConnect = false, heldClose = false, failFirstClose = false } = {}) {
  const connectGate = deferred(), closeGate = deferred(), reachedClose = deferred();
  if (!heldConnect) connectGate.resolve();
  if (!heldClose) closeGate.resolve();
  const sent = [], castMessages = new Set(), castEvents = new Set();
  const castStates = {NO_SESSION:'NO_SESSION',SESSION_STARTING:'SESSION_STARTING',SESSION_STARTED:'SESSION_STARTED',SESSION_START_FAILED:'SESSION_START_FAILED',SESSION_ENDING:'SESSION_ENDING',SESSION_ENDED:'SESSION_ENDED',SESSION_RESUMED:'SESSION_RESUMED'};
  let current = null, connectCalls = 0, physicalConnected = false, closeCalls = 0, closed = 0;
  const emitCastState = () => { for (const listener of [...castEvents]) listener({ session: current, sessionState: physicalConnected ? castStates.SESSION_STARTED : castStates.NO_SESSION }); };
  const sessionId = kind + ':fixture-session', receiverId = kind === 'cast' ? 'cast-receiver' : 'qr-browser-receiver';
  async function closeSession() {
    if (!physicalConnected) return;
    closeCalls++; reachedClose.resolve();
    if (failFirstClose && closeCalls === 1) throw new Error('fixture platform refused close');
    await closeGate.promise; physicalConnected = false; current = null; closed++; emitCastState();
  }
  const session = {
    getSessionId: () => sessionId,
    getSessionState: () => physicalConnected ? castStates.SESSION_STARTED : castStates.SESSION_ENDED,
    addMessageListener(_namespace, listener) { castMessages.add(listener); },
    removeMessageListener(_namespace, listener) { castMessages.delete(listener); },
    endSession: closeSession,
    async sendMessage(namespace, payload) {
      const snapshot = payload.snapshot; sent.push(snapshot);
      queueMicrotask(() => { if (physicalConnected && current === session) for (const listener of [...castMessages]) listener(namespace, JSON.stringify({
        type: 'matumbo:presentation-applied', sessionId: snapshot.sessionId, receiverId: snapshot.receiverId,
        presenterId: snapshot.presenterId, viewRevision: snapshot.viewRevision, contentDigest: snapshot.contentDigest,
      })); });
    },
    async bind(snapshot) { return { ...snapshot, sessionId, receiverId,
      viewContext: { ...snapshot.viewContext, sessionId, receiverId } }; },
    async verifyBinding(snapshot) { return physicalConnected && snapshot.sessionId === sessionId && snapshot.receiverId === receiverId; },
    close: closeSession,
  };
  let adapter;
  if (kind === 'cast') {
    const context = { setOptions() {}, getCurrentSession: () => current,
      getSessionState: () => physicalConnected ? castStates.SESSION_STARTED : castStates.NO_SESSION,
      addEventListener(_type, listener) { castEvents.add(listener); },
      removeEventListener(_type, listener) { castEvents.delete(listener); },
      async requestSession() { connectCalls++; await connectGate.promise; current = session; physicalConnected = true; emitCastState(); },
      endCurrentSession: closeSession };
    adapter = createGoogleCastSenderAdapter({ applicationId: 'fixture-registered-id',
      castRoot: { framework: { CastContext: { getInstance: () => context }, AutoJoinPolicy: { ORIGIN_SCOPED: 'origin' },
        CastContextEventType: { SESSION_STATE_CHANGED: 'SESSION_STATE_CHANGED' }, SessionState: castStates } } });
  } else {
    const ticket = 'fixture-only-private-pairing-ticket';
    const relayClient = {
      async createOneTimePairing() { connectCalls++; return { ticket, qrUrl: 'https://relay.example/pair/fixture' }; },
      async connectWithOneTimeTicket(value) { assert.equal(value, ticket); await connectGate.promise; physicalConnected = true; return session; },
      async publishSnapshot(actualSession, snapshot) { assert.equal(actualSession, session); sent.push(snapshot); },
      async publishUpdate(actualSession, snapshot) { assert.equal(actualSession, session); sent.push(snapshot); },
    };
    adapter = createQrRelayEndpointAdapter({ relayClient });
  }
  return { adapter, sent, connectGate, closeGate, reachedClose, connected: () => physicalConnected,
    connectCalls: () => connectCalls, closed: () => closed, closeCalls: () => closeCalls };
}

async function mount(t, kind, f, options = {}) {
  const reports = [], handChanges = []; let otherConnects = 0, backs = 0;
  const other = { id: 'other-route', async connect() { otherConnects++; }, async disconnect() {}, getSnapshot: () => ({ connected: false }) };
  const routes = kind === 'cast' ? { castAdapter: f.adapter, qrAdapter: other } : { presentationAdapter: other, qrAdapter: f.adapter };
  const controls = mountOneTapPresentationControl({ container: elementFixture(), ...routes,
    onStatus: event => reports.push(event), onControlHands: value => { handChanges.push(value); return value; }, onBack: async () => { backs++; }, ...options });
  const routeName = kind === 'cast' ? 'cast' : 'qr-relay';
  if (controls.selectorElement.value !== routeName) { controls.selectorElement.value = routeName; await controls.selectorElement.emit('change'); }
  t.after(async () => { controls.destroy(); f.connectGate.resolve(); f.closeGate.resolve(); await tick(); await f.adapter.disconnect().catch(() => {}); });
  return { controls, reports, handChanges, backs: () => backs, otherConnects: () => otherConnects, routeName };
}

function canonicalPublication(adapter) {
  const objectId = 'object:relay-review', worldVersion = 'relay-review-v1';
  const record = { id: objectId, identity: { objectId }, revision: { aggregate: 1 },
    information: { evidence: { sixLenses: { writers: { status: 'verified', value: 'Canonical fixture source' } } } } };
  const projection = projectObjectInformation(record);
  const interior = { objectId, regionId: 'object:information', content: projection.evidenceStates.map(item => ({
    contentId: item.id, kind: item.kind, label: item.label, value: item.value, sourcePath: item.sourcePath,
    sourceRevision: item.sourceRevision, ownerObjectId: objectId, present: item.present,
  })) };
  const view = { schema: 'matumbo.view-context/v1', worldId: 'relay-review-world', worldVersion,
    sessionId: 'phone-session', presenterId: 'phone', receiverId: 'phone', cameraAuthority: 'phone', cameraMode: 'presenter',
    viewRevision: 1, selectedObjectId: objectId,
    camera: { position: { x: 0, y: 1, z: 5 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 0, z: 0 } } };
  const publisher = createMultiEndpointObjectSpacePublisher({ getViewContext: () => view,
    getObjectIndex: () => ({ worldVersion, objectIds: [objectId] }), endpoints: [adapter] });
  return { publisher, interior, projection };
}

test('explicit QR controls activate the real publisher without a second pairing and expose no pairing material', async t => {
  const f = endpointFixture('qr'), { publisher, interior, projection } = canonicalPublication(f.adapter);
  const cached = await publisher.publish(interior, projection.objectSpace);
  assert.equal(cached.deliveries[0].delivered, false); assert.equal(f.connectCalls(), 0);
  const { controls, reports } = await mount(t, 'qr', f, {
    onConnected: (_path, adapter) => publisher.reconnect(adapter.id, { alreadyConnected: true }),
    onDisconnected: (_path, adapter) => publisher.disconnect(adapter.id),
  });
  await controls.element.click();
  assert.equal(f.connectCalls(), 1); assert.equal(f.sent.length, 1, 'already-connected QR route must deliver its retained canonical snapshot');
  assert.equal(publisher.status(f.adapter.id).connected, true);
  assert.equal(f.sent[0].contentDigest, cached.snapshot.contentDigest);
  assert.deepEqual(f.adapter.getSnapshot(), { connected: true }); assert.equal(Object.isFrozen(f.adapter.getSnapshot()), true);
  assert.doesNotMatch(JSON.stringify({ snapshot: f.adapter.getSnapshot(), reports }), /fixture-only-private-pairing-ticket|qrUrl|ticket/);
  await controls.stopElement.click();
  assert.deepEqual(f.adapter.getSnapshot(), { connected: false }); assert.equal(publisher.status(f.adapter.id).connected, false);
  assert.equal(f.closed(), 1);
});

for (const kind of ['cast', 'qr']) {
  test(`${kind}: Stop during pending connect fences routes and closes the late connection before explicit retry`, async t => {
    const f = endpointFixture(kind, { heldConnect: true }); let activated = 0;
    const { controls, routeName, otherConnects } = await mount(t, kind, f, { onConnected: async () => { activated++; } });
    const connecting = controls.element.click(); await tick();
    assert.equal(f.connectCalls(), 1);
    await controls.stopElement.click();
    assert.equal(controls.element.disabled, true, 'retain the pending attempt after Stop');
    assert.equal(controls.selectorElement.disabled, true); assert.equal(controls.handsElement.disabled, true); assert.equal(controls.backElement.disabled, true);
    assert.match(controls.statusElement.textContent, /cancel|waiting|stopping/i);
    await controls.element.emit('click');
    controls.selectorElement.value = routeName === 'cast' ? 'qr-relay' : 'presentation'; await controls.selectorElement.emit('change');
    assert.equal(controls.selectorElement.value, routeName); assert.equal(f.connectCalls(), 1); assert.equal(otherConnects(), 0);
    f.connectGate.resolve(); await connecting;
    assert.equal(f.connected(), false); assert.equal(f.closed(), 1); assert.equal(activated, 0);
    assert.equal(controls.element.disabled, false); assert.equal(controls.selectorElement.disabled, false);
    assert.equal(controls.stopElement.disabled, true);
    await controls.element.click();
    assert.equal(f.connectCalls(), 2); assert.equal(activated, 1); assert.equal(f.connected(), true);
  });

  test(`${kind}: no reentry while stale connection cleanup itself is pending`, async t => {
    const f = endpointFixture(kind, { heldConnect: true, heldClose: true });
    const { controls, routeName } = await mount(t, kind, f);
    const connecting = controls.element.click(); await tick(); await controls.stopElement.click();
    f.connectGate.resolve();
    await waitForClose(f.reachedClose.promise);
    assert.equal(f.connected(), true, 'physical fixture session is still waiting for close');
    assert.equal(controls.element.disabled, true); assert.equal(controls.selectorElement.disabled, true);
    assert.equal(controls.handsElement.disabled, true); assert.equal(controls.backElement.disabled, true);
    await controls.element.emit('click');
    controls.selectorElement.value = routeName === 'cast' ? 'qr-relay' : 'presentation'; await controls.selectorElement.emit('change');
    assert.equal(controls.selectorElement.value, routeName); assert.equal(f.connectCalls(), 1);
    f.closeGate.resolve(); await connecting;
    assert.equal(f.connected(), false); assert.equal(controls.element.disabled, false);
    await controls.element.click(); assert.equal(f.connectCalls(), 2); assert.equal(f.connected(), true);
  });
}

test('Stop keeps queued activation fenced until onConnected settles and never invokes another chooser', async t => {
  const f = endpointFixture('cast'), activation = deferred(), entered = deferred();
  const { controls } = await mount(t, 'cast', f, { onConnected: async () => { entered.resolve(); await activation.promise; } });
  const connecting = controls.element.click(); await entered.promise;
  await controls.stopElement.click();
  assert.equal(controls.element.disabled, true); await controls.element.emit('click'); assert.equal(f.connectCalls(), 1);
  activation.resolve(); await connecting;
  assert.equal(f.connected(), false); assert.equal(controls.element.disabled, false); assert.equal(f.connectCalls(), 1);
});

test('destroyed controls clean up a late generic connection without reporting activation or retaining UI nodes', async t => {
  const f = endpointFixture('qr', { heldConnect: true }); let activated = 0;
  const { controls, reports } = await mount(t, 'qr', f, { onConnected: async () => { activated++; } });
  const connecting = controls.element.click(); await tick();
  controls.destroy(); const reportCount = reports.length;
  f.connectGate.resolve(); await connecting;
  assert.equal(f.connected(), false); assert.equal(f.closed(), 1); assert.equal(activated, 0);
  assert.equal(reports.length, reportCount); assert.equal(controls.element.parent, null);
});

test('failed generic close retains a truthful stop-unconfirmed guard until explicit Stop retry succeeds', async t => {
  const f = endpointFixture('cast', { failFirstClose: true });
  const { controls, handChanges, backs, routeName } = await mount(t, 'cast', f);
  await controls.element.click(); await controls.handsElement.click();
  await controls.stopElement.click();
  assert.equal(f.adapter.getSnapshot().connected, false, 'Cast drops its local flag before the platform close finishes');
  assert.equal(f.connected(), true, 'platform fixture still owns the display after the failed close');
  assert.equal(controls.element.disabled, true); assert.equal(controls.selectorElement.disabled, true);
  assert.equal(controls.handsElement.disabled, true); assert.equal(controls.backElement.disabled, true);
  assert.equal(controls.stopElement.disabled, false, 'explicit Stop retry remains available');
  assert.match(controls.statusElement.textContent, /stop.*unconfirmed|could not.*stop/i);
  await controls.element.emit('click'); await controls.handsElement.emit('click'); await controls.backElement.emit('click');
  controls.selectorElement.value = 'qr-relay'; await controls.selectorElement.emit('change');
  assert.equal(controls.selectorElement.value, routeName); assert.equal(f.connectCalls(), 1);
  assert.deepEqual(handChanges, [true, false]); assert.equal(backs(), 0);
  await controls.stopElement.click();
  assert.equal(f.connected(), false); assert.equal(controls.element.disabled, false); assert.equal(controls.selectorElement.disabled, false);
  assert.equal(controls.stopElement.disabled, true); assert.match(controls.statusElement.textContent, /not connected/i);
});
