import test from "node:test";
import assert from "node:assert/strict";
import { createPresentationApiSenderAdapter, createPresentationApiReceiverAdapter } from "../src/presentation/platform-endpoint-adapters.js";

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function events() {
  const handlers = new Map();
  return {
    addEventListener(type, fn) { const values = handlers.get(type) ?? new Set(); values.add(fn); handlers.set(type, values); },
    removeEventListener(type, fn) { handlers.get(type)?.delete(fn); },
    emit(type, value = {}) { return Promise.all([...(handlers.get(type) ?? [])].map(fn => fn(value))); },
    listenerCount(type) { return handlers.get(type)?.size ?? 0; },
  };
}
function connection(id = "display-session", state = "connected") {
  const value = { ...events(), id, state, sent: [], ends: 0,
    send(payload) { this.sent.push(JSON.parse(payload)); },
    terminate() { this.ends++; this.state = "terminated"; this.emit("terminate"); },
    close() { this.state = "closed"; this.emit("close"); },
    transition(next, type) { this.state = next; return this.emit(type); },
  };
  return value;
}
function sender(start, options = {}) {
  let calls = 0;
  const statuses = [];
  class PresentationRequest { start() { calls++; return start(); } }
  return {
    adapter: createPresentationApiSenderAdapter({ url: "https://matumbo.example/presentation-receiver.html",
      PresentationRequestRoot: PresentationRequest, onStatus: value => statuses.push(value), ...options }),
    statuses, calls: () => calls,
  };
}
function snapshot(sessionId = "display-session", viewRevision = 1) {
  return { sessionId, receiverId: "presentation-projector", presenterId: "phone-owner", viewRevision,
    contentDigest: "sha256:fixture", viewContext: { sessionId, receiverId: "presentation-projector", presenterId: "phone-owner" } };
}
async function receiver(t, conn, options = {}) {
  const list = { ...events(), connections: [conn] }, accepted = [], statuses = [];
  const adapter = await createPresentationApiReceiverAdapter({
    navigatorRoot: { presentation: { receiver: { connectionList: Promise.resolve(list) } } },
    validateSnapshot: async value => value,
    onSnapshot: async value => { accepted.push(value); return { applied: true, viewRevision: value.viewRevision, contentDigest: value.contentDigest }; },
    onStatus: value => statuses.push(value), ...options,
  });
  t.after(() => adapter.destroy());
  return { adapter, list, accepted, statuses };
}

test("binding without an explicit display connection never opens the platform picker", async () => {
  const f = sender(async () => connection());
  await assert.rejects(f.adapter.bindSnapshot({ viewContext: {} }), /DISCONNECTED/);
  assert.equal(f.calls(), 0);
});

test("duplicate connect calls share the picker and wait for the platform connect event", async t => {
  const conn = connection("display-session", "connecting"), f = sender(async () => conn);
  t.after(() => f.adapter.disconnect());
  const first = f.adapter.connect();
  assert.equal(f.adapter.connect(), first);
  let settled = false; first.then(() => { settled = true; });
  await tick();
  assert.equal(f.calls(), 1);
  assert.equal(settled, false);
  assert.equal(f.adapter.getSnapshot().connected, false);
  await conn.transition("connected", "connect"); await first;
  assert.equal(f.adapter.getSnapshot().connected, true);
  assert.equal(conn.listenerCount("connect"), 0);
});

test("rejected picker clears pending state and explicit retry succeeds", async t => {
  let calls = 0; const conn = connection();
  const f = sender(() => ++calls === 1 ? Promise.reject(new Error("user canceled")) : Promise.resolve(conn));
  t.after(() => f.adapter.disconnect());
  await assert.rejects(f.adapter.connect(), /user canceled/);
  assert.equal(f.adapter.getSnapshot().pending, false);
  assert.equal(f.adapter.getSnapshot().sessionId, null);
  await f.adapter.connect();
  assert.equal(f.calls(), 2);
  assert.equal(f.adapter.getSnapshot().connected, true);
});

test("disconnect during the picker fences and terminates its late connection before a fresh explicit retry", async t => {
  const choice = deferred(), late = connection("late"), fresh = connection("fresh");
  let attempts = 0; const f = sender(() => ++attempts === 1 ? choice.promise : Promise.resolve(fresh));
  t.after(() => f.adapter.disconnect());
  const pending = f.adapter.connect();
  const rejected = assert.rejects(pending, /CANCELED/);
  await f.adapter.disconnect();
  assert.equal(f.adapter.getSnapshot().connected, false);
  choice.resolve(late); await rejected;
  assert.equal(late.ends, 1);
  assert.equal(f.adapter.getSnapshot().pending, false);
  await f.adapter.reconnect();
  assert.equal(f.adapter.getSnapshot().sessionId, "fresh");
});

test("a missing connect event times out and releases handshake and transport listeners", async () => {
  const conn = connection("display-session", "connecting");
  const f = sender(async () => conn, { connectTimeoutMs: 20 });
  await assert.rejects(f.adapter.connect(), /CONNECT_TIMEOUT/);
  assert.equal(conn.ends, 1);
  assert.equal(f.adapter.getSnapshot().connected, false);
  for (const type of ["connect", "close", "terminate", "message"]) assert.equal(conn.listenerCount(type), 0);
});

test("remote close clears binding and old connection events cannot reactivate or acknowledge the fresh session", async t => {
  const old = connection("old"), fresh = connection("fresh");
  let attempt = 0; const f = sender(async () => ++attempt === 1 ? old : fresh);
  t.after(() => f.adapter.disconnect());
  await f.adapter.connect(); await old.transition("closed", "close");
  assert.equal(f.adapter.getSnapshot().sessionId, null);
  assert.equal(old.listenerCount("message"), 0);
  await f.adapter.connect();
  await old.transition("connected", "connect");
  await old.emit("message", { data: JSON.stringify({ type: "matumbo:presentation-applied", ...snapshot("old") }) });
  assert.equal(f.adapter.getSnapshot().sessionId, "fresh");
  assert.equal(f.adapter.getSnapshot().worldSynced, false);
});

test("failed display termination blocks another picker until external recovery", async () => {
  const conn = connection(), f = sender(async () => conn);
  conn.terminate = () => { throw new Error("platform termination failed"); };
  await f.adapter.connect(); await f.adapter.disconnect();
  assert.equal(f.adapter.getSnapshot().stopUnconfirmed, true);
  await assert.rejects(f.adapter.connect(), /STOP_UNCONFIRMED/);
  assert.equal(f.calls(), 1);
});

test("cleanup failure discovered while reconnecting also blocks the new picker", async () => {
  const conn = connection(), f = sender(async () => conn);
  await f.adapter.connect();
  // A stale browser connection can change state before its close event is dispatched.
  conn.state = "closed";
  conn.terminate = () => { throw new Error("platform termination failed"); };
  await assert.rejects(f.adapter.reconnect(), /STOP_UNCONFIRMED/);
  assert.equal(f.calls(), 1);
});

test("receiver teardown fences a pending validation and removes availability/message listeners", async t => {
  const gate = deferred(), conn = connection(); let applied = 0;
  const f = await receiver(t, conn, { validateSnapshot: () => gate.promise, onSnapshot: () => { applied++; } });
  const delivery = conn.emit("message", { data: snapshot() }); await tick();
  f.adapter.destroy(); gate.resolve(snapshot()); await delivery;
  assert.equal(applied, 0);
  assert.equal(conn.sent.length, 0);
  assert.equal(conn.listenerCount("message"), 0);
  assert.equal(f.list.listenerCount("connectionavailable"), 0);
  const late = connection("late"); await f.list.emit("connectionavailable", { connection: late });
  assert.equal(late.listenerCount("message"), 0);
  assert.equal(f.adapter.getSnapshot().connectionCount, 0);
});

test("receiver serializes application receipts and cannot acknowledge a queued revision early", async t => {
  const gate = deferred(), conn = connection(), applied = [];
  const f = await receiver(t, conn, { onSnapshot: async value => {
    applied.push(value.viewRevision);
    if (value.viewRevision === 1) await gate.promise;
    return { applied: true, viewRevision: value.viewRevision, contentDigest: value.contentDigest };
  } });
  const first = conn.emit("message", { data: snapshot() });
  const second = conn.emit("message", { data: snapshot("display-session", 2) });
  await tick(); assert.deepEqual(applied, [1]); assert.equal(conn.sent.length, 0);
  gate.resolve(); await Promise.all([first, second]);
  assert.deepEqual(applied, [1, 2]);
  assert.deepEqual(conn.sent.map(value => value.viewRevision), [1, 2]);
  assert.equal(f.adapter.getSnapshot().sessionId, "display-session");
});

test("receiver teardown during application suppresses its receipt and drops queued updates", async t => {
  const gate = deferred(), conn = connection(), applied = [];
  const f = await receiver(t, conn, { onSnapshot: async value => {
    applied.push(value.viewRevision); await gate.promise;
    return { applied: true, viewRevision: value.viewRevision, contentDigest: value.contentDigest };
  } });
  const first = conn.emit("message", { data: snapshot() });
  const second = conn.emit("message", { data: snapshot("display-session", 2) });
  await tick(); f.adapter.destroy(); gate.resolve(); await Promise.all([first, second]);
  assert.deepEqual(applied, [1]); assert.equal(conn.sent.length, 0);
});

test("receiver pins the actual transport object even when another connection presents the same ID", async t => {
  const original = connection(), replacement = connection();
  const f = await receiver(t, original);
  await original.emit("message", { data: snapshot() });
  await f.list.emit("connectionavailable", { connection: replacement });
  await replacement.emit("message", { data: snapshot("display-session", 2) });
  assert.equal(f.accepted.length, 1);
  assert.equal(replacement.sent.length, 0);
  assert.ok(f.statuses.some(value => /REBIND/.test(value.reason ?? "")));
});
