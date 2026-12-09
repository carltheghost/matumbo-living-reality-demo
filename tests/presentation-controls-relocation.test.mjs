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


test("attaching controls to the existing panel keeps the same nodes, status observer and button listeners", async t => {
  const conn=connection(), f=senderFixture(async()=>conn);
  const {doc,container}=documentFixture(),target=doc.createElement("div");
  const hands=[];
  const controls=mountOneTapPresentationControl({container,presentationAdapter:f.adapter,
    onControlHands:active=>{hands.push(active);return active;},onBack:async()=>{}});
  t.after(async()=>{controls.destroy();await f.adapter.disconnect();});
  const originalNodes=[...container.children];
  assert.equal(f.calls(),0);
  assert.equal(controls.attachTo(target),true);
  assert.deepEqual(container.children,[]);
  assert.deepEqual(target.children,originalNodes);
  assert.equal(controls.attachTo(target),true);
  assert.deepEqual(target.children,originalNodes,"repeated readiness must not duplicate controls");
  await controls.element.click();
  assert.equal(f.calls(),1,"moving a control must not recreate or duplicate its listener");
  await controls.handsElement.click();assert.deepEqual(hands,[true]);
  await conn.close();
  assert.equal(controls.element.disabled,false);
  assert.equal(controls.stopElement.disabled,true);
  assert.deepEqual(hands,[true,false]);
  assert.match(controls.statusElement.textContent,/not connected/i);
  controls.destroy();assert.deepEqual(target.children,[]);
  assert.equal(controls.attachTo(container),false,"destroyed controls cannot be resurrected by a late ready event");
});

test("relocating during a pending chooser preserves Stop cancellation and late-connection cleanup", async t => {
  const choice=deferred(),late=connection(),f=senderFixture(()=>choice.promise);
  const {doc,container}=documentFixture(),target=doc.createElement("div");
  let connected=0;
  const controls=mountOneTapPresentationControl({container,presentationAdapter:f.adapter,
    onConnected:async()=>{connected++;}});
  t.after(async()=>{controls.destroy();await f.adapter.disconnect();});
  const originalStart=controls.element,originalStop=controls.stopElement;
  const starting=originalStart.click();
  assert.equal(originalStop.disabled,false);
  controls.attachTo(target);
  assert.equal(controls.element,originalStart);assert.equal(controls.stopElement,originalStop);
  await originalStop.click();choice.resolve(late);await starting;await tick();
  assert.equal(f.calls(),1);assert.equal(connected,0);assert.equal(late.ends,1);
  assert.equal(f.adapter.getSnapshot().connected,false);
  assert.equal(f.adapter.getSnapshot().pending,false);
  assert.equal(originalStart.disabled,false);assert.equal(originalStop.disabled,true);
});
