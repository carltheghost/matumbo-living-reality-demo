import test from "node:test";
import assert from "node:assert/strict";
import { createPresentationApiSenderAdapter, mountOneTapPresentationControl } from "../src/presentation/platform-endpoint-adapters.js";

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function events() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { const set = listeners.get(type) ?? new Set(); set.add(fn); listeners.set(type, set); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    emit(type, event = {}) { return Promise.all([...(listeners.get(type) ?? [])].map(fn => fn(event))); },
  };
}
function documentFixture() {
  const doc = { createElement(tag) {
    const attributes = new Map();
    return { ...events(), ownerDocument: doc, tagName: tag.toUpperCase(), children: [], disabled: false,
      textContent: "", value: "", parent: null,
      setAttribute(key, value) { attributes.set(key, String(value)); },
      getAttribute(key) { return attributes.get(key) ?? null; },
      append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter(value => value !== this); this.parent = null; },
      click() { assert.equal(this.disabled, false, this.textContent + " should be operable"); return this.emit("click", { target: this }); },
    };
  } };
  return { doc, container: doc.createElement("div") };
}
function connection(id = "display-session") {
  return { ...events(), id, state: "connected", sent: [], ends: 0,
    send(payload) { this.sent.push(JSON.parse(payload)); },
    terminate() { this.ends++; this.state = "terminated"; this.emit("terminate"); },
    close() { this.state = "closed"; return this.emit("close"); },
  };
}
function senderFixture(start, options = {}) {
  let calls = 0;
  class PresentationRequest { start() { calls++; return start(); } }
  const adapter = createPresentationApiSenderAdapter({ url: "https://matumbo.example/presentation-receiver.html",
    PresentationRequestRoot: PresentationRequest, acknowledgementTimeoutMs: 500, ...options });
  return { adapter, calls: () => calls };
}
function mount(t, adapter, options = {}) {
  const { container } = documentFixture();
  const controls = mountOneTapPresentationControl({ container, presentationAdapter: adapter, ...options });
  t.after(async () => { controls.destroy(); await adapter.disconnect(); });
  return { controls, container };
}

test("inline Present retries after canceled discovery and does not claim world synchronization on transport connection", async t => {
  let attempt = 0; const conn = connection();
  const f = senderFixture(() => ++attempt === 1 ? Promise.reject(new Error("canceled")) : Promise.resolve(conn));
  const { controls } = mount(t, f.adapter);
  await controls.element.click();
  assert.equal(controls.element.disabled, false);
  assert.equal(controls.stopElement.disabled, true);
  await controls.element.click();
  assert.equal(f.calls(), 2);
  assert.equal(f.adapter.getSnapshot().connected, true);
  assert.equal(f.adapter.getSnapshot().worldSynced, false);
  assert.doesNotMatch(controls.statusElement.textContent, /World synchronized/);
  assert.equal(controls.stopElement.disabled, false);
});

test("Stop remains usable during discovery, closes a late connection and restores explicit Present", async t => {
  const choice = deferred(), late = connection();
  const f = senderFixture(() => choice.promise);
  let connectedCallback = 0;
  const { controls } = mount(t, f.adapter, { onConnected: async () => { connectedCallback++; } });
  const starting = controls.element.click();
  assert.equal(controls.stopElement.disabled, false);
  await controls.stopElement.click();
  choice.resolve(late); await starting; await tick();
  assert.equal(late.ends, 1);
  assert.equal(connectedCallback, 0);
  assert.equal(f.adapter.getSnapshot().connected, false);
  assert.equal(f.adapter.getSnapshot().pending, false);
  assert.equal(controls.element.disabled, false, "late picker cleanup must refresh the controls after pending clears");
  assert.equal(controls.stopElement.disabled, true);
});

test("async display loss updates inline controls and stops hand control without starting a camera", async t => {
  const conn = connection(), f = senderFixture(async () => conn), hands = [];
  let backs = 0;
  const { controls } = mount(t, f.adapter, {
    onControlHands: active => { hands.push(active); return active; }, onBack: async () => { backs++; },
  });
  assert.deepEqual(hands, []);
  await controls.element.click();
  await controls.handsElement.click(); await controls.backElement.click();
  assert.deepEqual(hands, [true]); assert.equal(backs, 1);
  await conn.close();
  assert.deepEqual(hands, [true, false]);
  assert.equal(controls.handsElement.disabled, true);
  assert.equal(controls.backElement.disabled, true);
  assert.equal(controls.stopElement.disabled, true);
  assert.equal(controls.element.disabled, false);
  assert.match(controls.statusElement.textContent, /not connected/i);
});

test("a denied route never opens a second platform chooser; changing routes requires an explicit selection", async t => {
  const conn = connection(), presentation = senderFixture(async () => conn);
  let castCalls = 0;
  const cast = { connect: async () => { castCalls++; throw new Error("canceled"); },
    getSnapshot: () => ({ connected: false }), disconnect: async () => {} };
  const { controls } = mount(t, presentation.adapter, { castAdapter: cast });
  assert.ok(controls.selectorElement);
  await controls.element.click();
  assert.equal(castCalls, 1); assert.equal(presentation.calls(), 0);
  assert.equal(controls.selectorElement.disabled, false);
  controls.selectorElement.value = "presentation"; await controls.selectorElement.emit("change");
  await controls.element.click();
  assert.equal(castCalls, 1); assert.equal(presentation.calls(), 1);
});

test("inline status announces synchronization only after the exact outstanding application ACK", async t => {
  const conn = connection(), f = senderFixture(async () => conn);
  const { controls } = mount(t, f.adapter, { onConnected: async (_path, adapter) => {
    const snapshot = await adapter.bindSnapshot({ presenterId: "phone-owner", viewRevision: 7,
      contentDigest: "digest:canonical-7", viewContext: { presenterId: "phone-owner" } });
    await adapter.publishSnapshot(snapshot);
  } });
  const presenting = controls.element.click();
  for (let i = 0; !conn.sent.length && i < 10; i++) await tick();
  assert.equal(conn.sent.length, 1);
  assert.doesNotMatch(controls.statusElement.textContent, /World synchronized/);
  const sent = conn.sent[0];
  await conn.emit("message", { data: JSON.stringify({ type: "matumbo:presentation-applied", sessionId: sent.sessionId,
    receiverId: sent.receiverId, presenterId: sent.presenterId, viewRevision: sent.viewRevision, contentDigest: sent.contentDigest }) });
  await presenting;
  assert.match(controls.statusElement.textContent, /World synchronized/);
  assert.equal(controls.stopElement.disabled, false);
});

test("destroy removes inline controls and status observers so late transport events do not update the UI", async t => {
  const conn = connection(), f = senderFixture(async () => conn), reports = [];
  const { controls, container } = mount(t, f.adapter, { onStatus: status => reports.push(status) });
  await controls.element.click();
  controls.destroy(); const reportCount = reports.length;
  assert.equal(container.children.length, 0);
  await conn.close();
  assert.equal(reports.length, reportCount);
});
