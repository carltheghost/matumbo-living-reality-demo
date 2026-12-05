import test from 'node:test';
import assert from 'node:assert/strict';
import { element } from './dom-adapter.mjs';
import { mountCreatorStudioTools } from '../src/render/creator-studio-tools.js';

function setup(t) {
  const doc = element('document'); doc.ownerDocument = doc;
  doc.head = element('head', doc); doc.body = element('body', doc); doc.append(doc.head, doc.body);
  doc.createElement = tag => {
    const node = element(tag, doc);
    if (tag === 'form') node.reset = () => { for (const field of node.querySelectorAll('input,textarea')) field.value = ''; };
    if (tag === 'select') Object.defineProperty(node, 'options', { get: () => node.children });
    return node;
  };
  const win = element('window', doc), values = new Map();
  win.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  win.URL = { revokeObjectURL() {} };
  const host = doc.createElement('section'), currentOwner = doc.createElement('div');
  currentOwner.textContent = 'Existing NFT Atelier'; host.append(currentOwner); doc.body.append(host);
  let actor = 'u:you';
  const tools = mountCreatorStudioTools({ host, documentRoot: doc, windowRoot: win, getActor: () => actor });
  t.after(() => tools.dispose());
  return { doc, win, host, currentOwner, tools, values, q: name => doc.querySelector(`[data-studio-${name}]`),
    setActor(value) { actor = value; tools.refresh(); } };
}

test('source planning opens within the current Creator and persists across explicit close/reopen', async t => {
  const f = setup(t);
  assert.equal(f.doc.querySelector('#ourplace-studio'), null);
  f.tools.open();
  assert.equal(f.currentOwner.parentNode, f.host);
  f.q('source-title').value = 'Authored source';
  f.q('source-text').value = '# Materials\nPreserve the authored mesh and cobalt finish.';
  f.q('source-license').value = 'CC0';
  await f.q('source-form').fire('submit');
  assert.equal(f.tools.getStudio().listDocuments({ actor: 'u:you' }).length, 1);
  f.q('project-title').value = 'Asset review';
  f.q('project-brief').value = 'Review the authored sculpture on a phone.';
  await f.q('project-form').fire('submit');
  const [project] = f.tools.getStudio().listProjects({ actor: 'u:you' });
  assert.equal(project.title, 'Asset review');
  assert.equal(project.designSnapshot, null, 'No design lineage is invented from the NFT simulation');
  assert.equal(project.tasks.length, 5);
  assert.match(f.q('project-view').textContent, /Asset review/, f.q('status').textContent);
  f.tools.close();
  assert.equal(f.doc.querySelector('#ourplace-studio'), null);
  assert.equal(f.currentOwner.parentNode, f.host);
  f.tools.open();
  assert.equal(f.tools.getStudio().listProjects({ actor: 'u:you' }).length, 1);
  f.setActor('u:reader');
  assert.equal(f.tools.getStudio().listDocuments({ actor: 'u:reader' }).length, 0);
  assert.doesNotMatch(f.q('source-list').textContent, /Authored source/);
});

test('closing Creator invalidates an in-flight asset inspection and disposes private views', async t => {
  const f = setup(t); f.tools.open();
  let resolve;
  const bytes = new Promise(done => { resolve = done; });
  const input = f.doc.querySelectorAll('input').find(node => node.dataset.studioAssetFile === '');
  const status = f.doc.querySelectorAll('p').find(node => node.dataset.studioAssetStatus === '');
  input.files = [{ name: 'unfinished.glb', size: 32, arrayBuffer: () => bytes }];
  const pending = input.fire('change');
  f.tools.close(); resolve(new ArrayBuffer(32)); await pending;
  assert.equal(status.isConnected, false);
  assert.equal(f.doc.querySelector('#ourplace-studio'), null);
  f.tools.dispose();
  assert.equal(f.win.listenerCount(), 0);
  assert.equal(f.host.children.length, 1);
});
