import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createOwnerDocument } from './ui-owner-dom.mjs';
import { mountRealityCommandDeck } from '../src/render/reality-command-deck.js';
import { createCameraInput } from '../src/render/camera-input.js';
import { createGestureInput } from '../src/render/gesture-input.js';

const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const turn = () => new Promise(resolve => setImmediate(resolve));
function lifecycleEvent(type, persisted) { const event = new Event(type); Object.defineProperty(event, 'persisted', { value: persisted }); return event; }
function mainFixture({ failStop = false, presentationWait = null } = {}) {
  const window = new EventTarget(), calls = [], context = { window, Promise };
  context.addEventListener = window.addEventListener.bind(window);
  const owner = name => Object.fromEntries(['destroy', 'dispose', 'unmount', 'stop', 'close', 'disable', 'suspend'].map(method => [method, (...args) => {
    calls.push({ name, method, args });
    if (name === 'handsEyesControls' && method === 'stop' && failStop) throw Error('optional host cleanup failed');
    if (name === 'objectSpacePresentationBootstrap' && method === 'destroy') return presentationWait?.promise;
  }]));
  for (const name of ['handsEyesControls', 'realityVoiceTools', 'gestureLensConsole', 'youtubeSurface', 'cameraInput', 'gestureInput', 'mediaPreview', 'immersiveSession',
    'mascotHandle', 'originalSealViewer', 'originalSealRuntime', 'webAiConsole', 'roomSpaces', 'lunaCompanionConsole', 'creatorStudioTools', 'creatorEconomyTools',
    'tokenOwnerTools', 'tokenActivityTools', 'economicOwnerLinks', 'economicRuntime', 'objectSpacePresentationBootstrap', 'objectSpaceRuntime', 'worldMovement', 'personStudio', 'realityAssembly',
    'cityJourney', 'persistentUserBlocks', 'blockWorld']) context[name] = owner(name);
  context.realityVoiceTools.dictation = owner('dictation'); context.realityVoiceTools.localVoiceNotes = owner('localVoiceNotes');
  window.__TUMBO_HAND_LENS__ = owner('handLens'); window.__TUMBO_FREEZE_GUARD__ = owner('freezeGuard');
  const roots = new Map([...main.matchAll(/delete window\.(\w+);/g)].map(([, key]) => [key, { id: key }]));
  for (const [key, value] of roots) window[key] = value;
  const start = main.lastIndexOf("addEventListener('pagehide'");
  const end = main.indexOf("addEventListener('resize'", start);
  assert.ok(start > 0 && end > start, 'execute the actual production pagehide registration');
  runInNewContext(main.slice(start, end), context);
  return { window, calls, roots, context, hide: persisted => window.dispatchEvent(lifecycleEvent('pagehide', persisted)) };
}

test('production cached pagehide retains every mounted owner and stops capture even if one optional host rejects cleanup', async () => {
  const fixture = mainFixture({ failStop: true });
  fixture.hide(true);
  const result = await fixture.window.__TUMBO_PAGE_SUSPENSION__;
  assert.equal(typeof fixture.window.__TUMBO_PAGE_TEARDOWN__, 'undefined', 'a BFCache entry cannot run final teardown');
  assert.equal(fixture.calls.some(call => ['destroy', 'dispose', 'unmount'].includes(call.method)), false);
  for (const [key, value] of fixture.roots) assert.equal(fixture.window[key], value, key);
  assert.deepEqual(fixture.calls.map(call => call.name), ['handsEyesControls', 'dictation', 'localVoiceNotes', 'gestureLensConsole', 'youtubeSurface', 'cameraInput', 'gestureInput', 'mediaPreview', 'immersiveSession']);
  assert.equal(result.filter(row => row.status === 'rejected').length, 1);
  fixture.window.dispatchEvent(lifecycleEvent('pageshow', true));
  assert.equal(fixture.calls.length, 9, 'cached return does not automatically restart any capture');
  fixture.hide(true); await fixture.window.__TUMBO_PAGE_SUSPENSION__;
  assert.equal(fixture.calls.length, 18, 'the first cached hide must not consume the real-unload listener');
});

test('production real unload still awaits presentation teardown, preserves ordering, and runs once after cached returns', async () => {
  const wait = deferred(), fixture = mainFixture({ presentationWait: wait });
  fixture.hide(true); await fixture.window.__TUMBO_PAGE_SUSPENSION__;
  fixture.calls.length = 0;
  fixture.hide(false); const teardown = fixture.window.__TUMBO_PAGE_TEARDOWN__;
  assert.ok(teardown && typeof teardown.then === 'function');
  assert.ok(fixture.calls.some(call => call.name === 'mascotHandle' && call.method === 'unmount'));
  assert.ok(fixture.calls.some(call => call.name === 'originalSealRuntime' && call.method === 'destroy'));
  assert.equal(fixture.calls.some(call => call.name === 'objectSpaceRuntime'), false, 'runtime remains until presentation restoration finishes');
  fixture.hide(false); assert.equal(fixture.window.__TUMBO_PAGE_TEARDOWN__, teardown);
  wait.resolve(); await teardown;
  assert.equal(fixture.calls.filter(call => call.name === 'handsEyesControls' && call.method === 'destroy').length, 1);
  assert.ok(fixture.calls.findIndex(call => call.name === 'objectSpaceRuntime') > fixture.calls.findIndex(call => call.name === 'objectSpacePresentationBootstrap'));
  for (const key of fixture.roots.keys()) assert.equal(key in fixture.window, false, key);
  assert.doesNotMatch(main, /beforeunload[^\n]*(?:mascotHandle|originalSeal)/, 'beforeunload must not destroy owners before the browser decides whether to cache');
});

test('command deck retains its actual controls and readiness observer on cached hide, then disposes on real unload', async () => {
  const doc = createOwnerDocument(), window = new EventTarget(), observers = [];
  window.MutationObserver = class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() { this.disconnected = true; } };
  doc.defaultView = window;
  for (const id of ['feature-shell', 'feature-nav', 'runtime-status']) { const node = doc.createElement('section'); node.id = id; doc.body.append(node); }
  const runtime = doc.getElementById('runtime-status'); runtime.dataset.runtimeState = 'loading';
  let opens = 0; const button = doc.createElement('button'); button.id = 'feature-button-person'; button.addEventListener('click', () => opens++); doc.body.append(button);
  const api = mountRealityCommandDeck({ documentRoot: doc }), root = doc.getElementById('matumbo-command-deck');
  window.dispatchEvent(lifecycleEvent('pagehide', true)); window.dispatchEvent(lifecycleEvent('pageshow', true));
  assert.equal(doc.getElementById('matumbo-command-deck') === root, true); assert.notEqual(observers[0].disconnected, true);
  runtime.dataset.runtimeState = 'ready'; observers[0].callback(); await doc.querySelector('[data-person]').click(); assert.equal(opens, 1);
  window.dispatchEvent(lifecycleEvent('pagehide', true)); window.dispatchEvent(lifecycleEvent('pagehide', false));
  assert.equal(doc.getElementById('matumbo-command-deck'), null); assert.equal(observers[0].disconnected, true);
  assert.equal(doc.getElementById('feature-shell').getAttribute('data-command-deck-hidden'), null);
  api.destroy();
});

for (const [lineEnding, newline] of [['LF', '\n'], ['CRLF', '\r\n']]) test(`market constellation keeps current Three bodies and selection after cached return and disposes only on final hide (${lineEnding})`, async () => {
  const doc = createOwnerDocument(), view = new EventTarget(), host = doc.createElement('div'); doc.defaultView = view; doc.body.append(host);
  const rendered = [], observers = []; let disposed = 0;
  class Renderer { constructor() { this.domElement = doc.createElement('canvas'); } setPixelRatio() {} setSize() {} render(scene) { rendered.push(scene); } dispose() { disposed++; } }
  // Exercise the production lifecycle with either checkout convention, even on Unix.
  const platformSource = (await readFile(new URL('../src/render/market-constellation.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n').replace(/\n/g, newline);
  const source = platformSource.replace(/^import .*;\r?\n/gm, '').replace('export function mountMarketConstellation', 'function mountMarketConstellation');
  const mount = runInNewContext(source + '\nmountMarketConstellation;', { THREE: { ...THREE, WebGLRenderer: Renderer }, isCompactViewport: () => false, resolvePixelRatioCap: () => 1,
    addEventListener: view.addEventListener.bind(view), ResizeObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() { this.disconnected = true; } } });
  const api = mount({ host, onSelect() {} }); api.update([{ id: 'contract-a', kind: 'pool', state: 'open' }], 'contract-a');
  const scene = rendered.at(-1), mesh = scene.children[0].children[0], geometry = mesh.geometry;
  let geometryDisposals = 0; geometry.addEventListener('dispose', () => geometryDisposals++);
  view.dispatchEvent(lifecycleEvent('pagehide', true));
  assert.equal(disposed, 0); assert.equal(geometryDisposals, 0); assert.notEqual(observers[0].disconnected, true);
  view.dispatchEvent(lifecycleEvent('pageshow', true));
  assert.equal(scene.children[0].children[0], mesh); assert.equal(mesh.geometry, geometry); assert.equal(api.getSnapshot().ids[0], 'contract-a');
  view.dispatchEvent(lifecycleEvent('pagehide', false)); view.dispatchEvent(lifecycleEvent('pagehide', false));
  assert.equal(disposed, 1); assert.equal(geometryDisposals, 1); assert.equal(observers[0].disconnected, true);
});

function captureDocument(prefix, names) {
  const doc = createOwnerDocument();
  for (const name of names) { const node = doc.createElement(name === 'video' ? 'video' : 'div'); node.id = `${prefix}-${name}`; node.hidden = true; doc.body.append(node); }
  return doc;
}
function replaceGlobal(t, key, value) { const previous = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value }); t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]); }

test('camera permission resolving after cached suspension releases tracks without reviving playback or sampling', async t => {
  const doc = captureDocument('camera-input', ['panel', 'open', 'close', 'toggle', 'stop', 'status', 'indicator', 'samples', 'video']);
  const video = doc.getElementById('camera-input-video'); let plays = 0, stops = 0, requests = 0; const request = deferred(); video.play = async () => { plays++; };
  replaceGlobal(t, 'navigator', { mediaDevices: { getUserMedia() { requests++; return request.promise; } } });
  const camera = createCameraInput({ documentRoot: doc }), pending = camera.enable('button');
  t.after(() => camera.disable('test-cleanup'));
  camera.disable('pagehide'); request.resolve({ getTracks: () => [{ stop() { stops++; } }] }); await pending;
  assert.equal(stops, 1); assert.equal(plays, 0); assert.equal(camera.getSnapshot().active, false); assert.equal(camera.getSnapshot().status, 'off');
  assert.equal(video.srcObject, null); await turn(); assert.equal(requests, 1, 'returning cannot reopen the camera by itself');
});

test('camera video-play completion after suspension cannot restart sampling, and a fresh explicit enable still works', async t => {
  const doc = captureDocument('camera-input', ['panel', 'toggle', 'status', 'video']), playback = deferred();
  const video = doc.getElementById('camera-input-video'); video.play = () => playback.promise; let stops = 0, frames = 0;
  replaceGlobal(t, 'navigator', { mediaDevices: { async getUserMedia() { return { getTracks: () => [{ stop() { stops++; } }] }; } } });
  replaceGlobal(t, 'requestAnimationFrame', () => { frames++; return 1; }); replaceGlobal(t, 'cancelAnimationFrame', () => {});
  const camera = createCameraInput({ documentRoot: doc }), pending = camera.enable('button'); t.after(() => camera.disable('test-cleanup')); await turn(); camera.disable('pagehide'); playback.resolve(); await pending;
  assert.equal(stops, 1); assert.equal(frames, 0); assert.equal(camera.getSnapshot().active, false);
  await camera.enable('button'); assert.equal(camera.getSnapshot().active, true); assert.equal(frames, 1); camera.disable('done'); assert.equal(stops, 2);
});

test('gesture permission results after suspension release late hand, gaze and XR handles without reopening any input', async t => {
  const doc = captureDocument('gesture-input', ['panel', 'open', 'close', 'toggle', 'reset', 'stop', 'calibrate', 'status', 'capabilities', 'mode', 'calibration-status', 'samples', 'pad']);
  const hand = deferred(), gaze = deferred(), xr = deferred(), orientation = deferred(); let handStops = 0, gazeStops = 0, xrEnds = 0, orientationStarts = 0;
  replaceGlobal(t, '__TUMBO_NATIVE_HAND_TRACKER__', { supported: true, start: () => hand.promise });
  replaceGlobal(t, '__TUMBO_GAZE_TRACKER__', { supported: true, start: () => gaze.promise, stop() { gazeStops++; } });
  replaceGlobal(t, 'navigator', { xr: { requestSession: () => xr.promise } });
  replaceGlobal(t, 'DeviceOrientationEvent', { requestPermission: () => orientation.promise });
  replaceGlobal(t, 'addEventListener', () => { orientationStarts++; }); replaceGlobal(t, 'removeEventListener', () => {});
  const gestures = createGestureInput({ documentRoot: doc }), pending = gestures.enable('button');
  gestures.disable('pagehide'); hand.resolve({ stop() { handStops++; } }); gaze.resolve(); orientation.resolve('granted'); xr.resolve({ async end() { xrEnds++; } }); await pending;
  assert.equal(handStops, 1); assert.equal(gazeStops, 1); assert.equal(xrEnds, 1); assert.equal(orientationStarts, 0);
  assert.equal(gestures.getSnapshot().active, false); assert.equal(gestures.getSnapshot().status, 'off'); assert.equal(gestures.getSnapshot().mode, 'touch-pointer');
});
