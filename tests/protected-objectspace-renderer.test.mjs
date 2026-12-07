import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {createObjectInteriorScene} from '../src/render/object-interior.js';
import {fixture,ids,marker,flush,response} from './protected-renderer-fixture.mjs';

function privateGeometry(f){return f.mounts.filter(value=>value.contentIndex.protected===true);}
function absentFromProjection(f){
  const metadata=[];f.scene.traverse(node=>metadata.push(node.userData));
  for(const value of [metadata,f.runtime.getInsideSnapshot(),f.bridge.getSnapshot(),f.published])assert.ok(!JSON.stringify(value).includes(marker));
  for(const geometry of privateGeometry(f))geometry.group.traverse(node=>{
    if(node.userData.interiorContentItem){assert.equal(node.userData.protected,true);assert.equal(Object.hasOwn(node.userData,'value'),false);}
  });
}
test('actual ObjectSpace and Three.js inspect nested compartments while neighbor identities survive',async()=>{
  for(const reducedMotion of [false,true]){
    const f=fixture({reducedMotion});try{
      const neighbors=['neighbor','pinned'].map(id=>({id,root:f.roots.get(id),panel:f.views.get(id).panel,draft:f.views.get(id).draft}));
      await f.open();await f.bridge.inspect(f.handle(ids[0]));
      assert.ok(f.views.get(ids[0]).detail.textContent.includes(marker));
      f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));
      assert.equal(f.views.get(ids[0]).detail.textContent,'');
      const receipt=await f.bridge.inspect(f.handle(ids[1]));
      assert.equal(Object.hasOwn(receipt,'value'),false);assert.equal(receipt.objectId,ids[1]);
      assert.ok(f.views.get(ids[1]).detail.textContent.includes(marker));
      assert.equal(f.views.get(ids[1]).detail.children.length,0,'HTML-shaped value is literal text');
      absentFromProjection(f);
      f.select(ids[0]);await f.settle(f.bridge.back());assert.equal(f.runtime.depth,1);
      assert.equal(f.views.get(ids[1]).detail.textContent,'');
      for(const {id,root,panel,draft} of neighbors){assert.equal(f.roots.get(id),root);assert.equal(f.live.get(id),panel);assert.equal(f.views.get(id).draft,draft);assert.equal(draft.value,'unsaved '+id);}
      assert.equal(f.roots.get('pinned').userData.locked,true);assert.deepEqual(f.released,[]);
    }finally{f.destroy();}
  }
});
for(const action of ['select-region','enter','back','gate','destroy'])test('direct runtime '+action+' clears detail synchronously',async()=>{
  const f=fixture();try{
    await f.open();await f.bridge.inspect(f.handle(ids[0]));
    let pending;
    if(action==='select-region')f.runtime.selectRegion('object:identity');
    if(action==='enter')pending=f.runtime.enterInside(ids[1]);
    if(action==='back')pending=f.runtime.exitInside();
    if(action==='gate')pending=f.runtime.enterGate('missing');
    if(action==='destroy')f.runtime.destroy();
    assert.equal(f.views.get(ids[0]).detail.textContent,'');
    if(pending){if(action==='gate')await assert.rejects(pending,/AUTHENTICATED/);else await f.settle(pending);}
  }finally{f.destroy();}
});
for(const change of ['epoch','session','workspace','mode','owner','panel','hidden','selected'])test(change+' change clears only the protected owner',async()=>{
  const f=fixture();try{
    await f.open();await f.bridge.inspect(f.handle(ids[0]));
    const view=f.views.get(ids[0]);
    if(change==='epoch')f.session.authorizationEpoch++;
    if(change==='session')f.session.sessionId='different-session';
    if(change==='workspace')f.state.reality.activeId='other-workspace';
    if(change==='mode')f.state.mode='past';
    if(change==='owner'){f.live.delete(ids[0]);f.live.set('new-owner',view.panel);}
    if(change==='panel')f.views.set(ids[0],{...view,panel:f.views.get('neighbor').panel});
    if(change==='hidden')view.panel.hidden=true;
    if(change==='selected')f.select('neighbor');
    f.bridge.sync();assert.equal(view.detail.textContent,'');assert.equal(f.bridge.getSnapshot().active,false);
    assert.equal(f.live.get('neighbor'),f.views.get('neighbor').panel);assert.equal(f.live.get('pinned'),f.views.get('pinned').panel);
    f.bridge.close();assert.ok(!f.released.includes('new-owner'));assert.ok(!f.released.includes('neighbor'));
  }finally{f.destroy();}
});
test('old parent rejects a moved child; new parent uses current public route and encrypted binding',async()=>{
  const f=fixture();try{
    await f.open();f.records[1].parentObjectId=ids[2];f.records[1].revision.aggregate++;
    f.select(ids[1]);await assert.rejects(f.settle(f.bridge.enterNested(ids[1])),/NESTED_OBJECT_PARENT_CHANGED/);
    assert.equal(f.runtime.depth,1);assert.equal(f.bridge.getSnapshot().active,false);
    f.select(ids[0]);await f.settle(f.bridge.back());await f.open(ids[2]);
    f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));await f.bridge.inspect(f.handle(ids[1]));
    assert.equal(f.bridge.getSnapshot().binding.objectRevision,2);absentFromProjection(f);
  }finally{f.destroy();}
});
test('canonical move while inside denies inspection before any resolve request',async()=>{
  const f=fixture();try{
    await f.open();f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));const handle=f.handle(ids[1]);
    f.records[1].parentObjectId=ids[2];f.records[1].revision.aggregate++;
    await assert.rejects(f.bridge.inspect(handle),/STALE_PROTECTED_RENDERER_ROUTE/);
    assert.equal(f.fetchCalls.filter(call=>call.url.endsWith('/resolve')).length,0);assert.equal(f.views.get(ids[1]).detail.textContent,'');
  }finally{f.destroy();}
});
test('root revision changed during camera travel never mounts protected artifacts',async()=>{
  const f=fixture();try{
    const pending=f.bridge.enterInside(ids[0]);pending.catch(()=>{});
    await flush();f.records[0].revision.aggregate++;
    await assert.rejects(f.settle(pending),/REVISION_CHANGED|STALE_PROTECTED_RENDERER_ROUTE/);
    assert.equal(privateGeometry(f).length,0);assert.equal(f.views.get(ids[0]).detail.textContent,'');
  }finally{f.destroy();}
});
for(const boundary of ['back','revoke','close','detach','dispose'])test('late unabortable response cannot restore after '+boundary,async()=>{
  let release,started;
  const wait=new Promise(resolve=>{started=resolve;});
  const f=fixture({fetchImpl:async(url,options,normal)=>{
    const result=await normal(url,options);if(url.endsWith('/manifest'))return result;
    started();return new Promise(resolve=>{release=()=>resolve(result);});
  }});try{
    await f.open();const pending=f.bridge.inspect(f.handle(ids[0]));pending.catch(()=>{});await wait;
    let navigation;
    if(boundary==='back')navigation=f.bridge.back();
    if(boundary==='revoke'){f.bridge.invalidate();f.session.authorizationEpoch++;f.session.revoked=true;}
    if(boundary==='close')f.bridge.close();
    if(boundary==='detach')f.assembly?.clearFeatureSurface?.(ids[0]);
    if(boundary==='detach')f.document.dispatchEvent({type:'matumbo:reality-lens-surface-attachment',detail:{panelId:f.views.get(ids[0]).panel.id,attached:false}});
    if(boundary==='dispose')f.bridge.dispose();
    release();await assert.rejects(pending,/STALE_PROTECTED/);if(navigation)await f.settle(navigation);
    assert.equal(f.views.get(ids[0]).detail.textContent,'');absentFromProjection(f);
  }finally{f.destroy();}
});
test('late JSON decode is rejected across revoke/regrant with identical session binding',async()=>{
  let release,started;const wait=new Promise(resolve=>{started=resolve;});let delay=true;
  const f=fixture({fetchImpl:async(url,options,normal)=>{
    const result=await normal(url,options);if(url.endsWith('/manifest')||!delay)return result;
    return {...result,json:()=>{started();return new Promise(resolve=>{release=async()=>resolve(await result.json());});}};
  }});try{
    await f.open();const pending=f.bridge.inspect(f.handle(ids[0]));pending.catch(()=>{});await wait;
    f.bridge.invalidate();delay=false;await f.bridge.refresh();await release();
    await assert.rejects(pending,/STALE_PROTECTED/);assert.equal(f.views.get(ids[0]).detail.textContent,'');
    await f.bridge.inspect(f.handle(ids[0]));assert.ok(f.views.get(ids[0]).detail.textContent.includes(marker));
  }finally{f.destroy();}
});
test('a second tap cancels the first read while its authority check is pending',async()=>{
  let releaseFirst,firstStarted,releaseContext;const firstWait=new Promise(resolve=>{firstStarted=resolve;});let count=0,holdContext=false;
  const f=fixture({resolveContext:async({signal,...binding})=>holdContext?new Promise(resolve=>{releaseContext=()=>resolve(binding);}):binding,
    fetchImpl:async(url,options,normal)=>{
      const result=await normal(url,options);if(url.endsWith('/resolve')&&++count===1){firstStarted();return new Promise(resolve=>{releaseFirst=()=>resolve(result);});}return result;
    }});try{
    await f.open();const handle=f.handle(ids[0]);const first=f.bridge.inspect(handle);first.catch(()=>{});await firstWait;
    holdContext=true;const second=f.bridge.inspect(handle);second.catch(()=>{});await flush();releaseFirst();
    await assert.rejects(first,/STALE_PROTECTED/);assert.equal(f.views.get(ids[0]).detail.textContent,'');
    releaseContext();await second;assert.ok(f.views.get(ids[0]).detail.textContent.includes(marker));
  }finally{f.destroy();}
});
test('authenticated context mismatch and corrupt manifests fail before private geometry',async()=>{
  for(const field of ['worldId','worldVersion','objectId','objectRevision','sourceRevision','regionId','sessionId']){
    const f=fixture({resolveContext:async({signal,...binding})=>({...binding,[field]:String(binding[field])+'-wrong'})});
    try{await assert.rejects(f.open(),/CONTEXT_MISMATCH/);assert.equal(privateGeometry(f).length,0);}finally{f.destroy();}
  }
  const f=fixture({fetchImpl:async(url,options,normal)=>{const result=await normal(url,options);const body=await result.json();body.entries[0].value=marker;return response(body);}});
  try{await assert.rejects(f.open(),/UNSAFE_PROTECTED/);assert.equal(privateGeometry(f).length,0);}finally{f.destroy();}
});
test('protected geometry rejects raw values and wrong canonical owner before allocation',()=>{
  const scene=new THREE.Scene(),record={id:ids[0]},index={schema:'matumbo.interior-content/v1',objectId:ids[0],objectRevision:1,sourceRevision:1,
    worldVersion:'1',sessionId:'s',protected:true,regions:[{id:'object:contents',kind:'information',label:'Protected artifacts',count:1,entries:[{id:'A'.repeat(43),kind:'information',label:'Artifact 1'}]}]};
  const mount=value=>createObjectInteriorScene({THREE,scene,record,position:{x:0,y:0,z:0},contentIndex:value});
  assert.throws(()=>mount({...index,objectId:ids[1]}),/OBJECT_BINDING_MISMATCH/);
  const corrupt=structuredClone(index);corrupt.regions[0].entries[0].value=marker;
  assert.throws(()=>mount(corrupt),/UNSAFE_PROTECTED/);assert.equal(scene.children.length,0);
});
test('authority lookup cannot reclaim a physical panel reassigned to another owner',async()=>{
  let release,started;const waiting=new Promise(resolve=>{started=resolve;});
  const f=fixture({resolveContext:({signal,...binding})=>{started();return new Promise(resolve=>{release=()=>resolve(binding);});}});
  try{
    const pending=f.open();pending.catch(()=>{});await waiting;
    const original=f.views.get(ids[0]);
    f.views.set(ids[0],{...original,featureId:'new-owner'});f.live.set('new-owner',original.panel);f.select('new-owner');
    release();await assert.rejects(pending,/SURFACE|CONTEXT/);
    assert.equal(f.live.get('new-owner'),original.panel);assert.equal(f.live.has(ids[0]),false);
    assert.ok(!f.released.includes('new-owner'));
  }finally{f.destroy();}
});
test('authority lookup cannot attach into a changed workspace',async()=>{
  let release,started;const waiting=new Promise(resolve=>{started=resolve;});
  const f=fixture({resolveContext:({signal,...binding})=>{started();return new Promise(resolve=>{release=()=>resolve(binding);});}});
  try{
    const pending=f.open();pending.catch(()=>{});await waiting;
    f.state.reality.activeId='new-workspace';release();
    await assert.rejects(pending,/SURFACE|CONTEXT/);assert.equal(f.live.has(ids[0]),false);
  }finally{f.destroy();}
});
test('a mutable host view record cannot rewrite the captured surface lease',async()=>{
  let release,started;const waiting=new Promise(resolve=>{started=resolve;});
  const f=fixture({resolveContext:({signal,...binding})=>{started();return new Promise(resolve=>{release=()=>resolve(binding);});}});
  try{
    const pending=f.open();pending.catch(()=>{});await waiting;
    const view=f.views.get(ids[0]);view.featureId='new-owner';view.status.textContent='new owner state';
    f.live.set('new-owner',view.panel);f.select('new-owner');release();
    await assert.rejects(pending,/SURFACE/);
    assert.equal(f.live.has(ids[0]),false);assert.equal(f.live.get('new-owner')===view.panel,true);
    assert.equal(view.status.textContent,'new owner state');assert.ok(!f.released.includes('new-owner'));
  }finally{f.destroy();}
});
for(const event of ['hidden','detached'])test('pending authority cannot reopen an externally '+event+' panel',async()=>{
  let release,started;const waiting=new Promise(resolve=>{started=resolve;});
  const f=fixture({resolveContext:({signal,...binding})=>{started();return new Promise(resolve=>{release=()=>resolve(binding);});}});
  try{
    const pending=f.open();pending.catch(()=>{});await waiting;
    const view=f.views.get(ids[0]);
    if(event==='hidden')view.panel.hidden=true;
    else f.document.dispatchEvent({type:'matumbo:reality-lens-surface-attachment',detail:{panelId:view.panel.id,attached:false}});
    release();await assert.rejects(pending,/STALE_PROTECTED/);
    assert.equal(f.live.has(ids[0]),false);assert.equal(f.views.get(ids[0]).detail.textContent,'');
    if(event==='hidden')assert.equal(view.panel.hidden,true);
  }finally{f.destroy();}
});
