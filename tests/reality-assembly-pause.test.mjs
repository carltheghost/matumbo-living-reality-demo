import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { createRealityWorkspace } from '../src/domains/reality-workspace.js';
import { createInsideNavigation } from '../src/render/inside-navigation.js';

// Execute the actual Assembly lifecycle functions with its real Three camera,
// OrbitControls, workspace and inside-navigation owners. DOM presentation and
// feature mounts are in-process fixtures; this is not a rendered/device test.
const source = (await readFile(new URL('../src/render/reality-assembly.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const controlsSource = await readFile(new URL('../vendor/three-r179.1/examples/jsm/controls/OrbitControls.js', import.meta.url), 'utf8');
const threeUrl = new URL('../vendor/three-r179.1/build/three.module.js', import.meta.url).href;
const { OrbitControls } = await import('data:text/javascript;base64,' + Buffer.from(
  controlsSource.replace("from 'three'", `from '${threeUrl}'`)).toString('base64'));

class InputSurface {
  listeners = new Map(); style = {}; clientWidth = 800; clientHeight = 600;
  captures = new Set();
  addEventListener(type, fn) { const handlers = this.listeners.get(type) ?? []; handlers.push(fn); this.listeners.set(type, handlers); }
  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter(item => item !== fn)); }
  getRootNode() { return this; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  setPointerCapture(id) { this.captures.add(id); }
  hasPointerCapture(id) { return this.captures.has(id); }
  releasePointerCapture(id) { this.captures.delete(id); }
  fire(type, values = {}) {
    const event = { type, target: this, clientX: 400, clientY: 300, pageX: 400, pageY: 300,
      button: 0, pointerId: 1, pointerType: 'mouse', ctrlKey: false, shiftKey: false,
      preventDefault() {}, ...values };
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }
}

function classes() {
  const values = new Set();
  return { add: value => values.add(value), remove: value => values.delete(value),
    contains: value => values.has(value), values: () => [...values],
    toggle(value, force) { const next = force ?? !values.has(value); if (next) values.add(value); else values.delete(value); return next; } };
}

function pose(f) {
  return { position: f.camera.position.toArray(), target: f.controls.target.toArray(), up: f.camera.up.toArray(),
    fov: f.camera.fov, near: f.camera.near, far: f.camera.far, zoom: f.camera.zoom,
    min: f.controls.minDistance, max: f.controls.maxDistance, enabled: f.controls.enabled,
    worldVisible: f.world.visible, fog: f.scene.fog, background: f.scene.background, environment: f.scene.environment };
}

function equalPose(actual, expected) {
  for (const name of ['position', 'target', 'up']) {
    assert.ok(actual[name].every((value, index) => Math.abs(value - expected[name][index]) < 1e-9), name);
  }
  for (const name of ['fov', 'near', 'far', 'zoom', 'min', 'max', 'enabled', 'worldVisible', 'fog', 'background', 'environment']) {
    assert.equal(actual[name], expected[name], name);
  }
}

function fixture() {
  const canvas = new InputSurface(), camera = new THREE.PerspectiveCamera(52, 4 / 3, .2, 1000);
  camera.position.set(0, 3, 30);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = .055;
  controls.minDistance = 1; controls.maxDistance = 140;
  const scene = new THREE.Scene(), world = new THREE.Group(); scene.add(world);
  scene.fog = new THREE.FogExp2('#244466', .002);
  scene.background = new THREE.Color('#102030'); scene.environment = new THREE.Texture();
  const workspace = createRealityWorkspace({ objects: [
    { id: 'rooms', shape: 'cube', position: [0, 0, 0], open: true, size: 1 },
    { id: 'agent', shape: 'sphere', position: [20, 0, 0], open: true, pinned: true, size: 1 },
  ], selectedId: 'rooms', clock: () => 1000 });
  const owner = workspace.timeline;
  const rooms = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 8), new THREE.MeshBasicMaterial());
  const pinned = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial()); pinned.position.x = 20;
  const layer = new THREE.Group(); layer.add(rooms, pinned); scene.add(layer); layer.visible = false;
  const changes = [], trackingReasons = [], nodes = new Map([['rooms', { root: rooms }], ['agent', { root: pinned }]]);
  const insideNavigation = createInsideNavigation({ camera, controls, resolveObject: id => nodes.get(id),
    getWorldBounds: () => ({ min: [-5, -3, -4], max: [5, 3, 4] }) });
  const root = { hidden: true, classList: classes() }, body = { classList: classes() };
  const cleanToggle = { textContent: '', attributes: new Map(), setAttribute(name, value) { this.attributes.set(name, value); } };
  const scope = { THREE, camera, controls, scene, world, canvas, workspace, owner, root,
    document: { body }, cssSurfaceHost: new InputSurface(), insideNavigation,
    active: false, saved: null, pausedView: null, destroyed: false, activeLensMode: false,
    setViewControlsVisible: visible => { scope.viewControlsVisible = Boolean(visible); },
    pointer: null, focusPosition: null, focusTarget: null, viewMode: '3d', interaction: 'orbit', activeLensGroup: 'worlds',
    mountedSurface: null, mountedSurfaces: new Map(), surfaceContextRevision: 0, mountClears: 0, overviews: 0, paints: 0, directoryClosed: 0, orbitCancels: 0, approaches: 0,
    selectedSurface: { hidden: true }, featureMap: new Map([['rooms', { label: 'Rooms' }], ['agent', { label: 'Agent' }]]),
    environmentTexture: new THREE.Texture(), initialLayout: { diagnostics: {} },
    CLEAN_LANDING_CAMERA: { fov: 60 },
    spatial: { layer, nodes, lens: false, focusedId: 'rooms', setLensMode(value) { this.lens = value; },
      setActiveGroup(value) { this.activeGroup = value; }, focus(id) { this.focusedId = id; },
      getSnapshot() { return { focusedId: this.focusedId, lensMode: this.lens }; } },
    find: () => cleanToggle,
    onActiveChange: active => changes.push(active),
    orbitNavigation: { cancel: () => { scope.orbitCancels++; } },
    trackingCalls: 0, homeResets: 0,
    tracking: { cancel: reason => { trackingReasons.push(reason); }, snapshot: () => ({ active: scope.active }),
      handle() { scope.trackingCalls++; return { handled: true }; },
      setArrange(value) { scope.interaction = value ? 'move' : 'orbit'; },
      resetHome() { scope.homeResets++; } },
    setDirectory: value => { if (!value) scope.directoryClosed++; },
    clearFeatureSurface: () => { scope.mountClears++; scope.mountedSurface = null; scope.mountedSurfaces.clear(); },
    clearAllFeatureSurfaces: () => { scope.mountClears++; scope.mountedSurface = null; scope.mountedSurfaces.clear(); scope.surfaceContextRevision++; },
    render: () => { scope.paints++; },
    overview: () => { scope.overviews++; scope.clearFeatureSurface(); scope.focusPosition = new THREE.Vector3(36, 25, 110); scope.focusTarget = new THREE.Vector3(0, 2, 0); },
    labelFor: feature => feature.label, say() {},
    focus: () => { scope.approaches++; scope.focusTarget = nodes.get(owner.getSnapshot().selectedId).root.position.clone(); scope.focusPosition = scope.focusTarget.clone().add(new THREE.Vector3(0, 3, 12)); },
  };
  const start = source.indexOf('  function captureAssemblyView()');
  const end = source.indexOf('  render();\n  const selectionObserver=', start);
  assert.ok(start >= 0 && end > start, 'execute production lifecycle, not a test replacement');
  const snapshotStart = source.indexOf('  function snapshot()');
  const snapshotEnd = source.indexOf('  function faceText', snapshotStart);
  const selectStart = source.indexOf('  function select(id,');
  const selectEnd = source.indexOf('  function exploreGroup', selectStart);
  const focusStart = source.indexOf('focusFeature(id){');
  const focusEnd = source.indexOf(',mountFeatureSurface', focusStart);
  const inspectorStart = source.indexOf('setInspectorVisible(visible){');
  const inspectorEnd = source.indexOf(',\n    getFeatureObject', inspectorStart);
  assert.ok(selectStart > 0 && selectEnd > selectStart && focusStart > 0 && focusEnd > focusStart && inspectorStart > 0 && inspectorEnd > inspectorStart);
  runInNewContext(source.slice(start, end) + source.slice(snapshotStart, snapshotEnd) + source.slice(selectStart, selectEnd)
    + '\nglobalThis.lifecycle={open,close,pauseForCanonicalWorld,handleTrackingInput,setTrackingArrange,resetTrackingHomeLayout,getSnapshot:snapshot,'
    + source.slice(focusStart, focusEnd) + ',' + source.slice(inspectorStart, inspectorEnd) + '};', scope);
  return { camera, controls, scene, world, root, scope, workspace, owner, insideNavigation, cleanToggle,
    rooms, pinned, canvas, changes, trackingReasons, ...scope.lifecycle,
    mount() { const front = { draft: 'Preserve this unfinished note' }; const record = { front, featureId: 'rooms' }; scope.mountedSurface = record; scope.mountedSurfaces.set('rooms', record); return record; },
    destroy() { controls.dispose(); rooms.geometry.dispose(); rooms.material.dispose(); pinned.geometry.dispose(); pinned.material.dispose(); } };
}

test('pause restores canonical camera and hides Assembly without clearing any owner, mount, inside or pinned state', () => {
  const f = fixture();
  try {
    const canonical = pose(f); f.open(); const surface = f.mount();
    f.insideNavigation.enter('rooms');
    const workspace = f.workspace.getSnapshot(), owner = f.owner.getSnapshot(), inside = f.insideNavigation.getSnapshot();
    const pinnedParent = f.pinned.parent, roomParent = f.rooms.parent, clears = f.scope.mountClears;
    f.root.classList.add('assembly-directory-open'); f.scope.selectedSurface.hidden = false;
    assert.equal(f.pauseForCanonicalWorld(), true);
    equalPose(pose(f), canonical);
    assert.equal(f.getSnapshot().active, false); assert.equal(f.getSnapshot().paused, true);
    assert.equal(f.root.hidden, true); assert.equal(f.scope.spatial.layer.visible, false);
    assert.equal(f.scope.mountedSurface, surface); assert.equal(surface.front.draft, 'Preserve this unfinished note');
    assert.equal(f.scope.mountClears, clears); assert.equal(f.scope.directoryClosed, 0);
    assert.deepEqual(f.workspace.getSnapshot(), workspace); assert.deepEqual(f.owner.getSnapshot(), owner);
    assert.deepEqual(f.insideNavigation.getSnapshot(), inside);
    assert.equal(f.pinned.parent, pinnedParent); assert.equal(f.rooms.parent, roomParent);
    assert.equal(f.root.classList.contains('assembly-directory-open'), true);
    assert.equal(f.scope.selectedSurface.hidden, false);
    assert.deepEqual(f.changes, [true, false]);
  } finally { f.destroy(); }
});

test('open resumes exact Assembly view and close returns to canonical pose changed while paused', () => {
  const f = fixture();
  try {
    f.open(); const surface = f.mount(); f.insideNavigation.enter('rooms');
    f.camera.fov = 66; f.camera.zoom = 1.3; f.camera.updateProjectionMatrix();
    const assembly = pose(f), inside = f.insideNavigation.getSnapshot(), overviews = f.scope.overviews;
    f.pauseForCanonicalWorld();
    f.camera.position.set(7, 4, 19); f.controls.target.set(1, 2, -1); f.controls.update();
    f.camera.near = .4; f.camera.far = 2400; f.camera.zoom = 1.1; f.camera.fov = 47;
    f.scene.background = new THREE.Color('#556677');
    const canonical = pose(f);
    f.open();
    equalPose(pose(f), assembly);
    assert.equal(f.getSnapshot().active, true); assert.equal(f.getSnapshot().paused, false);
    assert.equal(f.scope.overviews, overviews); assert.equal(f.scope.mountedSurface, surface);
    assert.equal(f.owner.getSnapshot().selectedId, 'rooms'); assert.equal(f.scope.approaches, 0, 'plain resume does not approach another feature');
    assert.deepEqual(f.insideNavigation.getSnapshot(), inside);
    assert.equal(f.root.hidden, false); assert.equal(f.scope.spatial.layer.visible, true);
    f.close();
    equalPose(pose(f), canonical);
    assert.equal(f.insideNavigation.getSnapshot().inside, false); assert.equal(f.scope.mountedSurface, null);
    assert.equal(f.getSnapshot().active, false); assert.equal(f.getSnapshot().paused, false);
  } finally { f.destroy(); }
});

test('repeated pause does not replace the preserved Assembly pose or restore stale canonical state', () => {
  const f = fixture();
  try {
    f.open(); f.mount(); const assembly = pose(f); f.pauseForCanonicalWorld();
    f.camera.position.set(-3, 4, 25); f.controls.update(); const canonical = pose(f);
    assert.equal(f.pauseForCanonicalWorld(), true); equalPose(pose(f), canonical);
    assert.deepEqual(f.changes, [true, false]);
    f.open(); equalPose(pose(f), assembly); f.open(); equalPose(pose(f), assembly);
    assert.deepEqual(f.changes, [true, false, true]);
  } finally { f.destroy(); }
});

test('explicit close while paused clears surfaces and preserves the current canonical view', () => {
  const f = fixture();
  try {
    f.open(); f.mount(); f.insideNavigation.enter('rooms'); f.pauseForCanonicalWorld();
    f.camera.position.set(4, 3, 24); f.controls.update(); const canonical = pose(f);
    const clears = f.scope.mountClears; f.close();
    equalPose(pose(f), canonical);
    assert.equal(f.scope.mountClears, clears + 1); assert.equal(f.scope.mountedSurface, null);
    assert.equal(f.insideNavigation.getSnapshot().inside, false);
    assert.equal(f.getSnapshot().paused, false); assert.equal(f.getSnapshot().active, false);
  } finally { f.destroy(); }
});

test('pause cancels a held input and drains old orbit momentum before canonical camera updates', () => {
  const f = fixture();
  try {
    const canonical = pose(f); f.open(); const surface = f.mount(); const before = f.owner.getSnapshot();
    f.canvas.fire('pointerdown'); f.canvas.fire('pointermove', { clientX: 460, clientY: 350 });
    f.scope.pointer = { id: 1, move: true }; f.controls.enabled = false;
    assert.equal(f.canvas.hasPointerCapture(1), true);
    f.pauseForCanonicalWorld();
    assert.equal(f.scope.pointer, null); assert.equal(f.canvas.hasPointerCapture(1), false);
    assert.ok(f.trackingReasons.includes('canonical-world-control'));
    f.canvas.fire('pointerup');
    for (let i = 0; i < 20; i++) f.controls.update();
    equalPose(pose(f), canonical);
    assert.deepEqual(f.owner.getSnapshot(), before); assert.equal(f.scope.mountedSurface, surface);
  } finally { f.destroy(); }
});

test('ordinary open and close retain their clean-open and disposal behavior', () => {
  const f = fixture();
  try {
    const canonical = pose(f); f.open(); f.mount();
    assert.equal(f.scope.overviews, 1); assert.equal(f.getSnapshot().paused, false);
    assert.equal(f.root.hidden, false); assert.equal(f.world.visible, false);
    assert.equal(f.scope.spatial.layer.visible, true);
    f.close(); equalPose(pose(f), canonical);
    assert.equal(f.scope.mountedSurface, null); assert.equal(f.scope.spatial.lens, false);
    assert.deepEqual(f.changes, [true, false]);
  } finally { f.destroy(); }
});

test('inactive or destroyed Assembly cannot be paused or reopened after disposal', () => {
  const f = fixture();
  try {
    const canonical = pose(f);
    assert.equal(f.pauseForCanonicalWorld(), false); f.close();
    f.scope.destroyed = true;
    assert.equal(f.pauseForCanonicalWorld(), false); f.open(); equalPose(pose(f), canonical);
    assert.deepEqual(f.changes, []); assert.equal(f.getSnapshot().paused, false);
  } finally { f.destroy(); }
});


test('paused Assembly ignores stale hand intents and mode/reset controls without mutating its preserved state', () => {
  const f = fixture();
  try {
    f.open(); f.mount(); f.scope.interaction = 'move'; f.pauseForCanonicalWorld();
    const before = f.owner.getSnapshot();
    const result = f.handleTrackingInput({ type: 'down', arrange: false, point: { x: .5, y: .5 } });
    assert.equal(result.handled, false); assert.equal(result.reason, 'assembly-paused');
    assert.equal(f.setTrackingArrange(false), false); assert.equal(f.resetTrackingHomeLayout(), false);
    assert.equal(f.scope.interaction, 'move'); assert.equal(f.scope.trackingCalls, 0); assert.equal(f.scope.homeResets, 0);
    assert.deepEqual(f.owner.getSnapshot(), before);
    f.open(); f.handleTrackingInput({ type: 'hover' }); f.setTrackingArrange(false);
    assert.equal(f.scope.trackingCalls, 1); assert.equal(f.scope.interaction, 'orbit');
  } finally { f.destroy(); }
});


test('opening hands controls cannot hide or reconfigure the preserved Assembly inspector while paused', () => {
  const f = fixture();
  try {
    f.open(); const surface = f.mount(); f.setInspectorVisible(true);
    const before = { hidden: f.scope.selectedSurface.hidden, classes: f.root.classList.values(),
      text: f.cleanToggle.textContent, attributes: [...f.cleanToggle.attributes], owner: f.owner.getSnapshot() };
    f.pauseForCanonicalWorld(); const paints = f.scope.paints;
    // This is the existing main Hands & eyes onOpen callback's Assembly call.
    assert.equal(f.setInspectorVisible(false), false);
    assert.equal(f.scope.selectedSurface.hidden, before.hidden);
    assert.deepEqual(f.root.classList.values(), before.classes);
    assert.equal(f.cleanToggle.textContent, before.text);
    assert.deepEqual([...f.cleanToggle.attributes], before.attributes);
    assert.deepEqual(f.owner.getSnapshot(), before.owner);
    assert.equal(f.scope.paints, paints); assert.equal(f.scope.mountedSurface, surface);
    f.open();
    assert.equal(f.scope.selectedSurface.hidden, false);
    assert.equal(f.root.classList.contains('assembly-object-focused'), true);
    f.setInspectorVisible(false);
    assert.equal(f.scope.selectedSurface.hidden, true);
    assert.equal(f.root.classList.contains('assembly-object-focused'), false);
    assert.equal(f.root.classList.contains('assembly-clean'), true);
    assert.equal(f.cleanToggle.textContent, 'Objectum');
    assert.equal(f.cleanToggle.attributes.get('aria-pressed'), 'false');
  } finally { f.destroy(); }
});

test('intentional focusFeature while paused resumes then selects the requested existing feature without overview or neighbor edits', () => {
  const f = fixture();
  try {
    f.open(); const surface = f.mount(); const before = f.owner.getSnapshot();
    const overviews = f.scope.overviews, clears = f.scope.mountClears;
    f.pauseForCanonicalWorld(); const canonical = pose(f);
    assert.equal(f.focusFeature('missing'), false);
    assert.equal(f.getSnapshot().paused, true); equalPose(pose(f), canonical);
    assert.equal(f.focusFeature('agent'), true);
    assert.equal(f.getSnapshot().active, true); assert.equal(f.getSnapshot().paused, false);
    assert.equal(f.owner.getSnapshot().selectedId, 'agent');
    assert.equal(f.scope.spatial.getSnapshot().focusedId, 'agent'); assert.equal(f.scope.approaches, 1);
    assert.equal(f.scope.overviews, overviews); assert.equal(f.scope.mountClears, clears);
    assert.equal(f.scope.mountedSurfaces.get('rooms'), surface, 'the previously mounted neighbor remains registered');
    assert.deepEqual(f.owner.getSnapshot().objects, before.objects);
    assert.deepEqual(f.owner.getSnapshot().frames, before.frames);
    assert.equal(f.owner.getSnapshot().revision, before.revision);
    assert.equal(f.owner.getSnapshot().objects.find(object => object.id === 'agent').pinned, true);
    assert.equal(f.owner.getSnapshot().objects.find(object => object.id === 'rooms').open, true);
  } finally { f.destroy(); }
});

test('ordinary inactive and active focusFeature retain their existing selection behavior', () => {
  const f = fixture();
  try {
    assert.equal(f.focusFeature('agent'), true);
    assert.equal(f.getSnapshot().active, true); assert.equal(f.getSnapshot().paused, false);
    assert.equal(f.owner.getSnapshot().selectedId, 'agent'); assert.equal(f.scope.approaches, 1);
    assert.equal(f.scope.overviews, 0); assert.equal(f.scope.activeLensMode, true);
    assert.equal(f.focusFeature('rooms'), true);
    assert.equal(f.owner.getSnapshot().selectedId, 'rooms'); assert.equal(f.scope.approaches, 2);
    assert.equal(f.focusFeature('missing'), false);
    assert.equal(f.owner.getSnapshot().selectedId, 'rooms'); assert.equal(f.scope.approaches, 2);
  } finally { f.destroy(); }
});


test('explicit main-compatible open feature navigation resumes and selects only a validated existing feature', () => {
  const f = fixture();
  try {
    f.open(); const surface = f.mount(); const before = f.owner.getSnapshot();
    const overviews = f.scope.overviews, clears = f.scope.mountClears, pinnedParent = f.pinned.parent;
    f.pauseForCanonicalWorld();
    // Exact caller shape used by main featureNavigator.onFocus when inactive.
    f.open({ lensMode: true, featureId: 'agent' });
    assert.equal(f.getSnapshot().active, true); assert.equal(f.getSnapshot().paused, false);
    assert.equal(f.owner.getSnapshot().selectedId, 'agent');
    assert.equal(f.scope.spatial.getSnapshot().focusedId, 'agent'); assert.equal(f.scope.approaches, 1);
    assert.equal(f.scope.overviews, overviews); assert.equal(f.scope.mountClears, clears);
    assert.equal(f.scope.mountedSurfaces.get('rooms'), surface, 'explicit navigation does not discard the neighboring surface'); assert.equal(f.pinned.parent, pinnedParent);
    assert.deepEqual(f.owner.getSnapshot().objects, before.objects);
    assert.deepEqual(f.owner.getSnapshot().frames, before.frames);
    assert.equal(f.owner.getSnapshot().revision, before.revision);
    assert.equal(f.owner.getSnapshot().objects.find(object => object.id === 'agent').pinned, true);
    assert.equal(f.owner.getSnapshot().objects.find(object => object.id === 'rooms').open, true);
  } finally { f.destroy(); }
});

test('unknown explicit feature IDs on resume preserve the selected object and saved Assembly view', () => {
  const f = fixture();
  try {
    f.open(); const surface = f.mount(); f.insideNavigation.enter('rooms');
    const assembly = pose(f), owner = f.owner.getSnapshot(), inside = f.insideNavigation.getSnapshot();
    const overviews = f.scope.overviews, clears = f.scope.mountClears;
    f.pauseForCanonicalWorld(); f.open({ lensMode: true, featureId: 'unregistered-feature' });
    equalPose(pose(f), assembly);
    assert.equal(f.getSnapshot().active, true); assert.equal(f.getSnapshot().paused, false);
    assert.deepEqual(f.owner.getSnapshot(), owner); assert.deepEqual(f.insideNavigation.getSnapshot(), inside);
    assert.equal(f.scope.approaches, 0); assert.equal(f.scope.overviews, overviews);
    assert.equal(f.scope.mountClears, clears); assert.equal(f.scope.mountedSurface, surface);
  } finally { f.destroy(); }
});
