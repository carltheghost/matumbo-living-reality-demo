import test from 'node:test';
import assert from 'node:assert/strict';
import { element, UiEvent } from './dom-adapter.mjs';
import { mountReality25Bridge } from '../src/render/reality-25-bridge.js';

function setup(t, { available = true, rejects = false, search = '' } = {}) {
  const doc = element('document'); doc.ownerDocument = doc;
  doc.head = element('head', doc); doc.body = element('body', doc); doc.append(doc.head, doc.body);
  let canvasAllocations = 0;
  doc.createElement = tag => { if (tag === 'canvas') canvasAllocations++; return element(tag, doc); };
  const win = element('window', doc); win.document = doc; doc.defaultView = win;
  win.location = { search }; const timers = new Map(); let nextTimer = 0;
  win.setTimeout = fn => { timers.set(++nextTimer, fn); return nextTimer; }; win.clearTimeout = id => timers.delete(id);
  const calls = [], neighbor = { id: 'academy', open: true, pinned: true, state: { note: 'retain me' } };
  const originalNeighbor = structuredClone(neighbor), hostRoot = element('native-reading-surface', doc); doc.body.append(hostRoot);
  const assembly = element('section', doc), directory = element('aside', doc); assembly.id = 'reality-assembly';
  directory.hidden = true; const find = element('button', doc), closeDirectory = element('button', doc);
  find.setAttribute('data-directory-toggle', ''); closeDirectory.setAttribute('data-directory-close', '');
  find.addEventListener('click', () => { directory.hidden = false; });
  closeDirectory.addEventListener('click', () => { directory.hidden = true; });
  assembly.append(find, directory); directory.append(closeDirectory); doc.body.append(assembly);
  const originalQuery = assembly.querySelector.bind(assembly);
  assembly.querySelector = selector => selector === '.assembly-directory' ? directory : originalQuery(selector);
  let mounted = null, isAvailable = available;
  const host = {
    getFeatureObject(id) { calls.push(['owner', id]); return id === 'reality-lens' ? { root: hostRoot } : null; },
    focusFeature(id) { calls.push(['focus', id]); return true; },
    mountFeatureSurface(id, panel) {
      calls.push(['attach', id]); if (rejects) return false;
      mounted = { id, panel }; hostRoot.append(panel); panel.setAttribute('data-lens-surface-attached', 'true');
      doc.dispatchEvent(new UiEvent('matumbo:reality-lens-surface-attachment', { detail: { panelId: panel.id, attached: true } }));
      return true;
    },
    clearFeatureSurface() {
      calls.push(['clear', mounted?.id]);
      const previous = mounted; mounted = null;
      if (previous?.panel) {
        doc.body.append(previous.panel); previous.panel.removeAttribute('data-lens-surface-attached');
        doc.dispatchEvent(new UiEvent('matumbo:reality-lens-surface-attachment', { detail: { panelId: previous.panel.id, attached: false } }));
      }
      return true;
    },
  };
  const api = mountReality25Bridge({ documentRoot: doc, windowRoot: win, getAssembly: () => isAvailable ? host : null });
  t.after(() => api.destroy());
  const q = selector => { const found = doc.querySelector(selector); assert.ok(found, `missing ${selector}`); return found; };
  return { api, doc, win, host, calls, neighbor, originalNeighbor, timers, q, directory,
    get canvasAllocations() { return canvasAllocations; },
    setAvailable(value) { isAvailable = value; },
    takeReadingSurface() { host.clearFeatureSurface(); mounted = { id: 'academy', panel: null }; },
  };
}

test('page load is dormant and command-deck open attaches one field to the existing Lens owner', async t => {
  const c = setup(t);
  assert.equal(c.api.getSnapshot().state, 'idle'); assert.equal(c.api.getSnapshot().loaded, false);
  assert.equal(c.doc.querySelector('#matumbo-reality25'), null);
  assert.deepEqual(c.calls, []); assert.equal(c.timers.size, 0); assert.equal(c.canvasAllocations, 0);
  await c.q('[data-directory-toggle]').click();
  assert.equal(c.q('#matumbo-reality25-launcher').parentNode, c.directory);
  assert.equal(c.q('#matumbo-reality25-launcher').getClientRects().length, 1);
  await c.q('#matumbo-reality25-launcher').click();
  assert.equal(c.api.getSnapshot().state, 'attached'); assert.equal(c.api.getSnapshot().opened, true);
  assert.equal(c.q('#matumbo-reality25').parentNode.tagName, 'NATIVE-READING-SURFACE');
  assert.equal(c.directory.hidden, true);
  assert.equal(c.api.getSnapshot().field.realities.length, 18);
  assert.equal(c.api.getSnapshot().projection, 'existing-reality-lens-surface');
  assert.equal(c.api.getSnapshot().simulation, true);
  assert.equal(c.api.open(), true); assert.equal(c.calls.filter(call => call[0] === 'attach').length, 1);
  assert.equal(c.canvasAllocations, 0); assert.equal(c.doc.querySelectorAll('canvas').length, 0);
  assert.deepEqual(c.neighbor, c.originalNeighbor);
});

test('real mounted fold and pulse handlers report model receipts and preserve state across close/reopen', async t => {
  const c = setup(t); c.api.open();
  const before = c.api.getSnapshot().field;
  await c.q('[data-fold]').click();
  const fold = JSON.parse(c.q('[data-output]').textContent);
  assert.equal(fold.type, 'fold'); assert.equal(fold.from, 'R07'); assert.equal(fold.to, 'R18');
  await c.q('[data-pulse]').click();
  const pulse = JSON.parse(c.q('[data-output]').textContent);
  assert.equal(pulse.type, 'pulse'); assert.match(pulse.id, /^evt_R07_/);
  await c.q('[data-reality="R07"]').click();
  assert.equal(c.api.getSnapshot().field.session.currentRealityId, 'R07');
  await c.q('[data-step]').click(); assert.equal(JSON.parse(c.q('[data-output]').textContent).totalTicks, 9);
  await c.q('[data-trace]').click(); assert.deepEqual(JSON.parse(c.q('[data-output]').textContent).path, ['R01', 'R18']);
  const after = c.api.getSnapshot().field;
  assert.equal(after.edges.length, before.edges.length + 1);
  assert.equal(after.folds.length, before.folds.length + 1);
  assert.equal(after.realities.find(row => row.id === 'R07').events.length, 1);
  assert.equal(after.realities.find(row => row.id === 'R08').events.length, 0);
  await c.q('[data-close]').click();
  assert.equal(c.api.getSnapshot().opened, false); assert.equal(c.q('#matumbo-reality25').hidden, true);
  assert.equal(c.api.open(), true); assert.deepEqual(c.api.getSnapshot().field, after);
  await c.q('[data-nucleus]').click(); assert.equal(c.api.getSnapshot().field.session.currentRealityId, null);
  assert.equal(c.canvasAllocations, 0); assert.deepEqual(c.neighbor, c.originalNeighbor);
});

test('detaching to a neighbor hides the old panel and later Close does not clear that neighbor', async t => {
  const c = setup(t); c.api.open(); c.takeReadingSurface();
  const clears = c.calls.filter(call => call[0] === 'clear').length;
  assert.equal(c.api.getSnapshot().opened, false); assert.equal(c.q('#matumbo-reality25').hidden, true);
  await c.q('[data-fold]').click(); assert.equal(c.api.getSnapshot().field.folds.length, 1, 'detached controls cannot mutate state');
  c.api.close(); assert.equal(c.calls.filter(call => call[0] === 'clear').length, clears);
  assert.deepEqual(c.neighbor, c.originalNeighbor);
});

test('unavailable or rejected native hosts stay truthful and do not open a fallback renderer', t => {
  const absent = setup(t, { available: false });
  assert.equal(absent.api.open(), false); assert.equal(absent.api.getSnapshot().state, 'unavailable');
  assert.equal(absent.api.getSnapshot().loaded, false); assert.equal(absent.q('#matumbo-reality25-notice').hidden, false);
  assert.equal(absent.canvasAllocations, 0);
  absent.setAvailable(true); assert.equal(absent.api.open(), true); assert.equal(absent.q('#matumbo-reality25-notice').hidden, true);
  const rejected = setup(t, { rejects: true });
  assert.equal(rejected.api.open(), false); assert.equal(rejected.api.getSnapshot().opened, false);
  assert.equal(rejected.q('#matumbo-reality25').hidden, true); assert.equal(rejected.canvasAllocations, 0);
  assert.equal(rejected.calls.filter(call => call[0] === 'clear').length, 0);
});

test('Escape closes only this reading surface and page lifecycle releases its listeners', async t => {
  const c = setup(t); c.api.open();
  await c.q('[data-pulse]').fire('keydown', { key: 'Escape' });
  assert.equal(c.api.getSnapshot().opened, false); assert.deepEqual(c.neighbor, c.originalNeighbor);
  c.api.open(); await c.win.fire('pagehide', { persisted: true });
  assert.equal(c.api.getSnapshot().state, 'closed'); assert.equal(c.api.getSnapshot().loaded, true);
  c.api.open(); await c.win.fire('pagehide', { persisted: false });
  assert.equal(c.api.getSnapshot().state, 'destroyed'); assert.equal(c.api.open(), false);
  assert.equal(c.doc.querySelector('#matumbo-reality25'), null);
  assert.equal(c.doc.listenerCount(), 0); assert.equal(c.win.listenerCount(), 0);
});

test('only an explicit legacy route retries host readiness, and cancel stops its pending open', t => {
  const c = setup(t, { available: false, search: '?feature=reality-25' });
  assert.equal(c.timers.size, 1); assert.equal(c.api.getSnapshot().loaded, false);
  c.api.close(); assert.equal(c.timers.size, 0); c.setAvailable(true);
  assert.equal(c.api.getSnapshot().opened, false); assert.equal(c.canvasAllocations, 0);
});
