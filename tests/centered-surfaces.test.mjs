import test from 'node:test';
import assert from 'node:assert/strict';
import { TabEngine } from '../src/render/tab-engine.js';
import { initTabDock } from '../src/render/tab-registry.js';
import {
  clampSurface,
  clampDepth,
  depthScale,
  depthBrightness,
  composePanelTransform,
  collectPanelDescriptors,
  panelTitle,
  isPanelVisible,
  PANEL_DEPTH_MIN,
  PANEL_DEPTH_MAX,
  mountCenteredSurfaces,
} from '../src/render/centered-surfaces.js';

test('feature panels stay in reach on desktop and phone', () => {
  assert.deepEqual(clampSurface(-50, 2000, 300, 500, 390, 844), { x: 8, y: 302 });
  assert.deepEqual(clampSurface(400, 200, 520, 500, 1440, 900), { x: 400, y: 200 });
  assert.deepEqual(clampSurface(-30, -30, 900, 900, 320, 600), { x: 8, y: 8 });
});

test('depth clamps to the simulated space bounds', () => {
  assert.equal(clampDepth(0), 0);
  assert.equal(clampDepth(200), 200);
  assert.equal(clampDepth(-2000), PANEL_DEPTH_MIN);
  assert.equal(clampDepth(2000), PANEL_DEPTH_MAX);
  assert.equal(clampDepth(NaN), 0);
  assert.equal(clampDepth('far'), 0);
});

test('depth scale grows closer panels and shrinks farther ones', () => {
  assert.equal(depthScale(0), 1);
  assert.ok(depthScale(500) > 1.5, 'closer panel grows');
  assert.ok(depthScale(-800) < 0.7, 'farther panel shrinks');
  assert.ok(depthScale(250) > depthScale(0) && depthScale(0) > depthScale(-250), 'monotonic in depth');
});

test('depth brightness stays a subtle cue', () => {
  assert.equal(depthBrightness(0), 1);
  assert.ok(depthBrightness(500) > 1 && depthBrightness(500) <= 1.12);
  assert.ok(depthBrightness(-800) < 1 && depthBrightness(-800) >= 0.75);
});

test('panel transform composes translate and depth scale', () => {
  const t = composePanelTransform(10, 20, 0);
  assert.match(t, /translate3d\(10\.0px, 20\.0px, 0px\) scale\(1\.0000\)/);
  const deep = composePanelTransform(10, 20, -800);
  assert.ok(deep.includes('scale(0.6364)'), `far depth shrinks: ${deep}`);
});

test('panel discovery collects asides plus overlay extras without duplicates', () => {
  const aside1 = { id: 'arena-games-console', tagName: 'ASIDE' };
  const aside2 = { id: 'intent-timeline', tagName: 'ASIDE' };
  const gesture = { id: 'gesture-input-panel', tagName: 'SECTION' };
  const doc = {
    querySelectorAll: (sel) => (sel === 'aside' ? [aside1, aside2, aside1] : []),
    getElementById: (id) => ({ 'gesture-input-panel': gesture }[id] || null),
  };
  const found = collectPanelDescriptors(doc).map((d) => d.id);
  assert.deepEqual(found, ['arena-games-console', 'intent-timeline', 'gesture-input-panel']);
});

test('panel titles prefer aria-label, then heading, then id', () => {
  assert.equal(panelTitle({ getAttribute: (k) => (k === 'aria-label' ? 'Mission Control feature navigator' : null), querySelector: () => null, id: 'feature-shell' }), 'Mission Control feature navigator');
  assert.equal(panelTitle({ getAttribute: () => null, querySelector: (s) => (s === 'h2, h3' ? { textContent: '  Intent Timeline ' } : null), id: 'intent-timeline' }), 'Intent Timeline');
  assert.equal(panelTitle({ getAttribute: () => null, querySelector: () => null, id: 'hint' }), 'Hint');
  assert.equal(panelTitle(null), 'Panel');
});

test('tracking controller retains its own source panel instead of receiving floating grips',()=>{
  const owned={id:'hand-lens-panel',getAttribute:key=>key==='data-controller-owned'?'tracking':null};
  const ordinary={id:'ordinary-panel',getAttribute:()=>null};
  const doc={querySelectorAll:selector=>selector==='aside'?[owned,ordinary]:[],getElementById:()=>null};
  assert.deepEqual(collectPanelDescriptors(doc).map(row=>row.id),['ordinary-panel']);
});

test('voice and tracking descendants remain under their controller while View stays discoverable',()=>{
  for(const kind of ['voice','tracking']){
    const owned={id:`${kind}-panel`,getAttribute:key=>key==='data-controller-owned'?kind:null};
    const child={id:`${kind}-child`,parentNode:owned,getAttribute:()=>null};
    const toolbar={id:'assembly-view-controls',getAttribute:key=>key==='data-floating-panel'?'true':null};
    const doc={querySelectorAll:selector=>selector==='aside'?[owned,child]:[toolbar,child],getElementById:()=>null};
    assert.deepEqual(collectPanelDescriptors(doc).map(row=>row.id),['assembly-view-controls']);
  }
});

test('panel visibility honors hidden, shell class, details open, and display', () => {
  const view = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  assert.equal(isPanelVisible({ hidden: true, id: 'a', tagName: 'ASIDE' }, view), false);
  assert.equal(isPanelVisible({ hidden: false, id: 'a', tagName: 'ASIDE' }, view), true);
  const shellOpen = { hidden: false, id: 'feature-shell', tagName: 'ASIDE', classList: { contains: (c) => c === 'open' } };
  assert.equal(isPanelVisible(shellOpen, view), true);
  const shellClosed = { hidden: false, id: 'feature-shell', tagName: 'ASIDE', classList: { contains: () => false } };
  assert.equal(isPanelVisible(shellClosed, view), false);
  assert.equal(isPanelVisible({ hidden: false, id: 'media-preview', tagName: 'DETAILS', open: true }, view), true);
  assert.equal(isPanelVisible({ hidden: false, id: 'media-preview', tagName: 'DETAILS', open: false }, view), false);
  const gone = { hidden: false, id: 'asset-launch', tagName: 'ASIDE' };
  assert.equal(isPanelVisible(gone, { getComputedStyle: () => ({ display: 'none', visibility: 'visible' }) }), false);
});

/* ------------------------------------------------------------------ */
/* Fake-DOM integration smoke test for the full manager.              */
/* ------------------------------------------------------------------ */

class FakeClassList {
  constructor() { this.s = new Set(); }
  add(...c) { for (const x of c) this.s.add(x); }
  remove(...c) { for (const x of c) this.s.delete(x); }
  contains(c) { return this.s.has(c); }
}
class FakeStyle {
  constructor() { this._cssText = ''; }
  get cssText() { return this._cssText; }
  setProperty(name,value){this[name]=String(value);}
  removeProperty(name){delete this[name];}
  set cssText(v) { this._cssText = String(v); }
}
let __nextPid = 1;
class FakeElement {
  constructor(tag, id) {
    this.tagName = String(tag).toUpperCase();
    this.id = id || '';
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.hidden = false;
    this.open = false;
    this.classList = new FakeClassList();
    this.style = new FakeStyle();
    this._listeners = {};
    this._rect = { left: 0, top: 0, width: 200, height: 150 };
    this._pid = __nextPid++;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  removeAttribute(k) { delete this.attributes[k]; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  prepend(c) { c.parentNode = this; this.children.unshift(c); return c; }
  insertBefore(c, ref) { c.parentNode = this; const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  after(...cs) {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    cs.forEach((c, k) => { c.parentNode = this.parentNode; this.parentNode.children.splice(i + 1 + k, 0, c); });
  }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  get firstChild() { return this.children[0] || null; }
  querySelector(sel) {
    const tags = sel.split(',').map((s) => s.trim().toLowerCase());
    const walk = (el) => {
      for (const c of el.children) {
        if (tags.includes(c.tagName.toLowerCase())) return c;
        const hit = walk(c);
        if (hit) return hit;
      }
      return null;
    };
    return walk(this);
  }
  querySelectorAll(sel) {
    if (sel === 'aside') return this._asides || [];
    return [];
  }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  removeEventListener(type, fn) {
    const l = this._listeners[type];
    if (!l) return;
    const i = l.indexOf(fn);
    if (i >= 0) l.splice(i, 1);
  }
  dispatch(type, props = {}) {
    const e = { type, target: this, preventDefault() {}, ...props };
    for (const fn of [...(this._listeners[type] || [])]) fn(e);
    return e;
  }
  setPointerCapture() {}
  getBoundingClientRect() { return { ...this._rect }; }
}

function makeHarness({ narrow = false, shellOpen = true } = {}) {
  const rafQueue = [];
  const moInstances = [];
  const storage = new Map();
  const docEl = new FakeElement('html');
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  docEl.appendChild(head); docEl.appendChild(body);

  const aside1 = new FakeElement('aside', 'arena-games-console');
  aside1._rect = { left: 900, top: 145, width: 420, height: 500 };
  const h2 = new FakeElement('h2'); h2.textContent = 'ARENA / Game Lab';
  aside1.appendChild(h2);
  const aside2 = new FakeElement('aside', 'intent-timeline');
  aside2._rect = { left: 900, top: 145, width: 420, height: 300 };
  aside2.hidden = true;
  const shell = new FakeElement('aside', 'feature-shell');
  shell._rect = { left: 20, top: 107, width: 460, height: 700 };
  shell.setAttribute('aria-label', 'Mission Control feature navigator');
  if (shellOpen) shell.classList.add('open');
  const hint = new FakeElement('div', 'hint');
  hint._rect = { left: 620, top: 850, width: 200, height: 30 };
  for (const el of [aside1, aside2, shell, hint]) body.appendChild(el);

  const asides = [aside1, aside2, shell];
  const docListeners = {};
  const doc = {
    head, documentElement: docEl, body,
    createElement: (tag) => new FakeElement(tag),
    querySelectorAll: (sel) => (sel === 'aside' ? [...asides] : []),
    getElementById: (id) => ({ hint }[id] || null),
    addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener: (type, fn) => { docListeners[type] = (docListeners[type] || []).filter((entry) => entry !== fn); },
    dispatchEvent: (event) => { for (const fn of [...(docListeners[event.type] || [])]) fn(event); },
  };
  const view = {
    innerWidth: 1440, innerHeight: 900,
    matchMedia: () => ({ matches: narrow, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    addEventListener() {}, removeEventListener() {},
    MutationObserver: class { constructor(cb) { this.cb = cb; moInstances.push(this); } observe() {} disconnect() {} },
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)) },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  };
  return {
    doc, view, rafQueue, moInstances, storage, aside1, aside2, shell, hint,
    addPanel(el){asides.push(el);body.appendChild(el);this.mutate(body,{type:'childList'});},
    removePanel(el){asides.splice(asides.indexOf(el),1);el.remove();this.mutate(body,{type:'childList'});},
    flushRaf() { while (rafQueue.length) rafQueue.shift()(); },
    mutate(target, attrs = {}) {
      for (const mo of moInstances) mo.cb([{ target, ...attrs }], mo);
    },
    dispatchDoc(event) { doc.dispatchEvent(event); },
    gripOf(el) { return el.children.find((c) => c.className === 'surface-grip') || null; },
    toggleOf(el) { const g = this.gripOf(el); return g ? g.children.find((c) => c.className === 'surface-grip-toggle') : null; },
  };
}

test('desktop mount adds grips, places visible panels small, and leaves hidden panels alone', () => {
  const h = makeHarness();
  const destroy = mountCenteredSurfaces(h.doc, h.view);
  assert.ok(h.gripOf(h.aside1), 'visible console gets a grip');
  assert.ok(h.gripOf(h.shell), 'feature shell gets a grip');
  const centerPanel = h.gripOf(h.aside1).children.find((child) => child.className === 'surface-grip-center');
  assert.equal(centerPanel.textContent, 'Center panel', 'center control names the panel, not the 3D object');
  assert.equal(centerPanel.title, 'Return this panel to its designed position');
  assert.equal(h.gripOf(h.hint), null, 'hint has no grip chrome');
  assert.equal(h.aside1.getAttribute('data-panel-space'), 'managed');
  h.flushRaf();
  assert.equal(h.aside1.style.position, 'fixed');
  assert.match(h.aside1.style.transform, /translate3d\(900\.0px, 145\.0px/);
  assert.equal(h.aside1.getAttribute('data-compact'), 'true', 'opens small by default');
  assert.equal(h.aside2.style.position, undefined, 'hidden panel is not placed until opened');
  destroy();
});

test('the native assembly inspector keeps its own shape disclosure when ordinary panels are discovered', () => {
  const h = makeHarness();
  const inspector = new FakeElement('aside');
  inspector.classList.add('assembly-inspector');
  inspector.setAttribute('data-controller-owned', 'reality-inspector');
  inspector.hidden = true;
  const shapeControl = new FakeElement('select');
  inspector.appendChild(shapeControl);
  h.addPanel(inspector);
  const destroy = mountCenteredSurfaces(h.doc, h.view);
  h.flushRaf();
  assert.equal(inspector.getAttribute('data-panel-space'), null, 'managed overlays are hidden by assembly-mode CSS, so this native owner must not be claimed');
  assert.equal(h.gripOf(inspector), null);
  inspector.hidden = false;
  h.mutate(inspector);
  h.flushRaf();
  assert.equal(inspector.hidden, false);
  assert.equal(inspector.getAttribute('data-panel-space'), null);
  assert.equal(inspector.getAttribute('data-compact'), null);
  assert.equal(shapeControl.parentNode, inspector);
  assert.equal(inspector.style.position, undefined, 'the inspector keeps the assembly projection');
  assert.equal(h.aside1.getAttribute('data-panel-space'), 'managed', 'ordinary overlays retain their existing behavior');
  destroy();
});

test('opening a hidden panel places it small; tap toggles materialize; drag moves it', () => {
  const h = makeHarness();
  mountCenteredSurfaces(h.doc, h.view);
  h.flushRaf();
  // Open the hidden timeline via a hidden-attribute mutation.
  h.aside2.hidden = false;
  h.mutate(h.aside2);
  h.flushRaf();
  assert.equal(h.aside2.style.position, 'fixed');
  assert.equal(h.aside2.getAttribute('data-compact'), 'true');

  const toggle = h.toggleOf(h.aside2);
  assert.ok(toggle, 'grip toggle exists');
  // Tap (no movement) materializes the panel.
  toggle.dispatch('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100, shiftKey: false });
  toggle.dispatch('pointerup', { pointerId: 1, clientX: 101, clientY: 100, shiftKey: false });
  assert.equal(h.aside2.getAttribute('data-compact'), null, 'tap expands the panel');
  // Drag moves it in the plane.
  const before = h.aside2.style.transform;
  toggle.dispatch('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100, shiftKey: false });
  toggle.dispatch('pointermove', { pointerId: 2, clientX: 160, clientY: 140 });
  toggle.dispatch('pointerup', { pointerId: 2, clientX: 160, clientY: 140, shiftKey: false });
  assert.notEqual(h.aside2.style.transform, before, 'drag changes the transform');
  assert.match(h.aside2.style.transform, /translate3d\(960\.0px, 185\.0px/);
  // Wheel over the grip travels in depth.
  toggle.dispatch('wheel', { deltaY: -100 });
  assert.match(h.aside2.style.transform, /scale\(1\.09/);
  // Shift-drag also travels in depth.
  toggle.dispatch('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 100, clientY: 200, shiftKey: true });
  toggle.dispatch('pointermove', { pointerId: 3, clientX: 100, clientY: 100 });
  toggle.dispatch('pointerup', { pointerId: 3, clientX: 100, clientY: 100, shiftKey: true });
  assert.match(h.aside2.style.transform, /scale\(1\.2963\)/);
});

test('Reality Lens feature handoff expands only the explicitly opened panel', () => {
  const h = makeHarness();
  const destroy = mountCenteredSurfaces(h.doc, h.view);
  h.flushRaf();
  h.aside2.hidden = false;
  h.mutate(h.aside2);
  h.flushRaf();
  assert.equal(h.aside2.getAttribute('data-compact'), 'true');
  h.dispatchDoc({
    type: 'matumbo:reality-lens-materialize',
    detail: { panelId: h.aside2.id },
  });
  assert.equal(h.aside2.getAttribute('data-compact'), null, 'the selected feature panel is expanded for interaction');
  assert.equal(h.aside1.getAttribute('data-compact'), 'true', 'other panels remain compact');
  destroy();
});

test('the 2D surface manager releases an active feature panel while its object owns the transform', () => {
  const h = makeHarness();
  const destroy = mountCenteredSurfaces(h.doc, h.view);
  h.flushRaf();
  const lensTransform = h.aside1.style.transform;
  h.dispatchDoc({ type: 'matumbo:reality-lens-surface-attachment', detail: { panelId: h.aside1.id, attached: true } });
  assert.equal(h.aside1.getAttribute('data-panel-space'), null, '2D transforms are removed while the panel is attached to its object');
  h.mutate(h.aside1);
  h.flushRaf();
  assert.equal(h.aside1.style.transform, lensTransform, 'visibility mutations do not overwrite its 3D transform');
  h.dispatchDoc({ type: 'matumbo:reality-lens-surface-attachment', detail: { panelId: h.aside1.id, attached: false } });
  assert.equal(h.aside1.getAttribute('data-panel-space'), 'managed', 'ordinary panel handling resumes when it leaves the object');
  destroy();
});

test('a Reality Lens surface attached before the panel manager starts remains expanded on its object', () => {
  const h = makeHarness();
  h.aside1.classList.add('reality-lens-feature-panel');
  h.aside1.setAttribute('data-lens-surface-attached', 'true');
  // Reproduce the direct-feature-link startup order: assembly attaches the
  // live panel first, then the document-wide panel manager scans the page.
  h.aside1.setAttribute('data-panel-space', 'managed');
  h.aside1.setAttribute('data-compact', 'true');
  const destroy = mountCenteredSurfaces(h.doc, h.view);

  assert.equal(h.gripOf(h.aside1), null, 'an object-owned panel gets no floating-window grip');
  assert.equal(h.aside1.getAttribute('data-panel-space'), null, 'the manager does not restore a 2D layer');
  assert.equal(h.aside1.getAttribute('data-compact'), null, 'the live object contents stay visible');
  assert.equal(h.aside1.style.position, undefined, 'the manager does not overwrite the object transform');

  h.dispatchDoc({ type: 'matumbo:reality-lens-surface-attachment', detail: { panelId: h.aside1.id, attached: false } });
  assert.ok(h.gripOf(h.aside1), 'the regular grip is added only after the panel leaves its object');
  assert.equal(h.aside1.getAttribute('data-panel-space'), 'managed');
  h.flushRaf();
  assert.equal(h.aside1.style.position, 'fixed', 'ordinary panel placement resumes on detach');
  destroy();
});

test('positions persist across mounts via the panel space store', async () => {
  const h = makeHarness();
  mountCenteredSurfaces(h.doc, h.view);
  h.flushRaf();
  const toggle = h.toggleOf(h.aside1);
  toggle.dispatch('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100, shiftKey: false });
  toggle.dispatch('pointermove', { pointerId: 1, clientX: 200, clientY: 200 });
  toggle.dispatch('pointerup', { pointerId: 1, clientX: 200, clientY: 200, shiftKey: false });
  await new Promise((r) => setTimeout(r, 300)); // persist debounce
  const raw = h.storage.get('matumbo.panelSpace.v1');
  assert.ok(raw, 'store written');
  const saved = JSON.parse(raw)['arena-games-console'];
  assert.deepEqual([saved.x, saved.y], [1000, 245]);
});

test('narrow viewports stay inert so the mobile panel manager owns layout', () => {
  const h = makeHarness({ narrow: true });
  const destroy = mountCenteredSurfaces(h.doc, h.view);
  assert.equal(h.gripOf(h.aside1), null, 'no grip injected on mobile');
  assert.equal(h.aside1.getAttribute('data-panel-space'), null, 'no spatial takeover on mobile');
  destroy();
});

test('a panel that opens before layout is ready is chipped immediately and placed on retry', async () => {
  const h = makeHarness();
  mountCenteredSurfaces(h.doc, h.view);
  h.flushRaf();
  // Simulate layout not being ready yet (zero rect at open time).
  h.aside2._rect = { left: 0, top: 0, width: 0, height: 0 };
  h.aside2.hidden = false;
  h.mutate(h.aside2);
  h.flushRaf();
  assert.equal(h.aside2.getAttribute('data-compact'), 'true', 'chipped from the first visible frame');
  assert.equal(h.aside2.style.position, undefined, 'not placed while layout is missing');
  // Layout arrives later: the retry loop places it without another signal.
  // (The fake harness queues rAF manually, so flush between backoff ticks.)
  h.aside2._rect = { left: 900, top: 145, width: 420, height: 300 };
  for (let i = 0; i < 6 && h.aside2.style.position !== 'fixed'; i++) {
    await new Promise((r) => setTimeout(r, 200));
    h.flushRaf();
  }
  assert.equal(h.aside2.style.position, 'fixed', 'placed once layout is ready');
  assert.equal(h.aside2.getAttribute('data-compact'), 'true', 'still small after placement');
});

test('expanded panels are capped at 80vw/80vh so the world stays visible', () => {
  const h = makeHarness();
  mountCenteredSurfaces(h.doc, h.view);
  const styleEl = h.doc.head.children.find((c) => c.tagName === 'STYLE' && c.getAttribute('data-panel-space-style') === 'true');
  assert.ok(styleEl, 'panel space style injected');
  assert.match(styleEl.textContent, /max-width:min\(80vw/, 'expanded width capped at 80vw');
  assert.match(styleEl.textContent, /max-height:80vh/, 'expanded height capped at 80vh');
});


test('resize, arrange and close affect only the selected window and retain its live layout', async()=>{
  const h=makeHarness(),destroy=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();
  h.aside2.hidden=false;h.mutate(h.aside2);h.flushRaf();
  const neighbor=h.aside2.style.transform,toggle=h.toggleOf(h.aside1);
  toggle.dispatch('click',{detail:0});
  const handle=h.aside1.children.find(c=>c.getAttribute('data-dir')==='se');
  assert.equal(handle.tabIndex,0);handle.dispatch('keydown',{key:'ArrowRight'});
  assert.equal(h.aside1.style.width,'430px');
  handle.dispatch('pointerdown',{pointerId:4,pointerType:'mouse',button:0,clientX:0,clientY:0});
  handle.dispatch('pointermove',{pointerId:4,clientX:50,clientY:30});
  handle.dispatch('pointerup',{pointerId:4});
  assert.equal(h.aside1.style.width,'480px');assert.equal(h.aside1.style.height,'530px');
  const grip=h.gripOf(h.aside1),arrange=grip.children.find(c=>c.className==='surface-grip-arrange');
  arrange.value='left';arrange.dispatch('change');assert.match(h.aside1.style.transform,/translate3d\(18\.0px/);
  const positioned=h.aside1.style.transform;
  grip.children.find(c=>c.className==='surface-grip-close').dispatch('click');assert.equal(h.aside1.hidden,true);
  h.aside1.hidden=false;h.mutate(h.aside1);h.flushRaf();
  assert.equal(h.aside1.style.transform,positioned);assert.equal(h.aside1.style.width,'480px');
  assert.equal(h.aside1.getAttribute('data-compact'),null);assert.equal(h.aside2.style.transform,neighbor);
  destroy(); // flush pending persistence when changing desktop/mobile mode
  const saved=JSON.parse(h.storage.get('matumbo.panelSpace.v2'))[h.aside1.id];
  assert.equal(saved.width,480);assert.equal(saved.height,530);assert.equal(saved.compact,false);assert.equal(saved.arrangement,'left');
  const remount=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();
  assert.equal(h.aside1.style.width,'480px');assert.equal(h.aside1.style.height,'530px');assert.equal(h.aside1.getAttribute('data-compact'),null);remount();
});

test('resize compensates for depth scale and keeps dimensions within the current viewport cap',()=>{
  const h=makeHarness(),destroy=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();h.toggleOf(h.aside1).dispatch('click',{detail:0});
  const arrange=h.gripOf(h.aside1).children.find(c=>c.className==='surface-grip-arrange');arrange.value='front';arrange.dispatch('change');
  const handle=h.aside1.children.find(c=>c.getAttribute('data-dir')==='se');
  handle.dispatch('pointerdown',{pointerId:1,pointerType:'mouse',button:0,clientX:0,clientY:0});
  handle.dispatch('pointermove',{pointerId:1,clientX:100*depthScale(PANEL_DEPTH_MAX),clientY:0});
  assert.equal(h.aside1.style.width,'520px','100 logical pixels track the larger projected window');
  handle.dispatch('pointermove',{pointerId:1,clientX:100000,clientY:100000});
  assert.ok(parseFloat(h.aside1.style.width)<=h.view.innerWidth*.8);assert.ok(parseFloat(h.aside1.style.height)<=h.view.innerHeight*.8);destroy();
});

test('late panels are discovered once and queued placement cannot resurrect retired panels',()=>{
  const h=makeHarness(),destroy=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();
  const panel=new FakeElement('aside','late-console');panel._rect={left:50,top:60,width:400,height:300};
  h.addPanel(panel);h.flushRaf();assert.ok(h.gripOf(panel));
  h.mutate(h.doc.body,{type:'childList'});assert.equal(panel.children.filter(c=>c.className==='surface-grip').length,1);
  h.removePanel(panel);h.flushRaf();assert.equal(h.gripOf(panel),null);assert.equal(panel.getAttribute('data-panel-space'),null);
  const queued=new FakeElement('aside','queued-console');h.addPanel(queued);destroy();h.flushRaf();
  assert.equal(queued.style.position,undefined);assert.equal(queued.getAttribute('data-panel-space'),null);
  assert.equal((h.hint._listeners.pointerdown||[]).length,0,'teardown releases listeners on the existing hint node');
});

test('object attachment fences stale resize controls and detaches back to one managed grip',()=>{
  const h=makeHarness(),destroy=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();h.toggleOf(h.aside1).dispatch('click',{detail:0});
  const handle=h.aside1.children.find(c=>c.getAttribute('data-dir')==='se');
  h.dispatchDoc({type:'matumbo:reality-lens-surface-attachment',detail:{panelId:h.aside1.id,attached:true}});
  h.aside1.style.transform='matrix3d(object-owned)';const width=h.aside1.style.width;
  handle.dispatch('keydown',{key:'ArrowRight'});handle.dispatch('pointerdown',{pointerId:1,pointerType:'touch',clientX:0,clientY:0});handle.dispatch('pointermove',{pointerId:1,clientX:200,clientY:100});
  assert.equal(h.aside1.style.transform,'matrix3d(object-owned)');assert.equal(h.aside1.style.width,width);assert.equal(h.gripOf(h.aside1),null);
  h.dispatchDoc({type:'matumbo:reality-lens-surface-attachment',detail:{panelId:h.aside1.id,attached:false}});
  assert.equal(h.aside1.children.filter(c=>c.className==='surface-grip').length,1);destroy();
});

test('two-touch depth and cancelled gestures do not toggle window contents',()=>{
  const h=makeHarness(),destroy=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();const toggle=h.toggleOf(h.aside1);
  toggle.dispatch('pointerdown',{pointerId:1,pointerType:'touch',clientX:100,clientY:100});
  toggle.dispatch('pointerdown',{pointerId:2,pointerType:'touch',clientX:100,clientY:120});
  toggle.dispatch('pointermove',{pointerId:2,clientX:100,clientY:60});
  toggle.dispatch('pointerup',{pointerId:1});toggle.dispatch('pointerup',{pointerId:2});
  assert.match(h.aside1.style.transform,/scale\(1\.0448\)/);assert.equal(h.aside1.getAttribute('data-compact'),'true');
  toggle.dispatch('pointerdown',{pointerId:3,pointerType:'touch',clientX:0,clientY:0});toggle.dispatch('pointercancel',{pointerId:3});
  assert.equal(h.aside1.getAttribute('data-compact'),'true');toggle.dispatch('click',{detail:0});assert.equal(h.aside1.getAttribute('data-compact'),null,'keyboard still opens after touch cancellation');destroy();
});

test('native tab owner receives only the explicitly closed panel',()=>{
  const h=makeHarness(),closed=[];h.view.__tabEngine={isActive:()=>true,deactivate:id=>{closed.push(id);h.aside1.hidden=true;}};
  const destroy=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();h.gripOf(h.aside1).children.find(c=>c.className==='surface-grip-close').dispatch('click');
  assert.deepEqual(closed,[h.aside1.id]);assert.equal(h.shell.hidden,false);assert.equal(h.hint.hidden,false);destroy();
});


test('dock close buttons are independent controls that preserve neighboring and pinned tabs',()=>{
  const h=makeHarness(),closed=[],engine=new TabEngine({root:h.doc.body,document:h.doc,autoDetect:false,mode:'desktop'});
  for(const [id,node,pinned] of [['arena',h.aside1,false],['timeline',h.aside2,false],['mission',h.shell,true]]){
    engine.registerTab({id,node,pinned,adoptNode:false,title:id,open:()=>{node.hidden=false;},close:()=>{closed.push(id);node.hidden=true;}});engine.activate(id);
  }
  const record=engine.getTab('arena');assert.equal(record.closeButton.tagName,'BUTTON');
  assert.equal(record.closeButton.parentNode,record.chip.parentNode);assert.notEqual(record.closeButton.parentNode,record.chip);
  assert.equal(record._panelDrag,undefined,'in-place panels keep their existing transform owner');
  record.closeButton.dispatch('click');assert.deepEqual(closed,['arena']);assert.deepEqual(engine.getActiveIds(),['timeline','mission']);
  const item=record.chipItem;engine.unregisterTab('arena');assert.equal(item.parentNode,null,'unregister removes the whole dock item');engine.destroy();
});

test('adopted tabs retain their own drag adapter',()=>{
  const h=makeHarness(),engine=new TabEngine({root:h.doc.body,document:h.doc,autoDetect:false});
  const tab=engine.registerTab({id:'owned',node:h.aside1,title:'Owned'});assert.ok(tab._panelDrag);assert.ok(h.aside1.classList.contains('tl-panel-movable'));engine.destroy();
});


test('explicit floating View controls can close and reopen through the same in-place dock owner',()=>{
  const h=makeHarness(),toolbar=new FakeElement('footer','assembly-view-controls');toolbar.setAttribute('data-floating-panel','true');toolbar.setAttribute('data-panel-space-title','View controls');h.doc.body.appendChild(toolbar);
  const query=h.doc.querySelectorAll;h.doc.querySelectorAll=selector=>selector==='[data-floating-panel="true"][id]'?[toolbar]:query(selector);
  const dock=initTabDock({documentRoot:h.doc,windowRoot:h.view});assert.ok(dock?.engine);
  const tab=dock.engine.getTab(toolbar.id);assert.ok(tab);assert.equal(tab.title,'View controls');assert.equal(tab.adopted,false);assert.equal(toolbar.parentNode,h.doc.body);
  dock.engine.deactivate(toolbar.id);assert.equal(toolbar.hidden,true);dock.engine.activate(toolbar.id);assert.equal(toolbar.hidden,false);assert.equal(toolbar.id,'assembly-view-controls');dock.destroy();
});

for(const controller of ['voice','reality-inspector','reality-toolbar']) test(`desktop grips and dock never take over ${controller} panels or their nested controls`,()=>{
  const h=makeHarness();
  h.aside1.setAttribute('data-controller-owned',controller);
  h.aside1.setAttribute('data-floating-panel','true');
  h.aside1.appendChild(h.aside2);
  h.aside2.hidden=false;
  const destroy=mountCenteredSurfaces(h.doc,h.view);h.flushRaf();
  for(const panel of [h.aside1,h.aside2]){
    assert.equal(h.gripOf(panel),null);
    assert.equal(panel.getAttribute('data-panel-space'),null);
    assert.equal(panel.getAttribute('data-compact'),null);
  }
  assert.ok(h.gripOf(h.shell),'ordinary floating panels retain their existing manager');
  destroy();
  const query=h.doc.querySelectorAll;
  h.doc.querySelectorAll=selector=>selector==='[data-floating-panel="true"][id]'?[h.aside1,h.aside2]:query(selector);
  const dock=initTabDock({documentRoot:h.doc,windowRoot:h.view});
  assert.ok(dock?.engine);
  assert.equal(dock.engine.getTab(h.aside1.id),null);
  assert.equal(dock.engine.getTab(h.aside2.id),null);
  assert.ok(dock.engine.getTab(h.shell.id));
  dock.destroy();
});
