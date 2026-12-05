import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createRealityTimeline } from '../src/domains/reality-timeline.js';
import { REALITY_TAB_SIZE_MIN, REALITY_TAB_SIZE_MAX } from '../src/domains/reality-tab-layout.js';

// Exercise the production capture handler and actual vendored OrbitControls.
// Adapt only import-map resolution and DOM events; camera math and the object
// timeline remain the existing owners. This is not GPU/browser acceptance.
const source = await readFile(new URL('../src/render/reality-assembly.js', import.meta.url), 'utf8');
const controlsSource = await readFile(new URL('../vendor/three-r179.1/examples/jsm/controls/OrbitControls.js', import.meta.url), 'utf8');
const threeUrl = new URL('../vendor/three-r179.1/build/three.module.js', import.meta.url).href;
const { OrbitControls } = await import('data:text/javascript;base64,' + Buffer.from(
  controlsSource.replace("from 'three'", `from '${threeUrl}'`)).toString('base64'));

class InputSurface {
  listeners = new Map();
  style = {};
  clientWidth = 800;
  clientHeight = 600;
  addEventListener(type, fn, options = {}) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push({ fn, capture: options === true || options.capture === true });
    this.listeners.set(type, listeners);
  }
  removeEventListener(type, fn) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter(item => item.fn !== fn));
  }
  getRootNode() { return this; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  setPointerCapture() {}
  releasePointerCapture() {}
  closest() { return null; }
  fire(type, values = {}) {
    const event = { type, target: this, clientX: 400, clientY: 300, pageX: 400, pageY: 300,
      button: 0, pointerType: 'mouse', deltaMode: 0, ctrlKey: false, shiftKey: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.immediateStopped = true; }, ...values };
    for (const { fn } of [...(this.listeners.get(type) ?? [])].sort((a, b) => Number(b.capture) - Number(a.capture))) {
      fn(event);
      if (event.immediateStopped) break;
    }
    return event;
  }
}

function fixture({ interaction = 'orbit', reducedMotion = false, object = {} } = {}) {
  const canvas = new InputSurface(), camera = new THREE.PerspectiveCamera(60, 4 / 3, .1, 1000);
  camera.position.set(0, 0, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = .055;
  controls.minDistance = .45; controls.maxDistance = 220;
  const owner = createRealityTimeline({ objects: [
    { id: 'rooms', shape: 'cube', position: [0, 0, 0], size: 1, open: true, ...object },
    { id: 'agent', shape: 'sphere', position: [20, 0, 0], size: 1, open: true, locked: true },
  ], selectedId: 'rooms' });
  const before = owner.getSnapshot();
  const scope = { active: true, interaction, reducedMotion, owner, controls, camera,
    focusTarget: new THREE.Vector3(0, 0, 0), focusPosition: new THREE.Vector3(0, 0, 12),
    renderer: { xr: { isPresenting: false } }, innerHeight: 600,
    REALITY_TAB_SIZE_MIN, REALITY_TAB_SIZE_MAX,
    raycasts: 0, paints: 0, anchorCancellations: 0,
    guard: fn => fn, locate: () => { scope.raycasts++; return { object: { id: 'rooms' } }; },
    spatial: { resolve: object => object?.id, getSnapshot: () => ({ focusedId: null }) },
    cancelReadingAnchor: () => { scope.anchorCancellations++; },
    syncActiveReality() {}, render: () => { scope.paints++; }, focus() {}, say() {},
    featureMap: new Map([['rooms', { label: 'Rooms' }]]), labelFor: feature => feature.label,
  };
  const wheelStart = source.indexOf('  const resizeOnScroll=guard(');
  const wheelEnd = source.indexOf('  const down=guard(', wheelStart);
  assert.ok(wheelStart >= 0 && wheelEnd > wheelStart, 'production wheel handler is present');
  runInNewContext(source.slice(wheelStart, wheelEnd) + '\nglobalThis.wheel=resizeOnScroll;', scope);
  canvas.addEventListener('wheel', scope.wheel, { capture: true, passive: false });
  const cancelStart = source.indexOf('  const cancelCameraApproach=');
  const cancelEnd = source.indexOf('  const labels=', cancelStart);
  // Baseline has no takeover listener. Do not substitute a test-only listener.
  if (cancelStart >= 0) runInNewContext(source.slice(cancelStart, cancelEnd), scope);
  const tickStart = source.indexOf('      if(focusTarget&&!renderer.xr.isPresenting)');
  const tickEnd = source.indexOf('      const cameraDistance=', tickStart);
  assert.ok(tickStart > 0 && tickEnd > tickStart);
  runInNewContext('globalThis.tick=dt=>{' + source.slice(tickStart, tickEnd) + '};', scope);
  return { canvas, camera, controls, owner, before, scope, destroy: () => controls.dispose() };
}

test('ordinary wheel travels both ways over an object without editing any object or history', () => {
  for (const reducedMotion of [false, true]) for (const deltaMode of [0, 1, 2]) for (const deltaY of [-80, 80]) {
    const f = fixture({ reducedMotion });
    try {
      const before = f.controls.getDistance();
      f.canvas.fire('wheel', { deltaY, deltaMode });
      const after = f.controls.getDistance();
      assert.ok(deltaY < 0 ? after < before : after > before, `wheel ${deltaY}, mode ${deltaMode} must move camera`);
      assert.deepEqual(f.owner.getSnapshot(), f.before, 'objects, open state and timeline are unchanged');
      assert.equal(f.scope.raycasts, 0, 'navigation bypasses edit picking');
      const pose = f.camera.position.toArray();
      f.scope.tick(1 / 60);
      assert.deepEqual(f.camera.position.toArray(), pose, 'approach cannot pull camera back after wheel input');
    } finally { f.destroy(); }
  }
});

test('native drag and two-finger pinch take over a pending approach without editing the world', () => {
  for (const pointerType of ['mouse', 'touch']) for (const reducedMotion of [false, true]) {
    const f = fixture({ reducedMotion });
    try {
      f.canvas.fire('pointerdown', { pointerId: 1, pointerType, pageX: 100, pageY: 200 });
      assert.equal(f.scope.focusTarget, null);
      assert.equal(f.scope.focusPosition, null);
      if (pointerType === 'mouse') {
        const pose = f.camera.position.toArray();
        f.canvas.fire('pointermove', { pointerId: 1, pointerType, clientX: 440, clientY: 320 });
        assert.notDeepEqual(f.camera.position.toArray(), pose, 'native drag rotates the existing camera');
      }
      if (pointerType === 'touch') {
        f.canvas.fire('pointerdown', { pointerId: 2, pointerType, pageX: 200, pageY: 200 });
        const distance = f.controls.getDistance();
        f.canvas.fire('pointermove', { pointerId: 2, pointerType, pageX: 300, pageY: 200 });
        assert.ok(f.controls.getDistance() < distance, 'spreading touch points approaches the same target');
        f.canvas.fire('pointerup', { pointerId: 2, pointerType });
      }
      f.canvas.fire('pointerup', { pointerId: 1, pointerType });
      assert.deepEqual(f.owner.getSnapshot(), f.before);
    } finally { f.destroy(); }
  }
});

test('explicit Arrange retains resize direction, unit normalization and existing size bounds', () => {
  for (const [deltaY, deltaMode] of [[160, 0], [10, 1], [160 / 600, 2], [-160, 0], [-10, 1], [-160 / 600, 2], [1e6, 0], [-1e6, 0]]) {
    const f = fixture({ interaction: 'move' });
    try {
      const distance = f.controls.getDistance();
      f.canvas.fire('wheel', { deltaY, deltaMode });
      const objects = f.owner.getSnapshot().objects, size = objects.find(item => item.id === 'rooms').size;
      assert.ok(deltaY > 0 ? size < 1 : size > 1);
      assert.ok(size >= REALITY_TAB_SIZE_MIN && size <= REALITY_TAB_SIZE_MAX);
      assert.equal(f.controls.getDistance(), distance, 'one gesture has one owner');
      assert.deepEqual(objects.find(item => item.id === 'agent'), f.before.objects.find(item => item.id === 'agent'));
    } finally { f.destroy(); }
  }
});

test('reading surfaces, inspector and browser modifiers retain their native wheel input', () => {
  for (const interaction of ['orbit', 'move']) for (const kind of ['content', 'inspector', 'ctrl']) {
    const f = fixture({ interaction });
    try {
      const event = { deltaY: 100, deltaMode: 0, ctrlKey: kind === 'ctrl', shiftKey: false,
        target: { closest: selector => kind === 'inspector' && selector === '.assembly-inspector'
          || kind === 'content' && selector.includes('.assembly-wrap-face') },
        preventDefault() { assert.fail('native wheel input was intercepted'); },
        stopPropagation() { assert.fail('native wheel propagation was blocked'); } };
      f.scope.wheel(event);
      assert.deepEqual(f.owner.getSnapshot(), f.before);
      assert.equal(f.scope.raycasts, 0);
    } finally { f.destroy(); }
  }
});

test('Arrange preserves locked, anchored and past layouts', () => {
  for (const restriction of ['locked', 'anchor', 'past']) {
    const f = fixture({ interaction: 'move', object: restriction === 'past' ? {} : { [restriction]: true } });
    try {
      if (restriction === 'past') f.owner.goTo(f.before.frames[0].revision);
      const before = f.owner.getSnapshot();
      f.canvas.fire('wheel', { deltaY: 100 });
      assert.deepEqual(f.owner.getSnapshot(), before);
    } finally { f.destroy(); }
  }
});

test('camera takeover is inactive after Lens closes and its production destroy removes the listener', () => {
  const f = fixture();
  try {
    f.scope.active = false;
    const target = f.scope.focusTarget;
    f.controls.dispatchEvent({ type: 'start' });
    assert.equal(f.scope.focusTarget, target);
    f.scope.active = true;
    const removal = source.match(/controls\.removeEventListener\('start',cancelCameraApproach\)/)?.[0];
    assert.ok(removal, 'Assembly teardown unregisters the camera listener');
    runInNewContext(removal, f.scope);
    f.controls.dispatchEvent({ type: 'start' });
    assert.equal(f.scope.focusTarget, target, 'disposed Assembly cannot take over another camera owner');
  } finally { f.destroy(); }
});
