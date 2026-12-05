import test from 'node:test';
import assert from 'node:assert/strict';
import { element, UiEvent } from './dom-adapter.mjs';
import { mountRealityVoiceTools } from '../src/render/reality-voice-tools.js';

function setup(t) {
  const doc = element('document'); doc.ownerDocument = doc;
  doc.head = element('head', doc); doc.body = element('body', doc); doc.append(doc.head, doc.body);
  doc.createElement = tag => element(tag, doc);
  doc.getElementById = id => doc.querySelector(`#${id}`);
  const win = element('window', doc); win.document = doc; doc.defaultView = win;
  win.Event = win.CustomEvent = UiEvent;
  win.location = { href: 'https://local.example/?feature=reality-lens' };
  win.navigator = { language: 'en-US' };
  win.getComputedStyle = () => ({ visibility: 'visible', display: 'block' });
  const saved = new Map(), intervals = new Map(); let sequence = 0;
  win.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  win.setTimeout = setTimeout; win.clearTimeout = clearTimeout;
  win.setInterval = fn => { const id = ++sequence; intervals.set(id, fn); return id; };
  win.clearInterval = id => intervals.delete(id);
  win.URL = { revokeObjectURL() {} };
  const header = doc.createElement('header'), form = doc.createElement('form'), input = doc.createElement('input');
  input.type = 'search'; input.setAttribute('aria-label', 'Find an object');
  let submitted = 0, closed = 0, owner = 'first'; const selected = [];
  form.requestSubmit = () => { submitted++; };
  form.append(input); header.append(form); doc.body.append(header);
  const navigator = { getSnapshot: () => ({ activeId: 'reality-lens' }), close: () => { closed++; }, select: (...args) => selected.push(args) };
  const tools = mountRealityVoiceTools({ documentRoot: doc, windowRoot: win, featureNavigator: navigator,
    triggerHost: header, searchField: input, getOwnerContext: () => owner });
  const audio = doc.querySelector('[data-audio]'); audio.pause = () => {}; audio.load = () => {};
  t.after(() => tools.destroy());
  return { doc, win, header, input, tools, selected, intervals, saved,
    q: name => doc.querySelector(`[data-${name}]`), get submitted() { return submitted; }, get closed() { return closed; },
    setOwner(value) { owner = value; for (const tick of intervals.values()) tick(); } };
}

test('Voice reuses the Assembly header and current navigation without requesting capture', async t => {
  const f = setup(t);
  assert.equal(f.doc.getElementById('voice-dictation-trigger').parentNode, f.header);
  assert.equal(f.tools.dictation.getSnapshot().opened, false);
  assert.equal(f.saved.size, 0);
  await f.doc.getElementById('voice-dictation-trigger').click();
  await f.q('vd-rooms').click();
  assert.equal(f.doc.getElementById('reality-voice-notes').hidden, false);
  assert.deepEqual(f.selected, []);
  assert.equal(f.q('record').disabled, true, 'Unsupported recorder is reported without requesting a device');
  f.tools.dictation.open();
  assert.equal(f.doc.getElementById('reality-voice-notes').hidden, true);
  assert.equal(f.q('vd-gpt').textContent, 'AI tools');
  await f.q('vd-gpt').click();
  assert.deepEqual(f.selected, [['web-ai', 'voice-panel']]);
  assert.equal(f.closed, 2);
});

test('reviewed Search explicitly submits the existing search form; hidden destinations retain the transcript', async t => {
  const f = setup(t);
  f.tools.dictation.open();
  f.q('vd-draft').value = 'authored glass sculpture';
  await f.q('vd-draft').fire('input');
  assert.equal(f.input.value, '');
  assert.equal(f.submitted, 0);
  await f.q('vd-search').click();
  assert.equal(f.input.value, 'authored glass sculpture');
  assert.equal(f.submitted, 1);
  f.tools.dictation.open(); f.input.hidden = true;
  f.q('vd-draft').value = 'keep these words'; await f.q('vd-draft').fire('input');
  await f.q('vd-search').click();
  assert.equal(f.submitted, 1);
  assert.equal(f.q('vd-draft').value, 'keep these words');
  assert.match(f.q('vd-status').textContent, /Open the object search first/);
});

test('owner changes invalidate voice destinations and teardown removes controls and timers', async t => {
  const f = setup(t); f.input.value = 'original'; f.input.select();
  f.tools.dictation.open(f.input);
  f.q('vd-draft').value = 'reviewed replacement'; await f.q('vd-draft').fire('input');
  f.setOwner('second'); await f.q('vd-insert').click();
  assert.equal(f.input.value, 'original');
  assert.equal(f.q('vd-draft').value, 'reviewed replacement');
  f.tools.destroy();
  assert.equal(f.intervals.size, 0);
  assert.equal(f.doc.getElementById('voice-dictation-trigger'), null);
  assert.equal(f.doc.getElementById('reality-voice-notes'), null);
  assert.equal(f.win.__TUMBO_VOICE__, undefined);
});
