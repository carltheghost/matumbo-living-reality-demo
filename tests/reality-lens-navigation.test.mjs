import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { REALITY_LENS_GROUPS } from '../src/domains/reality-lens-engine.js';
import { createRealityTimeline } from '../src/domains/reality-timeline.js';
import { buildRealityAssemblyScene } from '../src/render/reality-assembly-scene.js';
import { createAssemblyEnvironmentVisibility } from '../src/render/assembly-environment-visibility.js';
import { FEATURE_ROUTE_CONTEXT_KEYS, featureNavigationUrl, resolveRealityLensSpaceRoute,
  createRealityLensNavigation, frameNativeRealityGroup } from '../src/render/reality-lens-navigation.js';

const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const assemblySource = await readFile(new URL('../src/render/reality-assembly.js', import.meta.url), 'utf8');

test('space links accept the six current native groups and reject mixed or ambiguous routes', () => {
  for (const { id } of REALITY_LENS_GROUPS) {
    assert.deepEqual(resolveRealityLensSpaceRoute(`?feature=reality-lens&space=${id}&build=reviewed`), { status: 'valid', spaceId: id });
  }
  assert.equal(resolveRealityLensSpaceRoute('?feature=rooms').status, 'absent');
  for (const query of ['space=agents', 'feature=rooms&space=agents', 'feature=reality-lens&space=unknown',
    'feature=reality-lens&space=agents&space=agents', 'feature=reality-lens&feature=reality-lens&space=agents',
    ...FEATURE_ROUTE_CONTEXT_KEYS.filter(key => key !== 'space').map(key => `feature=reality-lens&space=agents&${key}=old-owner`)]) {
    assert.equal(resolveRealityLensSpaceRoute(query).status, 'rejected', query);
  }
});

test('feature selection removes every stale owner argument and preserves deployment context', () => {
  const source = new URL('https://example.test/app/?build=tested&fresh=current#old-feature');
  for (const key of FEATURE_ROUTE_CONTEXT_KEYS) { source.searchParams.append(key, 'old'); source.searchParams.append(key, 'older'); }
  const next = featureNavigationUrl(source, 'rooms');
  assert.equal(next.origin, source.origin); assert.equal(next.pathname, source.pathname);
  assert.equal(next.searchParams.get('feature'), 'rooms'); assert.equal(next.searchParams.get('build'), 'tested');
  assert.equal(next.searchParams.get('fresh'), 'current'); assert.equal(next.hash, '');
  for (const key of FEATURE_ROUTE_CONTEXT_KEYS) assert.equal(next.searchParams.has(key), false, key);
  assert.equal(source.searchParams.getAll('space').length, 2, 'the existing address object is not mutated');
  assert.throws(() => featureNavigationUrl(source, 'rooms', 'agents'), /Unknown Reality Lens space/);
});

function sceneFixture() {
  const objects = [{ id: 'agent', shape: 'cube', position: [0, 1, 0] },
    { id: 'neural-mesh', shape: 'sphere', position: [8, 2, 0], locked: true },
    { id: 'rooms', shape: 'phone', position: [22, 0, 0], locked: true }];
  const timeline = createRealityTimeline({ objects });
  const parent = new THREE.Scene();
  const spatial = buildRealityAssemblyScene({ THREE, parent, features: objects.map(object => ({
    id: object.id, assemblyTier: 'tab', initialTabShape: object.shape, initialPosition: object.position, sources: [],
  })) });
  spatial.apply(timeline.getSnapshot()); spatial.layer.visible = true;
  const camera = new THREE.PerspectiveCamera(60, 390 / 844, .1, 1000);
  camera.position.set(36, 25, 110); const controls = { target: new THREE.Vector3(0, 2, 0), minDistance: .45, maxDistance: 220 };
  return { objects, timeline, parent, spatial, camera, controls, destroy: () => spatial.destroy() };
}

test('cold space restore, Back and Forward operate existing native groups without replacing timeline or roots', () => {
  const scene = sceneFixture(), calls = [], writes = [];
  let href = 'https://example.test/?feature=reality-lens&space=agents&build=reviewed';
  const windowRoot = { get location() { return new URL(href); }, history: {
    pushState(state, title, next) { writes.push({ state, href: String(next) }); href = String(next); },
  } };
  const roots = new Map([...scene.spatial.nodes].map(([id, node]) => [id, node.root]));
  const before = scene.timeline.getSnapshot();
  const assembly = { open: options => calls.push(['open', options]),
    openSpace(id, options) { calls.push(['space', id, options]); scene.spatial.focus(null); scene.spatial.setActiveGroup(id); },
    overview() { calls.push(['home']); scene.spatial.setActiveGroup(null); } };
  const navigator = { select: (...args) => calls.push(['select', ...args]), close: () => {}, setActive: (...args) => calls.push(['active', ...args]) };
  const navigation = createRealityLensNavigation({ getAssembly: () => assembly, getNavigator: () => navigator, windowRoot });
  try {
    assert.equal(navigation.restoreSpace(), true);
    assert.equal(scene.spatial.getSnapshot().activeGroupId, 'agents');
    assert.deepEqual(calls[0], ['select', 'reality-lens', 'popstate', { updateLocation: false }]);
    assert.equal(writes.length, 0, 'cold restore writes no history entry');
    navigation.navigateSpace('worlds'); navigation.navigateSpace('worlds');
    assert.equal(writes.length, 1, 'reselecting a group cannot add duplicate entries');
    assert.equal(new URL(writes[0].href).searchParams.get('build'), 'reviewed');
    href = 'https://example.test/?feature=reality-lens&space=agents&build=reviewed';
    navigation.restoreSpace(); assert.equal(scene.spatial.getSnapshot().activeGroupId, 'agents');
    href = writes[0].href; navigation.restoreSpace(); assert.equal(scene.spatial.getSnapshot().activeGroupId, 'worlds');
    href = 'https://example.test/?feature=reality-lens&space=invalid';
    navigation.restoreSpace(); assert.equal(scene.spatial.getSnapshot().activeGroupId, null);
    assert.equal(writes.length, 1, 'Back/Forward and rejected links never push history');
    assert.deepEqual(scene.timeline.getSnapshot(), before);
    for (const [id, root] of roots) assert.equal(scene.spatial.nodes.get(id).root, root);
    assert.ok(calls.filter(call => call[0] === 'select').every(call => ['popstate', 'space'].includes(call[2]) && call[3].updateLocation === false));
  } finally { scene.destroy(); }
});

test('native group framing fits actual Three geometry on phone and preserves neighboring objects', () => {
  const fixture = sceneFixture();
  try {
    const { spatial, camera, controls } = fixture;
    const roots = [...spatial.nodes.values()].map(node => ({ node, root: node.root, geometry: node.tabMesh.geometry,
      material: node.tabMesh.material, position: node.position.clone() }));
    const before = fixture.timeline.getSnapshot();
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 844, height: 390 }]) {
      const frame = frameNativeRealityGroup({ THREE, spatial, groupId: 'agents', camera, controls,
        viewportWidth: viewport.width, viewportHeight: viewport.height, safeTop: 84, safeBottom: 74, safeSide: 20 });
      assert.deepEqual(frame.memberIds, ['agent', 'neural-mesh']);
      assert.ok(frame.position.toArray().every(Number.isFinite)); assert.ok(frame.target.toArray().every(Number.isFinite));
      assert.equal(frame.capped, false); assert.ok(frame.distance > 0);
      const view = camera.clone(); view.aspect = viewport.width / viewport.height;
      view.position.copy(frame.position); view.lookAt(frame.target); view.updateProjectionMatrix(); view.updateMatrixWorld();
      // Every conservative native group bound fits the usable viewport.
      for (const x of [frame.bounds.min.x, frame.bounds.max.x]) for (const y of [frame.bounds.min.y, frame.bounds.max.y]) for (const z of [frame.bounds.min.z, frame.bounds.max.z]) {
        const point = new THREE.Vector3(x, y, z).project(view);
        const screen = { x: (point.x + 1) * viewport.width / 2, y: (1 - point.y) * viewport.height / 2 };
        assert.ok(screen.x >= 19 && screen.x <= viewport.width - 19, JSON.stringify(screen));
        assert.ok(screen.y >= 83 && screen.y <= viewport.height - 73, JSON.stringify(screen));
      }
    }
    assert.deepEqual(fixture.timeline.getSnapshot(), before);
    for (const record of roots) {
      assert.equal(record.node.root, record.root); assert.equal(record.node.tabMesh.geometry, record.geometry);
      assert.equal(record.node.tabMesh.material, record.material); assert.deepEqual(record.node.position, record.position);
    }
  } finally { fixture.destroy(); }
});

test('Assembly floor visibility preserves prior mixed state, scene parentage and interior geometry', () => {
  const scene = new THREE.Scene(), floor = new THREE.GridHelper(), ring = new THREE.Object3D(), interior = new THREE.Object3D();
  ring.visible = false; scene.add(floor, ring, interior);
  const visibility = createAssemblyEnvironmentVisibility([floor, ring]);
  const children = [...scene.children], material = floor.material;
  visibility.setActive(true); assert.equal(floor.visible, false); assert.equal(ring.visible, false); assert.equal(interior.visible, true);
  floor.visible = true; visibility.enforce(); assert.equal(floor.visible, false, 'an older feature handoff cannot reintroduce the outer floor');
  visibility.setActive(true); visibility.setActive(false);
  assert.equal(floor.visible, true); assert.equal(ring.visible, false, 'repeated activation does not overwrite the restoration baseline');
  assert.deepEqual(scene.children, children); assert.equal(floor.material, material); assert.equal(interior.visible, true);
  assert.equal(visibility.enforce(), false); floor.dispose();
});

test('the production popstate handler restores sports evidence without a provider refresh or history rewrite', () => {
  const start = main.indexOf("globalThis.addEventListener?.('popstate', () => {");
  assert.ok(start >= 0);
  const end = main.indexOf("\nif (new URLSearchParams(globalThis.location?.search ?? '').get('panel') === 'asset-market')", start);
  assert.ok(end > start);
  let handler; const calls = [];
  const context = { URLSearchParams, location: { search: '?panel=sports-events&record=existing' },
    authenticatedReceiverWorld: false,
    addEventListener: (event, fn) => { handler = fn; }, realityLensNavigation: { restoreSpace: () => false },
    CONTRACTS_MARKETS_DRAFT_ROUTE_PARAM: 'draft', CONTRACTS_MARKETS_CONTRACT_ROUTE_PARAM: 'contract', CONTRACTS_MARKETS_GRAPH_ROUTE_PARAM: 'graph',
    parseSportsSourceReturnRoute: () => ({ strict: true, valid: true, requestedRecordId: 'existing', reason: null }),
    openSportsEvents: (...args) => calls.push(args), featureNavigator: {},
  };
  runInNewContext(main.slice(start, end), context); handler();
  assert.equal(calls.length, 1); assert.equal(calls[0][0], 'popstate'); assert.equal(calls[0][1], false);
  assert.equal(calls[0][2].recordId, 'existing'); assert.equal(calls[0][2].sourceReturn, true);
  context.realityLensNavigation.restoreSpace = () => true; handler();
  assert.equal(calls.length, 1, 'a handled native space cannot fall through to a specialized provider route');
});

test('production Assembly group callbacks preserve current roots and opt out of history on restore', () => {
  const start = assemblySource.indexOf('  function exploreGroup('), end = assemblySource.indexOf('  function toggle()', start);
  const calls = [], record = { open: false, label: 'Agents', children: {}, header: { setAttribute() {} }, section: {} };
  const frame = { target: { native: 'target' }, position: { native: 'camera' } };
  const scope = { catalogSections: new Map([['agents', record]]), active: true, activeLensGroup: null,
    tracking: { cancel: reason => calls.push(['cancel', reason]) }, clearFeatureSurface: () => calls.push(['clear-surface']),
    prepareFeatureNavigation: id => calls.push(['prepare-surfaces', id]),
    spatial: { focus: id => calls.push(['focus', id]), setActiveGroup: id => calls.push(['group', id]) },
    setDirectory: value => calls.push(['directory', value]), root: { classList: { contains: () => false } },
    all: () => [], livingReadingInsets: () => ({}), frameNativeRealityGroup: () => frame,
    THREE, camera: {}, controls: {}, innerWidth: 390, innerHeight: 844,
    onFrame: () => calls.push(['frame']), onSpaceNavigate: id => calls.push(['route', id]), render: () => {}, say: () => {},
  };
  runInNewContext(assemblySource.slice(start, end) + '\nglobalThis.openSpace=exploreGroup;', scope);
  assert.equal(scope.openSpace('agents', { updateLocation: false }), true);
  assert.equal(scope.activeLensGroup, 'agents'); assert.equal(scope.focusTarget, frame.target);
  assert.equal(calls.some(call => call[0] === 'route'), false);
  assert.equal(calls.some(call => call[0] === 'clear-surface'), false, 'group navigation retains live feature owners');
  assert.ok(calls.some(call => call[0] === 'prepare-surfaces' && call[1] === null));
  const beforeNavigation = calls.length;
  assert.equal(scope.openSpace('agents'), true); assert.deepEqual(calls[beforeNavigation], ['route', 'agents'], 'the previous owner closes before native group presentation');
  const before = calls.length; assert.equal(scope.openSpace('unknown'), false); assert.equal(calls.length, before);
});

test('the production generic Gateway URL opens its owner without reading a public provider', () => {
  const start = main.indexOf("if (new URLSearchParams(globalThis.location?.search ?? '').get('feature') === 'gateway') {");
  const end = main.indexOf('const socialLaunchQuery', start);
  assert.ok(start > 0 && end > start);
  const calls = [];
  runInNewContext(main.slice(start, end), { URLSearchParams, location: { search: '?feature=gateway' },
    openLivePublicStatus: (...args) => calls.push(args) });
  assert.deepEqual(calls, [['url', false]]);
  const explicitStart = main.indexOf('const liveStatusRouteQuery = '), explicitEnd = main.indexOf('const sportsRouteQuery = ', explicitStart);
  assert.ok(explicitStart > 0 && explicitEnd > explicitStart);
  runInNewContext(main.slice(explicitStart, explicitEnd), { URLSearchParams,
    location: { search: '?panel=live-status&live=all' }, openLivePublicStatus: (...args) => calls.push(args) });
  assert.equal(calls[1][0], 'url'); assert.equal(calls[1][1], true); assert.equal(calls[1][2].all, true);
});

test('Person handoff and cold Person URL leave the existing Person renderer as the sole active owner', () => {
  const start = main.indexOf("    if (feature.id === 'person') {"), end = main.indexOf("    if (feature.id === 'agent') {", start);
  assert.ok(start > 0 && end > start);
  const block = main.slice(start, end), calls = [];
  const assembly = { active: true, close() { this.active = false; calls.push('assembly-close'); },
    open() { this.active = true; calls.push('assembly-open'); }, setInspectorVisible() {} };
  const person = { active: false, open() { this.active = true; calls.push('person-open'); } };
  const context = Object.fromEntries([...block.matchAll(/([A-Za-z_$][\w$]*)\?\./g)].map(match => [match[1], null]));
  Object.assign(context, { URLSearchParams, location: { search: '?feature=person', hash: '' },
    feature: { id: 'person' }, method: 'button', preserveCubeSubstrate: false,
    realityAssembly: assembly, personStudio: person, setRealityLens() {},
    featureNavigator: { close() {}, getSnapshot: () => ({ activeId: 'person' }) } });
  const helperStart = main.indexOf('function closeUnretainedFeaturePanel(');
  const helperEnd = main.indexOf('\n}', helperStart) + 2;
  assert.ok(helperStart > 0 && helperEnd > helperStart);
  runInNewContext(main.slice(helperStart, helperEnd) + '\nfunction enterPerson(){' + block + '}\nenterPerson();', context);
  assert.deepEqual(calls, ['assembly-close', 'person-open']);
  assert.equal(assembly.active, false); assert.equal(person.active, true);
  const bootStart = main.indexOf('const cleanRealityLanding = '), bootEnd = main.indexOf('renderer.setAnimationLoop(animate);', bootStart);
  assert.ok(bootStart > 0 && bootEnd > bootStart);
  Object.assign(context, { setBlockWorldPresentation() {}, exposeRealityAssemblyFeaturePanel: () => false,
    authenticatedReceiverWorld: false, realityLensNavigation: { restoreSpace: () => false } });
  runInNewContext(main.slice(bootStart, bootEnd), context);
  assert.deepEqual(calls, ['assembly-close', 'person-open'], 'cold URL setup must not reactivate Assembly over Person');
  for (const id of ['rooms', 'gateway', 'asset-token', 'reality-lens']) {
    let opened = null;
    const other = { ...context, location: { search: `?feature=${id}`, hash: '' },
      featureNavigator: { getSnapshot: () => ({ activeId: id }) },
      realityAssembly: { open: options => { opened = options; }, setInspectorVisible() {} } };
    runInNewContext(main.slice(bootStart, bootEnd), other);
    assert.equal(opened.lensMode, true);
    assert.equal(opened.featureId, id === 'reality-lens' ? null : id, 'ordinary routes retain their original native feature owner');
  }
});
