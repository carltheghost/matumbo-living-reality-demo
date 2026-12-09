import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(process.env.MATUMBO_TRACKING_BROWSER_SOURCE
  ?? new URL('./browser-tracking-lifecycle.mjs', import.meta.url), 'utf8');
const initializer = source.match(/await page\.addInitScript\(([\s\S]+?)\);\s*const snapshot=/)?.[1];
assert.ok(initializer, 'exercise the browser proof\'s actual capture instrumentation');

function install(nativeCapture) {
  const mediaDevices = { getUserMedia: nativeCapture };
  const window = {};
  runInNewContext(`(${initializer})()`, {
    navigator: { mediaDevices }, window, structuredClone, performance,
    document: { createElement() { throw Error('the proof must use the browser capture device, not a renderer canvas'); } },
  });
  return { mediaDevices, proof: window.__SYNTHETIC_TRACKING_PROOF__ };
}

class Track extends EventTarget {
  kind = 'video'; readyState = 'live'; muted = false; enabled = true; stops = 0;
  stop() { this.stops++; this.readyState = 'ended'; }
}

test('synthetic browser proof observes native capture only after an explicit request', async () => {
  const track = new Track(), stream = { getTracks: () => [track] }, calls = [];
  const { mediaDevices, proof } = install(function (constraints) {
    assert.equal(this, mediaDevices); calls.push(constraints); return Promise.resolve(stream);
  });
  assert.equal(calls.length, 0); assert.equal(proof.requests.length, 0); assert.equal(proof.streams.length, 0);
  const constraints = { audio: false, video: { facingMode: 'user', width: { ideal: 640 } } };
  assert.equal(await mediaDevices.getUserMedia(constraints), stream, 'the application receives the actual native stream');
  assert.equal(calls.length, 1); assert.equal(calls[0], constraints);
  assert.equal(proof.streams[0], stream); assert.deepEqual(proof.requests[0], constraints);
  proof.stop(); assert.equal(track.readyState, 'ended'); assert.equal(track.stops, 1);
});

test('native capture rejection is preserved and recorded without inventing a stream', async () => {
  const error = Object.assign(new Error('capture rejected'), { name: 'NotAllowedError' });
  const { mediaDevices, proof } = install(() => Promise.reject(error));
  await assert.rejects(mediaDevices.getUserMedia({ audio: false, video: true }), candidate => candidate === error);
  assert.equal(proof.requests.length, 1); assert.equal(proof.streams.length, 0);
  assert.equal(proof.events.at(-1).type, 'rejected'); assert.equal(proof.events.at(-1).name, 'NotAllowedError');
});

test('mute diagnostics observe the same track without modifying its availability', async () => {
  const track = new Track(), stream = { getTracks: () => [track] };
  const { mediaDevices, proof } = install(async () => stream);
  await mediaDevices.getUserMedia({ audio: false, video: true });
  track.muted = true; track.dispatchEvent(new Event('mute'));
  assert.equal(proof.events.at(-1).type, 'mute'); assert.equal(proof.events.at(-1).muted, true);
  assert.equal(track.muted, true); assert.equal(track.readyState, 'live');
  track.muted = false; track.dispatchEvent(new Event('unmute'));
  assert.equal(proof.events.at(-1).type, 'unmute'); assert.equal(proof.events.at(-1).muted, false);
  assert.equal(proof.streams[0], stream); assert.equal(track.stops, 0);
  proof.stop();
});
