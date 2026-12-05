import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {createUniversalRealityBridge} from '../src/render/universal-reality-bridge.js';
import {GeometryArtifactStore,MemoryGeometryArtifactBackend} from '../src/domains/geometry-artifact-store.js';
import {createUniversalObjectRenderer} from '../src/universal/universal-object-renderer.js';
import {observeUniversalStartup} from './browser-universal-startup.mjs';

function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}

test('completed real bridge syncs remain observable when every later poll lands in the next sync',async()=>{
  const backend=new MemoryGeometryArtifactBackend();
  let pause=null;
  const artifactStore=new GeometryArtifactStore({backend});
  const root=new THREE.Group();
  const featureObject={root,feature:{id:'academy',label:'Academy'},shape:'irregular'};
  const scope={
    __MATUMBO_RUNTIME__:{getState:()=> 'ready'},
    __TUMBO_REALITY_ASSEMBLY__:{active:true,getSnapshot:()=>({selectedId:'academy',objects:[{id:'academy'}]}),getFeatureObject:()=>featureObject},
    __TUMBO_ACADEMY__:{async getSnapshot(){
      if(pause){const current=pause;pause=null;current.entered.resolve();await current.release.promise;}
      return {records:[{id:'lesson-1',title:'One'},{id:'lesson-2',title:'Two'}]};
    }},
    location:{search:'?feature=reality-lens'},
    addEventListener(){},removeEventListener(){},setInterval(){return 0;},clearInterval(){},
  };
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const bridge=createUniversalRealityBridge({scope,renderer,artifactStore});
  try{
    await bridge.sync();
    const sampledBusy=[],completed=[];
    // Each successful sync finishes between samples. This reproduces the old
    // gate's blind spot without depending on CPU speed or a real 45-second wait.
    for(let round=0;round<9;round++){
      const current={entered:deferred(),release:deferred()};
      pause=current;
      const pending=bridge.sync();
      await current.entered.promise;
      sampledBusy.push(bridge.getSnapshot().syncing);
      const observation=observeUniversalStartup({timeoutMs:1000,scope});
      current.release.resolve();
      const result=await observation;
      await pending;
      assert.deepEqual(result.sync,{status:'completed',value:true});
      assert.equal(result.sameBridge,true);
      assert.equal(result.universal.syncing,false);
      assert.equal(result.universal.featureCount,1);
      assert.equal(result.universal.universalObjectCount,3);
      assert.equal(result.universal.geometryPreparationError,null);
      completed.push(result.universal.features.academy.entityIds);
    }
    assert.ok(sampledBusy.every(Boolean),'the old idle-poll predicate misses all nine completed cycles');
    assert.ok(completed.every(ids=>ids.length===3),'every observed completion retains actual canonical geometry');
  }finally{bridge.destroy();}
});

test('a stuck sync consumes only its remaining deadline and preserves failure diagnostics',async()=>{
  const scope={__TUMBO_UNIVERSAL_OBJECTS__:{sync:()=>new Promise(()=>{}),getSnapshot:()=>({syncing:true,featureCount:0})}};
  const result=await observeUniversalStartup({timeoutMs:10,scope});
  assert.equal(result.sync.status,'timeout');
  assert.equal(result.universal.syncing,true);
  assert.equal(result.universal.featureCount,0);
});

test('sync rejection cannot become readiness and retains the original preparation error',async()=>{
  const scope={__TUMBO_UNIVERSAL_OBJECTS__:{sync:()=>Promise.reject(new Error('geometry storage unavailable')),getSnapshot:()=>({syncing:false,geometryPreparationError:'geometry storage unavailable'})}};
  const result=await observeUniversalStartup({timeoutMs:1000,scope});
  assert.deepEqual(result.sync,{status:'error',message:'geometry storage unavailable'});
  assert.equal(result.universal.geometryPreparationError,'geometry storage unavailable');
});

test('a bridge replaced during preparation cannot reuse another bridge completion',async()=>{
  const gate=deferred();
  const old={sync:()=>gate.promise,getSnapshot:()=>({syncing:false})};
  const scope={__TUMBO_UNIVERSAL_OBJECTS__:old};
  const observation=observeUniversalStartup({timeoutMs:1000,scope});
  await Promise.resolve();
  scope.__TUMBO_UNIVERSAL_OBJECTS__={getSnapshot:()=>({syncing:true,featureCount:0})};
  gate.resolve(true);
  const result=await observation;
  assert.equal(result.sync.status,'completed');
  assert.equal(result.sameBridge,false);
  assert.equal(result.universal.syncing,true);
});

test('missing, unavailable and expired sync observations never acquire success',async()=>{
  for(const scope of [{},{__TUMBO_UNIVERSAL_OBJECTS__:{getSnapshot:()=>({syncing:false})}}]){
    assert.equal((await observeUniversalStartup({timeoutMs:1000,scope})).sync.status,'unavailable');
  }
  for(const timeoutMs of [0,-1,NaN,Infinity]){
    let calls=0;
    const scope={__TUMBO_UNIVERSAL_OBJECTS__:{sync(){calls++;return Promise.resolve(true);},getSnapshot:()=>({syncing:false})}};
    assert.equal((await observeUniversalStartup({timeoutMs,scope})).sync.status,'unavailable');
    assert.equal(calls,0);
  }
  const scope={__TUMBO_UNIVERSAL_OBJECTS__:{sync:async()=>false,getSnapshot:()=>({syncing:false})}};
  assert.deepEqual((await observeUniversalStartup({timeoutMs:1000,scope})).sync,{status:'completed',value:false});
});
