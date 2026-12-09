import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerDocument,namedButton} from './ui-owner-dom.mjs';
import {createYoutubeSurface} from '../src/render/youtube-surface.js';
import {createFeatureNavigator} from '../src/render/feature-navigator.js';
const next=()=>new Promise(resolve=>setImmediate(resolve));
function navigatorFixture(onIntent){
  const documentRoot=createOwnerDocument();
  for(const id of ['feature-shell','feature-toggle','feature-close','feature-nav','feature-detail','feature-count']){const node=documentRoot.createElement('div');node.id=id;documentRoot.body.append(node);}
  const api=createFeatureNavigator({documentRoot,onIntent});return {doc:documentRoot,api,detail:documentRoot.getElementById('feature-detail')};
}
test('YouTube owner cancels search, ignores late responses and retains selected media after close/reopen',async t=>{
  const doc=createOwnerDocument({width:390,height:844});let requests=0,resolve,signal;
  const fetchFn=async(_url,options)=>{requests++;signal=options.signal;return new Promise(done=>{resolve=done;});};
  const api=createYoutubeSurface({documentRoot:doc,fetchFn});t.after(()=>api.destroy());api.open();
  assert.equal(createYoutubeSurface({documentRoot:doc}),api,'same DOM owner returns the full existing controller');
  api.search('architecture');await next();assert.equal(api.getSnapshot().searching,true);
  await doc.querySelector('[data-yt-cancel]').click();assert.equal(signal.aborted,true);assert.equal(api.getSnapshot().searching,false);
  resolve({ok:true,json:async()=>({items:[{videoId:'M7lc1UVf-VE',title:'Stale result'}]})});await next();
  assert.equal(api.getSnapshot().resultCount,0);assert.equal(requests,1);
  api.search('https://youtu.be/M7lc1UVf-VE');await next();
  assert.equal(api.getSnapshot().target.id,'M7lc1UVf-VE');
  assert.match(doc.querySelector('[data-yt-status]').textContent,/YouTube controls playback/);
  assert.equal(doc.querySelector('[data-yt-watch]').href,'https://www.youtube.com/watch?v=M7lc1UVf-VE');
  await doc.querySelector('[data-yt-close]').click();assert.equal(doc.querySelector('[data-yt-frame]').src,'about:blank');
  api.open();assert.equal(new URL(doc.querySelector('[data-yt-frame]').src).searchParams.get('autoplay'),null,'reopen never starts playback without another user choice');
  assert.equal(api.getSnapshot().target.id,'M7lc1UVf-VE');
});
test('destroying a searching YouTube owner invalidates work and permits a clean remount',async()=>{
  const doc=createOwnerDocument();let signal;
  const api=createYoutubeSurface({documentRoot:doc,fetchFn:async(_url,options)=>{signal=options.signal;return new Promise(()=>{});}});
  api.search('old search');await next();api.destroy();assert.equal(signal.aborted,true);assert.equal(doc.getElementById('youtube-player-console'),null);
  const remounted=createYoutubeSurface({documentRoot:doc});assert.notEqual(remounted,api);assert.equal(remounted.getSnapshot().searching,false);remounted.destroy();await next();
});
test('feature replay is shown only for actual owners and never invents completion from a void host callback',async()=>{
  const calls=[],{api,detail}=navigatorFixture((feature,method)=>{if(method==='replay')calls.push([feature.id,method]);});
  for(const feature of ['web-ai','person','chess','youtube','original-seal']){api.select(feature);assert.equal(detail.querySelectorAll('button').some(button=>button.textContent.startsWith('REPLAY')),false,feature);}
  api.select('rooms');const replay=namedButton(detail,'REPLAY LOCAL VIEW');await replay.click();assert.deepEqual(calls,[['rooms','replay']]);assert.equal(replay.textContent,'REPLAY REQUESTED');
});
test('feature replay waits for its owner and reports rejection without duplicate dispatch',async()=>{
  let reject,calls=0;const {api,detail}=navigatorFixture((_feature,method)=>{if(method!=='replay')return;calls++;return new Promise((_resolve,no)=>{reject=no;});});api.select('rooms');
  const button=namedButton(detail,'REPLAY LOCAL VIEW'),pending=button.click();assert.equal(button.disabled,true);await button.click();assert.equal(calls,1);reject(new Error('local owner unavailable'));await pending;
  assert.equal(button.disabled,false);assert.equal(button.textContent,'REPLAY UNAVAILABLE · TRY AGAIN');
});

test('the existing command deck observes actual readiness, routes controls to Assembly and tears down its observer',async()=>{
  const {mountRealityCommandDeck}=await import('../src/render/reality-command-deck.js');
  const doc=createOwnerDocument(),observers=[];
  doc.defaultView.MutationObserver=class{constructor(callback){this.callback=callback;this.targets=[];observers.push(this);}observe(node){this.targets.push(node);}disconnect(){this.disconnected=true;}};
  for(const id of ['feature-shell','feature-nav','runtime-status','reality-assembly']){const node=doc.createElement('section');node.id=id;doc.body.append(node);}
  const runtime=doc.getElementById('runtime-status');runtime.dataset.runtimeState='loading';
  const selected=doc.createElement('button');selected.id='feature-button-reality-lens';selected.className='feature-button';selected.dataset.featureId='reality-lens';selected.setAttribute('aria-pressed','true');doc.getElementById('feature-nav').append(selected);
  let worldOpens=0,branches=0,timelines=0;selected.addEventListener('click',()=>worldOpens++);
  const branch=doc.createElement('button');branch.setAttribute('data-side-reality','');branch.addEventListener('click',()=>branches++);
  const timeline=doc.createElement('button');timeline.setAttribute('data-view','4d');timeline.addEventListener('click',()=>timelines++);doc.getElementById('reality-assembly').append(branch,timeline);
  const api=mountRealityCommandDeck({documentRoot:doc}),status=doc.querySelector('[data-status]');assert.equal(status.textContent,'ASSEMBLING REALITY');
  runtime.dataset.runtimeState='ready';observers[0].callback();assert.match(status.textContent,/REALITY/);
  await doc.querySelector('[data-branch]').click();await doc.querySelector('[data-timeline]').click();assert.equal(worldOpens,2);assert.equal(branches,1);assert.equal(timelines,1);
  runtime.dataset.runtimeState='error';observers[0].callback();assert.match(status.textContent,/UNAVAILABLE/);await doc.querySelector('[data-branch]').click();assert.equal(branches,1);
  api.destroy();assert.equal(observers[0].disconnected,true);assert.equal(doc.getElementById('matumbo-command-deck'),null);assert.equal(doc.getElementById('feature-shell').getAttribute('data-command-deck-hidden'),null);
  const remounted=mountRealityCommandDeck({documentRoot:doc});assert.ok(remounted);remounted.destroy();
});
