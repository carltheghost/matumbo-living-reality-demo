// Actual encrypted Python gateway + existing JS inspection/navigation/geometry.
// Process-pipe transport, DOM and Assembly ports are component adapters. This
// suite does not claim HTTP/TLS, WebGL rendering, native input or phone acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {fixture,ids,response} from '../../protected-renderer-fixture.mjs';

const PRIVATE='SYNTHETIC_PROTECTED_RENDERER_';
async function nativeFixture(){
  const child=spawn(process.env.MATUMBO_PYTHON??'python',[fileURLToPath(new URL('gateway_stdio.py',import.meta.url))],{stdio:['pipe','pipe','pipe']});
  const pending=new Map();let serial=0,errorOutput='';
  child.stderr.on('data',value=>{errorOutput=(errorOutput+String(value)).slice(-1000);});
  const reader=createInterface({input:child.stdout});
  reader.on('line',line=>{
    const message=JSON.parse(line),job=pending.get(message.id);if(!job)return;
    pending.delete(message.id);clearTimeout(job.timer);
    if(message.ok)job.resolve(message.value);else job.reject(new Error('NATIVE_GATEWAY_'+message.error));
  });
  const done=new Promise(resolve=>child.once('close',code=>{
    for(const job of pending.values()){clearTimeout(job.timer);job.reject(new Error('NATIVE_GATEWAY_EXIT_'+code));}
    pending.clear();resolve(code);
  }));
  function call(op,body={}){
    const id=++serial;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(new Error('NATIVE_GATEWAY_TIMEOUT_'+op));},12000);
      pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({id,op,body})+'\n');
    });
  }
  const state=await call('state'),records=state.records,session=state.session;
  const replace=next=>{records.splice(0,records.length,...next.records);Object.assign(session,next.session);return next;};
  const f=fixture({records,session,worldId:state.worldId,
    resolveRecord:async id=>{const next=replace(await call('state'));return next.records.find(record=>record.id===id);},
    resolveContext:({objectId,regionId})=>call('context',{objectId,regionId}),
    fetchImpl:async(url,options)=>{
      try{return response(await call(url.endsWith('/manifest')?'manifest':'resolve',JSON.parse(options.body)));}
      catch(error){if(error.message==='NATIVE_GATEWAY_Denied')return response({},false);throw error;}
    }});
  async function close(){
    f.destroy();await call('release');child.stdin.end();
    const timer=setTimeout(()=>child.kill('SIGTERM'),2000);
    try{assert.equal(await done,0,'native component process exited cleanly');assert.equal(errorOutput,'');}finally{clearTimeout(timer);reader.close();}
  }
  return {...f,call,replace,close};
}
function safeProjection(f){
  const data=[];f.scene.traverse(object=>data.push(object.userData));
  for(const value of [data,f.records,f.runtime.getInsideSnapshot(),f.bridge.getSnapshot(),f.published])assert.equal(JSON.stringify(value).includes(PRIVATE),false);
}
test('native encrypted parent and nested child reach only their exact private DOM sinks',async()=>{
  const f=await nativeFixture();try{
    const neighbor=f.views.get('neighbor'),pinned=f.views.get('pinned'),pinnedRoot=f.roots.get('pinned');
    await f.open();assert.equal(f.views.get(ids[0]).detail.textContent,'');
    await f.bridge.inspect(f.handle(ids[0]));assert.ok(f.views.get(ids[0]).detail.textContent.includes(PRIVATE+'PARENT_A'));
    f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));
    const receipt=await f.bridge.inspect(f.handle(ids[1]));assert.equal(receipt.objectId,ids[1]);assert.equal('value' in receipt,false);
    assert.ok(f.views.get(ids[1]).detail.textContent.includes(PRIVATE+'CHILD'));assert.equal(f.views.get(ids[0]).detail.textContent,'');
    safeProjection(f);
    f.select(ids[0]);await f.settle(f.bridge.back());assert.equal(f.runtime.depth,1);
    assert.equal(f.views.get(ids[1]).detail.textContent,'');assert.equal(f.live.get('neighbor'),neighbor.panel);assert.equal(f.live.get('pinned'),pinned.panel);
    assert.equal(pinned.draft.value,'unsaved pinned');assert.equal(f.roots.get('pinned'),pinnedRoot);assert.equal(pinnedRoot.userData.locked,true);
  }finally{await f.close();}
});
test('native encrypted move denies old parent and old handle, then admits the current parent',async()=>{
  const f=await nativeFixture();try{
    await f.open();f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));
    const oldHandle=f.handle(ids[1]),oldBinding=f.bridge.getSnapshot().binding;
    f.select(ids[0]);await f.settle(f.bridge.back());await f.call('move',{parentId:ids[2]});
    f.select(ids[1]);await assert.rejects(f.settle(f.bridge.enterNested(ids[1])),/NESTED_OBJECT_PARENT_CHANGED/);
    const {sessionId,...scope}=oldBinding;
    await assert.rejects(f.call('resolve',{...scope,contentId:oldHandle}),/NATIVE_GATEWAY_Denied/);
    f.select(ids[0]);await f.settle(f.bridge.back());await f.open(ids[2]);
    f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));await f.bridge.inspect(f.handle(ids[1]));
    assert.equal(f.runtime.getInsideSnapshot().objectPath[0].objectId,ids[2]);assert.equal(f.bridge.getSnapshot().binding.objectRevision,2);
    assert.ok(f.views.get(ids[1]).detail.textContent.includes(PRIVATE+'CHILD'));safeProjection(f);
  }finally{await f.close();}
});
test('paused native encrypted read cannot mount after Back',async()=>{
  const f=await nativeFixture();try{
    await f.open();f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));await f.call('pause');
    const read=f.bridge.inspect(f.handle(ids[1]));read.catch(()=>{});await f.call('wait-read');
    f.select(ids[0]);const back=f.bridge.back();assert.equal(f.views.get(ids[1]).detail.textContent,'');
    await f.settle(back);await f.call('release');await assert.rejects(read,/STALE_PROTECTED/);
    assert.equal(f.runtime.depth,1);assert.equal(f.views.get(ids[1]).detail.textContent,'');safeProjection(f);
  }finally{await f.close();}
});
test('native session revocation during encrypted read seals detail while neighbors remain',async()=>{
  const f=await nativeFixture();try{
    await f.open();await f.bridge.inspect(f.handle(ids[0]));await f.call('pause');
    const read=f.bridge.inspect(f.handle(ids[0]));read.catch(()=>{});await f.call('wait-read');
    f.bridge.invalidate();await f.call('revoke');f.session.authorizationEpoch='revoked';
    await f.call('release');await assert.rejects(read,/STALE_PROTECTED|DENIED_OR_UNAVAILABLE/);
    assert.equal(f.views.get(ids[0]).detail.textContent,'');assert.equal(f.live.get('pinned'),f.views.get('pinned').panel);
    await assert.rejects(f.bridge.refresh(),/NATIVE_GATEWAY_Denied/);safeProjection(f);
  }finally{await f.close();}
});
test('a canonical child move during native encrypted read rejects the captured ciphertext',async()=>{
  const f=await nativeFixture();try{
    await f.open();f.select(ids[1]);await f.settle(f.bridge.enterNested(ids[1]));await f.call('pause');
    const read=f.bridge.inspect(f.handle(ids[1]));read.catch(()=>{});await f.call('wait-read');
    await f.call('move',{parentId:ids[2]});await f.call('release');
    await assert.rejects(read,/DENIED_OR_UNAVAILABLE/);
    assert.equal(f.views.get(ids[1]).detail.textContent,'');assert.equal(f.bridge.getSnapshot().active,false);safeProjection(f);
  }finally{await f.close();}
});
