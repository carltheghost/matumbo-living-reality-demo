import test from "node:test";
import assert from "node:assert/strict";
import {
  createQrRelayTransport,
  parseQrRelayPairingFragment,
} from "../src/render/qr-relay-transport.js";

const world = { worldId: "world-qr", worldVersion: "v1" };
const presenterId = "phone-1";
const cryptoRoot = { getRandomValues(bytes) { bytes.fill(7); return bytes; } };

class FakeWebSocket {
  static instances = [];
  constructor(url) {
    this.url = url; this.readyState = 0; this.sent = []; this.listeners = new Map();
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type, fn) { this.listeners.set(type, fn); }
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close() { this.readyState = 3; this.listeners.get("close")?.(); }
  open() { this.readyState = 1; this.listeners.get("open")?.(); }
  receive(message) { this.listeners.get("message")?.({ data: JSON.stringify(message) }); }
}
const turnOn = async (transport) => {
  const pending = transport.createRoom();
  const socket = FakeWebSocket.instances.at(-1);
  socket.open();
  await pending;
  return socket;
};

test("QR relay requires WSS and an HTTPS receiver page", () => {
  assert.throws(() => createQrRelayTransport({
    relayUrl: "ws://relay.example", WebSocketRoot: FakeWebSocket,
    world, presenterId, receiverPageUrl: "https://lens.example/tv",
    cryptoRoot,
  }), /WSS/);
  assert.throws(() => createQrRelayTransport({
    relayUrl: "wss://relay.example", WebSocketRoot: FakeWebSocket,
    world, presenterId, receiverPageUrl: "http://lens.example/tv",
    cryptoRoot,
  }), /HTTPS/);
});

test("QR pairing data is parsed from URL fragment and requires all fields", () => {
  const parsed = parseQrRelayPairingFragment("#relay=wss%3A%2F%2Frelay.example&room=room-1&cap=one-time&world=world-qr&version=v1");
  assert.deepEqual(parsed, {
    relayUrl: "wss://relay.example", room: "room-1", capability: "one-time",
    worldId: "world-qr", worldVersion: "v1",
  });
  assert.throws(() => parseQrRelayPairingFragment("#room=missing"), /incomplete/);
});

test("phone creates a short-lived room and QR URL keeps capability in fragment", async () => {
  FakeWebSocket.instances = [];
  const pairing = [];
  const transport = createQrRelayTransport({
    relayUrl: "wss://relay.example/room", WebSocketRoot: FakeWebSocket,
    world, presenterId, receiverPageUrl: "https://lens.example/tv",
    cryptoRoot, now: () => 1_000, onPairing: (value) => pairing.push(value),
  });
  const socket = await turnOn(transport);
  assert.equal(socket.url, "wss://relay.example/room");
  assert.equal(socket.sent[0].type, "room.create");
  socket.receive({
    protocol: "matumbo.cast.transport", protocolVersion: 1, type: "room.created",
    roomId: "room-1", senderCapability: "sender-secret", receiverCapability: "receiver-once",
    expiresAt: new Date(50_000).toISOString(),
  });
  assert.equal(pairing.length, 1);
  const url = new URL(pairing[0].joinUrl);
  assert.equal(url.search, "");
  const params = new URLSearchParams(url.hash.slice(1));
  assert.equal(params.get("cap"), "receiver-once");
  assert.equal(params.get("world"), world.worldId);
  assert.equal(params.get("version"), world.worldVersion);
  assert.equal(pairing[0].expiresAt, new Date(50_000).toISOString());
  transport.destroy();
});

test("sender publishes pinned world snapshot and monotonic updates only after receiver joins", async () => {
  FakeWebSocket.instances = [];
  const transport = createQrRelayTransport({
    relayUrl: "wss://relay.example", WebSocketRoot: FakeWebSocket,
    world, presenterId, receiverPageUrl: "https://lens.example/tv",
    cryptoRoot, now: () => 1_000,
  });
  const socket = await turnOn(transport);
  socket.receive({
    protocol: "matumbo.cast.transport", protocolVersion: 1, type: "room.created",
    roomId: "room-2", senderCapability: "sender-cap", receiverCapability: "receiver-cap",
    expiresAt: new Date(50_000).toISOString(),
  });
  socket.receive({ protocol: "matumbo.cast.transport", protocolVersion: 1, type: "receiver.joined", roomId: "room-2" });
  const view = {
    world, presenterId, cameraAuthority: "presenter", cameraMode: "follow-presenter",
    viewRevision: 1, selectedObjectId: "object-1",
  };
  assert.equal(await transport.publishView(view), true);
  assert.equal(socket.sent.at(-1).type, "world.snapshot");
  assert.equal(socket.sent.at(-1).world.worldId, world.worldId);
  assert.equal(await transport.publishView({ ...view, viewRevision: 2, selectedObjectId: "object-2" }), true);
  assert.equal(socket.sent.at(-1).type, "world.update");
  assert.equal(await transport.publishView({ ...view, viewRevision: 2 }), false);
  await assert.rejects(transport.publishView({ ...view, viewRevision: 1 }), /Stale/);
  transport.destroy();
});

test("receiver joins only the pinned room and delivers bounded monotonic snapshots", async () => {
  FakeWebSocket.instances = [];
  const views = [];
  const transport = createQrRelayTransport({
    relayUrl: "wss://relay.example", WebSocketRoot: FakeWebSocket,
    world, presenterId, receiverPageUrl: "https://lens.example/tv",
    cryptoRoot, onView: (view) => views.push(view),
  });
  const pending = transport.joinRoom({
    room: "room-3", capability: "one-time-receiver", worldId: world.worldId, worldVersion: world.worldVersion,
  });
  const socket = FakeWebSocket.instances.at(-1);
  socket.open(); await pending;
  assert.equal(socket.sent[0].type, "room.join");
  socket.receive({ protocol: "matumbo.cast.transport", protocolVersion: 1, type: "room.joined", roomId: "room-3", presenterId });
  socket.receive({
    protocol: "matumbo.cast.transport", protocolVersion: 1, type: "world.snapshot",
    roomId: "room-3", world, presenterId, cameraAuthority: "presenter",
    cameraMode: "follow-presenter", viewRevision: 1, selectedObjectId: "object-1",
    expiresAt: Date.now() + 10_000,
  });
  assert.equal(views.length, 1);
  assert.equal(views[0].selectedObjectId, "object-1");
  socket.receive({
    protocol: "matumbo.cast.transport", protocolVersion: 1, type: "world.update",
    roomId: "other-room", world, presenterId, cameraAuthority: "presenter",
    cameraMode: "follow-presenter", viewRevision: 2, selectedObjectId: "object-2",
    expiresAt: Date.now() + 10_000,
  });
  assert.equal(views.length, 1);
  transport.destroy();
});

test("QR relay source is outbound-only and contains no PC listener, discovery daemon or Tailscale route", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../src/render/qr-relay-transport.js", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
  assert.doesNotMatch(source, /createServer\s*\(|\.listen\s*\(|WebSocketServer|node-ssdp|multicast-dns|bonjour|Tailscale|tailnet|docker\.sock|DOCKER_HOST/i);
  assert.match(source, /new WebSocketRoot\(relay\.href\)/);
});
