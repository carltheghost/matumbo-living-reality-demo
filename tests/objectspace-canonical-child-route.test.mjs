import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve,sep} from 'node:path';

const root=process.env.MATUMBO_TEST_REPO_ROOT?pathToFileURL(resolve(process.env.MATUMBO_TEST_REPO_ROOT)+sep):new URL('../',import.meta.url);
const {createObjectSpaceRuntime}=await import(new URL('src/render/object-space-runtime.js',root));
const {createObjectInteriorHierarchy}=await import(new URL('src/render/object-interior-hierarchy.js',root));
const ids=['a','b','c'].map(letter=>'obj_'+letter.repeat(32));
const records=()=>ids.map((id,i)=>({id,schema:'matumbo.living-object',version:'3.1',
  identity:{objectId:id,kind:'room'},revision:{aggregate:1},worldVersion:'1',
  parentObjectId:i===1?ids[0]:null,information:{}}));
function fixture(){
  const canonical=records(),listeners=new Map(),calls=[];
  const emit=type=>{for(const listener of listeners.get(type)??[])listener({type});};
  const movement={
    subscribe(type,listener){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(listener);return()=>listeners.get(type).delete(listener);},
    getSnapshot:()=>({worldVersion:'1',sessionId:'fixture-session'}),
    enterInterior(){calls.push('enter');emit('interior-entered');return true;},
    enterNestedInterior(){calls.push('nested');emit('nested-interior-entered');return true;},
    exitInterior(){emit('interior-exited');return true;},exitNestedInterior(){emit('nested-interior-exited');return true;},
    moveInside:()=>true,rollbackInteriorEntry:()=>true,cancelInteriorTransition(){},
  };
  const runtime=createObjectSpaceRuntime({movement,worldId:'fixture-world',worldVersion:'1',
    resolveRecord:id=>canonical.find(record=>record.id===id),resolveChildren:id=>canonical.filter(record=>record.parentObjectId===id),
    getSessionContext:()=>({sessionId:'fixture-session'}),
    mountInterior:()=>({entry:{x:0,y:0,z:2},inside:{x:0,y:0,z:0},commit(){},dispose(){}})});
  return {runtime,movement,canonical,calls};
}
test('canonical Object-One content-array child enters through the existing runtime',async()=>{
  const f=fixture();try{
    await f.runtime.enterInside(ids[0],'object:contents');
    assert.equal(f.runtime.getInsideSnapshot().current.region.content[0].kind,'nested-object');
    await f.runtime.enterNested(ids[1]);
    assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item=>item.objectId),ids.slice(0,2));
    assert.deepEqual(f.calls,['enter','nested']);
  }finally{f.runtime.destroy();}
});
test('canonical child lookup still rejects moved or detached children from an open parent',async()=>{
  for(const nextParent of [ids[2],null]){
    const f=fixture();try{
      await f.runtime.enterInside(ids[0],'object:contents');
      f.canonical[1].parentObjectId=nextParent;f.canonical[1].revision.aggregate++;
      await assert.rejects(f.runtime.enterNested(ids[1]),/NESTED_OBJECT_PARENT_CHANGED/);
      assert.equal(f.runtime.depth,1);assert.deepEqual(f.calls,['enter']);
      await f.runtime.exitInside();
      if(nextParent){await f.runtime.enterInside(nextParent,'object:contents');await f.runtime.enterNested(ids[1]);assert.equal(f.runtime.depth,2);}
    }finally{f.runtime.destroy();}
  }
});
test('hierarchy follows the same typed array reference and rejects an evidence objectId',async()=>{
  const f=fixture(),entered=[];
  for(const [kind,present,allowed] of [['nested-object',true,true],['evidence',true,false],['nested-object',false,false]]){
   for(const key of ['value','objectRef','childObjectId']){
    const hierarchy=createObjectInteriorHierarchy({movement:f.movement,objectId:ids[0],worldId:'fixture-world',worldVersion:'1',sessionId:'s',
      onEnterNested:context=>entered.push(context.targetObjectId),
      manifest:{schema:'matumbo.object-interior/v1',objectId:ids[0],worldId:'fixture-world',worldVersion:'1',nodes:[
        {id:'object:contents',parentId:null,content:[{kind,present,[key]:key==='value'?{objectId:ids[1]}:ids[1]}]}]}});
    try{if(allowed)hierarchy.enterNested(ids[1]);else assert.throws(()=>hierarchy.enterNested(ids[1]),/NOT_IN_CANONICAL_INTERIOR/);}finally{hierarchy.destroy();}
   }
  }
  assert.deepEqual(entered,[ids[1],ids[1],ids[1]]);f.runtime.destroy();
});
test('a failing invalidation sink clears other sinks and does not poison later entry',async()=>{
  const f=fixture(),events=[];
  const stop=f.runtime.subscribeInvalidation(()=>{events.push('first');throw new Error('cleanup failed');});
  const stopSecond=f.runtime.subscribeInvalidation(()=>events.push('second'));
  await assert.rejects(f.runtime.enterInside(ids[0]),/INVALIDATION_FAILED/);
  assert.deepEqual(events,['first','second']);assert.equal(f.runtime.depth,0);
  stop();stopSecond();await f.runtime.enterInside(ids[0]);assert.equal(f.runtime.depth,1);f.runtime.destroy();
});
test('destroy disposes committed geometry despite an invalidation sink error',async()=>{
  const f=fixture();await f.runtime.enterInside(ids[0]);
  f.runtime.subscribeInvalidation(()=>{throw new Error('cleanup failed');});
  assert.throws(()=>f.runtime.destroy(),/INVALIDATION_FAILED/);assert.equal(f.runtime.depth,0);
  await assert.rejects(f.runtime.enterInside(ids[0]),/CLOSED/);
});
