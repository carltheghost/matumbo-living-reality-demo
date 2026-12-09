// Adapted-DOM lifecycle regression: actual Music store, surface and client.
// Only DOM, provider, timer and HTTP transport ports are supplied by fixtures.
// This is not browser/touch/phone or cryptographic acceptance evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerDocument} from './ui-owner-dom.mjs';
import {createMusicObject} from '../src/domains/music-object.js';
import {createMusicSpaceClient} from '../src/domains/music-space-client.js';
import {createMusicObjectSurface} from '../src/render/music-object-surface.js';

const next=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate,label){for(let i=0;i<50;i++){if(predicate())return;await next();}throw Error('Fixture did not settle: '+label);}
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
function fixture(t){
  const doc=createOwnerDocument(),windowRoot=doc.defaultView,bytes=new Map(),requests=[],timers=new Map(),controllers=[],clients=[];
  // The shared adapter reflects data-* for createElement/setAttribute, but
  // its markup parser does not yet reflect them into dataset. Supply that
  // DOM-port behavior before the actual Music markup/handlers are mounted.
  const createElement=doc.createElement.bind(doc);
  doc.createElement=tag=>{
    const element=createElement(tag),html=Object.getOwnPropertyDescriptor(element,'innerHTML');
    Object.defineProperty(element,'innerHTML',{get(){return html.get.call(element);},set(value){
      html.set.call(element,value);
      const names=[...new Set([...String(value).matchAll(/\bdata-[a-z0-9-]+/g)].map(match=>match[0]))];
      for(const child of element.querySelectorAll('*'))for(const name of names){
        const value=child.getAttribute(name);if(value!==null)child.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=value;
      }
    }});
    return element;
  };
  let timerSequence=0,failWrites=false,providerCalls=0,sessionGate=null,api,client;
  const storage={getItem:key=>bytes.get(key)??null,setItem(key,value){if(failWrites)throw Error('Fixture storage write rejected');bytes.set(key,String(value));},removeItem:key=>bytes.delete(key)};
  const store=createMusicObject({storage}),identity=store.getSnapshot().identity;
  let session={role:'owner',objectId:identity.objectId};
  Object.assign(windowRoot,{storage,localStorage:storage,location:{origin:'https://music-fixture.invalid',pathname:'/',search:'?feature=music',hash:''},
    history:{state:null,replaceState(_state,_title,url){assert.equal(url,'/?feature=music');windowRoot.location.hash='';}},
    setTimeout(fn,ms){const id=++timerSequence;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),
    setInterval(fn,ms){const id=++timerSequence;timers.set(id,{fn,ms,interval:true});return id;},clearInterval:id=>timers.delete(id)});
  const fetchFn=async(path,options)=>{
    const method=options.method,request={path,method,credentials:options.credentials,cache:options.cache,redirect:options.redirect};
    if(method==='POST'&&path.endsWith('/session'))request.ticketClaim=true;
    requests.push(request);
    assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');
    let data;
    if(path==='/api/music/spaces/session'){
      if(method==='GET'&&sessionGate){const gate=sessionGate;sessionGate=null;await gate.promise;}
      data={session:session?{...session}:null,cryptography:{relicSignatures:'ML-DSA-65',hybridKeyExchange:false}};
    }else if(path==='/api/music/spaces/register'){assert.equal(method,'POST');data={};}
    else if(method==='GET'&&/^\/api\/music\/spaces\/obj_[0-9a-f]{32}$/.test(path)){
      data={...identity,objectId:path.split('/').at(-1),role:session?.role,revision:0,policyEpoch:0,
        studio:session?.role==='owner'?{text:'Synthetic private fixture'}:undefined,sharedPlaylist:null,grants:[],relic:null};
    }else throw Error('Unexpected fixture request: '+method+' '+path);
    return {ok:true,status:200,json:async()=>data};
  };
  function mount(){
    client=createMusicSpaceClient({identity,fetchFn,location:windowRoot.location,history:windowRoot.history});clients.push(client);
    api=createMusicObjectSurface({documentRoot:doc,windowRoot,store,spaceClient:client,mount:doc.body,
      createAdapter(){providerCalls++;throw Error('Draft tests must not start provider playback');}});controllers.push(api);return api;
  }
  mount();
  t.after(()=>{for(const controller of controllers)controller.destroy();for(const port of clients)port.destroy();assert.equal(providerCalls,0);assert.equal(timers.size,0);});
  const panel=()=>doc.getElementById('youtube-player-console');
  const name=()=>{const input=panel().querySelector('[aria-label="Playlist name"]');assert.ok(input,'local Playlist name control must exist');return input;};
  async function playlists(){await panel().querySelector('[data-music-view="playlists"]').click();return name();}
  async function open(){api.open();await until(()=>client.getSnapshot().status==='ready','ready Music owner');assert.equal(api.getSnapshot().interior.role,'owner');}
  async function type(value){const input=name();input.value=value;await input.fire('input');return input;}
  async function prepare(value='Neighbor continuity draft'){
    await open();const input=panel().querySelector('[data-yt-input]');input.value='https://youtu.be/M7lc1UVf-VE';await input.fire('input');await panel().querySelector('[data-yt-form]').fire('submit');
    assert.equal(store.getSnapshot().queue.length,1);await playlists();await type(value);
  }
  return {doc,windowRoot,store,identity,bytes,requests,name,panel,playlists,type,prepare,open,mount,
    get api(){return api;},get client(){return client;},setSession(value){session=value;},failWrites(value){failWrites=value;},
    holdNextSession(){sessionGate=deferred();return sessionGate;},
    ownerSession(){return {role:'owner',objectId:identity.objectId};},
    sessionGets(){return requests.filter(request=>request.path==='/api/music/spaces/session'&&request.method==='GET').length;}};
}

// Regression: this assertion fails on a8c3641, after proving the real client
// still refreshed the session. It must pass without skipping open()/refresh().
test('playlist draft survives explicit same-owner re-entry and its real session refresh',async t=>{
  const f=fixture(t);await f.prepare();
  const owner=f.api,panel=f.panel(),store=f.store,before=f.store.getSnapshot(),oldInput=f.name(),gets=f.sessionGets();
  await f.open();
  assert.equal(f.sessionGets(),gets+1,'explicit re-entry must recheck the current session');
  assert.equal(f.api.getSnapshot().interior.status,'ready');assert.equal(f.api.getSnapshot().interior.role,'owner');
  t.diagnostic(JSON.stringify({sessionGetDelta:f.sessionGets()-gets,status:f.api.getSnapshot().interior.status,role:f.api.getSnapshot().interior.role}));
  assert.equal(f.api,owner);assert.equal(f.api.store,store);assert.equal(f.panel(),panel);assert.notEqual(f.name(),oldInput,'exercise the real body reconstruction');
  assert.deepEqual(f.store.getSnapshot(),before,'unsaved text must not mutate the canonical Music object');
  assert.equal(f.name().value,'Neighbor continuity draft');
});

test('same-session refresh preserves the draft while connecting and after ready',async t=>{
  const f=fixture(t);await f.prepare('Stay through revalidation');const gets=f.sessionGets(),gate=f.holdNextSession();
  const pending=f.client.refresh();
  try{assert.equal(f.client.getSnapshot().status,'connecting');assert.equal(f.client.getSnapshot().space,null);assert.equal(f.client.getSnapshot().session.role,'owner');assert.equal(f.name().value,'Stay through revalidation');}
  finally{gate.resolve();await pending;}
  assert.equal(f.sessionGets(),gets+1);assert.equal(f.client.getSnapshot().status,'ready');assert.equal(f.name().value,'Stay through revalidation');
});

test('owner role transition clears the draft before returning to local Playlists',async t=>{
  const f=fixture(t);await f.prepare('Owner-only transient name');f.setSession({role:'listener',objectId:f.identity.objectId});await f.client.refresh();
  assert.equal(f.api.getSnapshot().interior.role,'listener');assert.equal(f.panel().dataset.musicListener,'true');
  assert.equal(f.panel().querySelector('[aria-label="Playlist name"]'),null);
  f.setSession(f.ownerSession());await f.client.refresh();await f.playlists();assert.equal(f.name().value,'');
});

test('owner object boundary change clears an already-visible playlist draft',async t=>{
  const f=fixture(t);await f.prepare('Do not carry across objects');f.setSession({role:'owner',objectId:'obj_'+'f'.repeat(32)});await f.client.refresh();
  assert.equal(f.client.getSnapshot().session.objectId,'obj_'+'f'.repeat(32));assert.equal(f.name().value,'');
  f.setSession(f.ownerSession());await f.client.refresh();assert.equal(f.name().value,'');
});

test('session loss clears a visible local draft and reconnect does not revive it',async t=>{
  const f=fixture(t);await f.prepare('Clear when session is lost');f.setSession(null);await f.client.refresh();
  assert.equal(f.api.getSnapshot().interior.status,'locked');assert.equal(f.api.getSnapshot().interior.role,null);assert.equal(f.name().value,'');
  f.setSession(f.ownerSession());await f.client.refresh();assert.equal(f.name().value,'');
});

test('fresh launcher ticket clears a draft even when it returns to the same owner',async t=>{
  const f=fixture(t);await f.prepare('Before fresh launcher');const claims=f.requests.filter(request=>request.ticketClaim).length;
  f.windowRoot.location.hash='#music-ticket=synthetic-fresh-ticket';await f.open();
  assert.equal(f.windowRoot.location.hash,'');assert.equal(f.requests.filter(request=>request.ticketClaim).length,claims+1);
  await f.playlists();assert.equal(f.name().value,'');
});

test('explicit close clears the local draft without clearing the queue',async t=>{
  const f=fixture(t);await f.prepare('Close clears this');const queue=f.store.getSnapshot().queue;
  f.api.close();assert.equal(f.api.getSnapshot().open,false);await f.open();assert.equal(f.name().value,'');assert.deepEqual(f.store.getSnapshot().queue,queue);
});

test('attachment loss clears the draft before reattaching the same owner',async t=>{
  const f=fixture(t);await f.prepare('Detach clears this');const owner=f.api,queue=f.store.getSnapshot().queue;
  await f.doc.fire('matumbo:reality-lens-surface-attachment',{detail:{panelId:'youtube-player-console',attached:false}});assert.equal(f.api.getSnapshot().attached,false);
  await f.doc.fire('matumbo:reality-lens-surface-attachment',{detail:{panelId:'youtube-player-console',attached:true}});await f.open();
  assert.equal(f.api,owner);assert.equal(f.name().value,'');assert.deepEqual(f.store.getSnapshot().queue,queue);
});

test('destroy and remount cannot recover a discarded draft from store or DOM ownership',async t=>{
  const f=fixture(t);await f.prepare('Destroy clears this');const old=f.api,store=f.store;
  old.destroy();assert.equal(f.doc.getElementById('youtube-player-console'),null);f.mount();await f.open();await f.playlists();
  assert.notEqual(f.api,old);assert.equal(f.api.store,store);assert.equal(f.name().value,'');assert.equal(f.store.getSnapshot().queue.length,1);
});

test('rejected playlist save preserves the draft through a later re-entry',async t=>{
  const f=fixture(t);await f.prepare('Retry this name');const before=f.store.getSnapshot();f.failWrites(true);
  await f.name().closest('form').fire('submit');assert.match(f.panel().querySelector('[data-music-notice]').textContent,/Fixture storage write rejected/);
  assert.deepEqual(f.store.getSnapshot().playlists,before.playlists);assert.deepEqual(f.store.getSnapshot().queue,before.queue);assert.equal(f.name().value,'Retry this name');
  f.failWrites(false);await f.open();assert.equal(f.name().value,'Retry this name');
});

test('successful save clears the draft after the store synchronous render and on re-entry',async t=>{
  const f=fixture(t);await f.prepare('A saved playlist');const queue=f.store.getSnapshot().queue;
  await f.name().closest('form').fire('submit');assert.equal(f.store.getSnapshot().playlists.length,1);
  assert.equal(f.store.getSnapshot().playlists[0].name,'A saved playlist');assert.deepEqual(f.store.getSnapshot().playlists[0].trackIds,queue.map(entry=>entry.trackId));
  assert.equal(f.name().value,'');await f.open();assert.equal(f.name().value,'');
});

test('only the bounded 80-character local name survives reconstruction',async t=>{
  const f=fixture(t);await f.prepare('x'.repeat(160));assert.equal(f.name().maxLength,80);await f.open();assert.equal(f.name().value,'x'.repeat(80));
});

test('unsaved draft never enters diagnostics, browser storage, exports or a local relic',async t=>{
  const f=fixture(t),secret='UNSAVED-LOCAL-NAME-7d27';await f.prepare(secret);
  const outside=()=>[JSON.stringify(f.api.getSnapshot()),f.store.exportState(),...[...f.bytes.values()]];
  assert.ok(outside().every(value=>!value.includes(secret)));
  await f.store.sealRelic({name:'Saved local fixture core'});
  assert.ok(outside().every(value=>!value.includes(secret)));
  assert.equal(JSON.stringify(f.store.getSnapshot().relic).includes(secret),false);
  assert.equal(f.name().value,secret,'unrelated store rendering must not erase the ephemeral form draft');
});
