import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {createOwnerDocument,UiEvent} from './ui-owner-dom.mjs';
import {mountTokenActivityTools} from '../src/render/token-activity-tools.js';
import {ensureTumboTokenFacade} from '../src/domains/token.js';
import {serializeTokenEngine} from '../src/domains/token-store.js';
import {getTumboSupplyPolicy} from '../src/domains/token-supply-policy.js';

// Match the production import map; use real pinned Three.js, never a renderer stub.
const pin=registerHooks({resolve(specifier,context,next){return specifier==='three'
  ?{url:new URL('../vendor/three-r179.1/build/three.module.js',import.meta.url).href,shortCircuit:true}:next(specifier,context);}});
const activityModule=await import('../src/render/token-gamification.js');pin.deregister();

function setup(t,options={}){
  const doc=createOwnerDocument(),win=doc.defaultView,values=new Map();
  win.CustomEvent=UiEvent;win.localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
  const saved=new Map();for(const [key,value] of Object.entries({window:win,document:doc,localStorage:win.localStorage,matchMedia:win.matchMedia,CustomEvent:UiEvent})){
    saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  }
  t.after(()=>{for(const [key,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  const owner=ensureTumboTokenFacade(),world=new THREE.Group(),camera=new THREE.PerspectiveCamera(),canvas=doc.createElement('canvas');
  const host=doc.createElement('aside');host.id='asset-launch';const native=doc.createElement('p');native.textContent='Existing allocation';host.append(native);doc.body.append(host,canvas);
  const body=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());world.add(body);
  let loadCount=0,active=true;
  const tools=mountTokenActivityTools({host,documentRoot:doc,windowRoot:win,isOwnerActive:()=>active,
    getMountOptions:()=>({three:THREE,world,camera,renderer:{domElement:canvas},engine:owner.engine}),
    load:options.load??(async()=>{loadCount++;return activityModule;})});
  t.after(()=>{tools.destroy();body.geometry.dispose();body.material.dispose();});
  return {doc,win,host,native,world,body,owner,tools,loadCount:()=>loadCount,setActive:value=>{active=value;}};
}

test('explicit activity reuses the canonical engine and native Asset Token surface without seeding balances',async t=>{
  const f=setup(t),before=serializeTokenEngine(f.owner.engine),policy=getTumboSupplyPolicy();
  assert.equal(f.loadCount(),0);assert.equal(f.doc.getElementById('tg-console'),null);
  await f.tools.button.click();
  assert.equal(f.loadCount(),1);assert.equal(f.tools.getSnapshot().opened,true);
  assert.equal(f.win.__TUMBO_TOKEN_GAMIFICATION__.token.ledger.engine,f.owner.engine);
  assert.equal(f.win.__TUMBO_TOKEN_GAMIFICATION__.cube.visible,false);
  assert.equal(f.doc.getElementById('tg-chip').hidden,true);
  assert.equal(f.doc.getElementById('tg-console').parentNode.id,'asset-token-activity-content');
  assert.equal(f.native.parentNode,f.host);assert.equal(f.body.parent,f.world);
  assert.equal(serializeTokenEngine(f.owner.engine),before,'open is not a grant or a demo leaderboard seed');
  assert.equal(f.tools.getSnapshot().account,'u:you');
  const count=f.owner.engine.ledger.journalCount(),balance=f.owner.engine.balance('u:you','TUMBO');
  await f.doc.getElementById('tg-checkin-btn').click();
  assert.equal(f.owner.engine.ledger.journalCount(),count+1);assert.equal(f.owner.engine.balance('u:you','TUMBO'),balance);
  assert.equal(JSON.parse(f.owner.engine.ledger._journals.at(-1).memo).refs.account,'u:you');
  assert.equal(f.win.__TUMBO_TOKEN_GAMIFICATION__.token.ledger.receipts().at(-1).actor,'u:you');
  const after=serializeTokenEngine(f.owner.engine);
  await f.doc.fire('keydown',{key:'Escape'});assert.equal(f.tools.getSnapshot().opened,false);assert.equal(f.tools.button.getAttribute('aria-expanded'),'false');
  await f.tools.button.click();assert.equal(f.loadCount(),1);assert.equal(serializeTokenEngine(f.owner.engine),after);
  await f.doc.getElementById('tg-close').click();assert.equal(f.tools.getSnapshot().opened,false);
  f.tools.destroy();assert.deepEqual(f.world.children,[f.body]);assert.equal(f.doc.getElementById('tg-console'),null);
  assert.equal(f.win.__TUMBO_TOKEN_GAMIFICATION__,undefined);assert.deepEqual(getTumboSupplyPolicy(),policy);
});

test('a late activity module cannot mount after owner closure or disposal',async t=>{
  let finish,mounts=0;const f=setup(t,{load:()=>new Promise(resolve=>{finish=()=>resolve({mountTokenGamification(){mounts++;throw Error('must not mount');}});})});
  const before=serializeTokenEngine(f.owner.engine),pending=f.tools.button.click();f.setActive(false);finish();await pending;
  assert.equal(mounts,0);assert.equal(f.doc.getElementById('tg-console'),null);
  f.setActive(true);const second=f.tools.button.click();f.tools.destroy();finish();await second;
  assert.equal(mounts,0);assert.equal(serializeTokenEngine(f.owner.engine),before);assert.deepEqual(f.world.children,[f.body]);
});

test('failed optional loading can retry through the same explicit button without startup funding',async t=>{
  let attempts=0;const f=setup(t,{load:async()=>{if(++attempts===1)throw Error('module unavailable');return activityModule;}}),before=serializeTokenEngine(f.owner.engine);
  await f.tools.button.click();assert.match(f.tools.root.textContent,/module unavailable/);assert.equal(f.tools.button.disabled,false);
  await f.tools.button.click();assert.equal(f.tools.getSnapshot().opened,true);assert.equal(attempts,2);
  assert.equal(serializeTokenEngine(f.owner.engine),before);
});
