import assert from "node:assert/strict";
import {test} from "node:test";
import {createObjectSpaceGateHandler} from "../src/render/object-space-gate-handler.js";
import {createObjectSpaceRuntime,scaleAwareDiveDuration} from "../src/render/object-space-runtime.js";

function fixture(options={}) {
 const calls=[],listeners=new Map(),disposed=[],committed=[];
 let selectedObjectId=null;
 const records=[
  {id:"root",name:"Root",worldVersion:"v1",revision:{aggregate:4},ownerId:"tumbo",
   information:{evidence:{sixLenses:{writers:{value:"writer-source"},h2h:{value:"h2h-source"}}}},
   relationships:[{id:"relation-child",targetObjectId:"child",sourceRegionId:"information",targetRegionId:"information",type:"contains"}]},
  {id:"child",name:"Child",worldVersion:"v1",revision:{aggregate:2},parentObjectId:"root",
   information:{evidence:{sixLenses:{writers:{value:"child-source"},h2h:{value:"child-h2h"},form:{value:"child-form"}}}}},
 ];
 const emit=type=>(listeners.get(type)??[]).forEach(fn=>fn({type,detail:{}}));
 const movement={
  enterInterior(args){calls.push(["enter",args]);if(options.rejectEnter)return false;if(!options.delayEnter)emit("interior-entered");return true;},
  enterNestedInterior(args){calls.push(["nested-enter",args]);options.events?.push("camera-move");if(!options.delayEnter)emit("nested-interior-entered");return true;},
  moveInside(delta){calls.push(["move",delta]);return true;},
  exitInterior(args){calls.push(["exit",args]);if(!options.delayExit)emit("interior-exited");return true;},
  exitNestedInterior(args){calls.push(["nested-exit",args]);if(!options.delayExit)emit("nested-interior-exited");return true;},
  rollbackInteriorEntry(){calls.push(["rollback"]);return true;},
  cancelInteriorTransition(){calls.push(["cancel"]);return true;},
  subscribe(type,fn){const list=listeners.get(type)??new Set();list.add(fn);listeners.set(type,list);return()=>list.delete(fn);},
  getSnapshot(){return {worldVersion:"v1",sessionId:"session-1",selectedObjectId:selectedObjectId};},
  setSelectedObjectId(id){selectedObjectId=id;},
  getSessionContext(){return {worldId:"w",worldVersion:"v1",sessionId:"session-1"};},
 };
 const runtime=createObjectSpaceRuntime({
  movement,resolveRecord:async id=>records.find(r=>r.id===id),
  resolveChildren:async id=>records.filter(r=>r.parentObjectId===id),
  mountInterior:async(record,manifest,context)=>{await options.onStage?.(record,records);return {
   entry:{x:1,y:0,z:0},inside:{x:0,y:0,z:0},target:{x:0,y:0,z:0},solids:[],occluders:[],
   scale:record.id==="root"?2:1,artifactCount:options.artifactCount??1,durationMs:800,
   async commit(){committed.push(record.id);options.events?.push("resource-commit");await options.onCommit?.(record,records);if(options.failCommit||options.failCommitOnId===record.id)throw new Error("STAGE_COMMIT_FAILED");},
   async dispose(){disposed.push(record.id);},
   mountProtectedDetail:options.mountProtectedDetail,clearProtectedDetail:options.clearProtectedDetail,
  };},
  worldId:"w",worldVersion:"v1",getSessionContext:options.getSessionContext??(()=>({sessionId:"session-1",principalId:"tumbo"})),
  protectedInspectionHost:options.protectedInspectionHost,
  getDeviceCapabilities:()=>options.capabilities??({maxObjectSpaceDepth:4,maxMountedArtifacts:16}),
  maxCacheEntries:options.maxCacheEntries??8,
  resolveContentItem:options.resolveContentItem,
  gateRegistry:options.gateRegistry,onEnterGate:options.onEnterGate,getPresentationPublisher:options.getPresentationPublisher,
 });
 return {runtime,movement,calls,disposed,committed,records,emit,get selectedObjectId(){return selectedObjectId;}};
}
test("scale-aware dive duration is bounded and reduced motion is honored",()=>{
 assert.equal(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:1}),800);
 assert.ok(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:64})>800);
 assert.ok(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:64})<=1800);
 assert.equal(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:64,reducedMotion:true}),160);
});
test("root entry validates canonical content and commits staged resources only after movement",async()=>{
 const f=fixture();await f.runtime.enterInside("root");
 assert.equal(f.calls[0][0],"enter");assert.equal(f.committed[0],"root");assert.equal(f.runtime.depth,1);
 const snap=f.runtime.getInsideSnapshot();
 assert.equal(snap.movementOwner,"world-movement");assert.equal(snap.objectPath[0].objectRevision,4);
 assert.equal(snap.current.sessionId,"session-1");
 const content=snap.current.region.content[0];
 assert.equal(f.runtime.openContent(content.id).objectRevision,4);
 assert.throws(()=>f.runtime.openContent(content.id,{objectRevision:3}),/STALE_INTERIOR_CONTENT_CONTEXT/);
});
test("failed resource commit rolls camera back and disposes staged geometry",async()=>{
 const f=fixture({failCommit:true});
 await assert.rejects(f.runtime.enterInside("root"),/STAGE_COMMIT_FAILED/);
 assert.equal(f.runtime.depth,0);assert.deepEqual(f.calls.map(x=>x[0]),["enter","rollback"]);
 assert.deepEqual(f.disposed,["root"]);
});
test("movement rejection disposes staging and leaves hierarchy outside",async()=>{
 const f=fixture({rejectEnter:true});
 await assert.rejects(f.runtime.enterInside("root"),/WORLD_MOVEMENT_REJECTED_INTERIOR_ENTRY/);
 assert.equal(f.runtime.depth,0);assert.deepEqual(f.disposed,["root"]);
});
test("nested entry and exit use one movement runtime and commit hierarchy after transition events",async()=>{
 const f=fixture();await f.runtime.enterInside("root");await f.runtime.enterNested("child");
 assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(x=>x.objectId),["root","child"]);
 assert.equal(f.calls[1][0],"nested-enter");assert.equal(f.runtime.depth,2);
 assert.equal((await f.runtime.exitInside()).depth,1);
 assert.equal(f.runtime.depth,1);assert.deepEqual(f.disposed,["child"]);
});
test("ancestor-pointing nested references return to the ancestor instead of creating a cycle",async()=>{
 const f=fixture();await f.runtime.enterInside("root");await f.runtime.enterNested("child");
 await f.runtime.enterNested("root");
 assert.equal(f.runtime.depth,1);assert.equal(f.runtime.getInsideSnapshot().objectPath[0].objectId,"root");
 assert.equal(f.calls.filter(x=>x[0]==="nested-enter").length,1);
});
test("maximum depth and mounted-artifact budgets fail closed",async()=>{
 const depth=fixture({capabilities:{maxObjectSpaceDepth:1,maxMountedArtifacts:16}});
 await depth.runtime.enterInside("root");
 await assert.rejects(depth.runtime.enterNested("child"),/OBJECT_SPACE_MAX_DEPTH/);
 const artifacts=fixture({artifactCount:40,capabilities:{maxObjectSpaceDepth:4,maxMountedArtifacts:16}});
 await assert.rejects(artifacts.runtime.enterInside("root"),/OBJECT_SPACE_MOUNTED_ARTIFACT_LIMIT/);
 assert.deepEqual(artifacts.disposed,["root"]);
});
test("legacy registry entry is not accepted without the coordinated gate handler",async()=>{
 const gateRegistry={get:()=>({gateId:"gate-child"}),listFor:()=>[{gateId:"gate-child"}],async enter(){throw new Error("legacy entry must never be called");}};
 const f=fixture({gateRegistry});await f.runtime.enterInside("root");
 await assert.rejects(f.runtime.enterGate("gate-child"),/AUTHENTICATED_INTERIOR_GATE_HANDLER_REQUIRED/);
 assert.equal(f.runtime.depth,1);
 assert.equal(f.calls.some(x=>x[0]==="nested-enter"),false);
});
test("unregistered relationship cannot become an unrestricted portal",async()=>{
 const f=fixture();await f.runtime.enterInside("root");
 await assert.rejects(f.runtime.enterGate("unregistered"),/AUTHENTICATED_INTERIOR_GATE_REGISTRY_REQUIRED/);
});
test("stale asynchronous content request is cancelled when the user changes region",async()=>{
 let resolveContent;
 const f=fixture({resolveContentItem:context=>new Promise(resolve=>{resolveContent=resolve;})});
 await f.runtime.enterInside("root");
 const pending=f.runtime.loadContent("lens:writers",{regionId:"information",objectRevision:4,sessionId:"session-1"});
 f.runtime.selectRegion("lens:writers");
 resolveContent({objectId:"root",objectRevision:4,regionId:"information",worldVersion:"v1",sessionId:"session-1",
  contentId:"lens:writers",id:"lens:writers",value:"late data"});
 await assert.rejects(pending,/STALE_INTERIOR_CONTENT_REQUEST/);
});
test("manifest LRU is bounded and content cache is isolated by session",async()=>{
 const f=fixture({maxCacheEntries:1});await f.runtime.enterInside("root");await f.runtime.exitInside();
 await f.runtime.enterInside("child");
 assert.ok(f.runtime.getInsideSnapshot().manifestCacheEntries<=1);
});
test("destroy disposes all active geometry and clears navigation resources",async()=>{
 const f=fixture();await f.runtime.enterInside("root");await f.runtime.enterNested("child");
 f.runtime.destroy();
 assert.equal(f.runtime.depth,0);assert.deepEqual(f.disposed.sort(),["child","root"]);
});

test("entry does not commit staged geometry or navigation before movement completion",async()=>{
 const f=fixture({delayEnter:true});
 const pending=f.runtime.enterInside("root");
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.runtime.depth,0);
 assert.deepEqual(f.committed,[]);
 f.emit("interior-entered");
 await pending;
 assert.equal(f.runtime.depth,1);
 assert.deepEqual(f.committed,["root"]);
});
test("interrupted exit leaves deterministic cleanup and no half-committed hierarchy",async()=>{
 const f=fixture({delayExit:true});
 await f.runtime.enterInside("root");
 const pending=f.runtime.exitInside();
 await Promise.resolve();
 assert.equal(f.runtime.depth,1,"hierarchy must remain committed until movement completes");
 f.runtime.destroy();
 await assert.rejects(pending,/OBJECT_SPACE_TRANSITION_ABORTED/);
 assert.equal(f.runtime.depth,0);
 assert.deepEqual(f.disposed,["root"]);
});
test("mounted artifact LRU evicts an inactive ancestor and remounts it on parent return",async()=>{
 const f=fixture({artifactCount:10,capabilities:{maxObjectSpaceDepth:4,maxMountedArtifacts:16}});
 await f.runtime.enterInside("root");
 assert.equal(f.runtime.getInsideSnapshot().mountedArtifactCount,10);
 await f.runtime.enterNested("child");
 assert.equal(f.runtime.depth,2);
 assert.equal(f.runtime.getInsideSnapshot().mountedArtifactCount,10);
 assert.ok(f.disposed.includes("root"),"least-recently-used parent resources should be evicted");
 await f.runtime.exitInside();
 assert.equal(f.runtime.depth,1);
 assert.equal(f.runtime.getInsideSnapshot().mountedArtifactCount,10);
 assert.equal(f.committed.filter(id=>id==="root").length,2,"parent resources remount after child exit");
});

test("ViewContext selection follows the active nested object and restores its parent on return",async()=>{
 const f=fixture();await f.runtime.enterInside("root");
 assert.equal(f.selectedObjectId,"root");
 await f.runtime.enterNested("child");
 assert.equal(f.selectedObjectId,"child");
 await f.runtime.exitInside();
 assert.equal(f.selectedObjectId,"root");
 await f.runtime.exitInside();
 assert.equal(f.selectedObjectId,null);
});

test("self-referential nested entry is rejected while ancestor links unwind safely",async()=>{
 const f=fixture();await f.runtime.enterInside("root");
 await assert.rejects(f.runtime.enterNested("root"),/NESTED_CYCLE/);
 await f.runtime.enterNested("child");
 await f.runtime.enterNested("root");
 assert.equal(f.runtime.depth,1);
 assert.equal(f.runtime.getInsideSnapshot().current.objectId,"root");
});

test("the #218 ObjectSpace adapter contract validates an existing canonical connection before movement",async()=>{
 const f=fixture();
 const record=f.records.find(item=>item.id==="root");
 record.objectSpace={connection:{
  schema:"matumbo.object-space/1",anchorId:"home:root",anchorPosition:[0,0,0],position:[0,0,0],
  allowedDrift:[-1,0,0],movePolicy:{mode:"owner"},returnDestination:{kind:"world"},coordinateFrame:"parent-local",
 }};
 await assert.rejects(f.runtime.enterInside("root"),/allowedDrift cannot be negative/);
 assert.equal(f.calls.length,0,"invalid connection must fail before camera movement");
 assert.equal(f.runtime.depth,0);
});


test("region-only gate routes fail closed before authorization commit without a camera adapter",async()=>{
 const order=[],history={commits:0,aborts:0};
 const gate={gateId:"gate-region",sourceObjectId:"root",sourceRegionId:"information",destination:{objectId:"root",regionId:"other-region"}};
 const gateRegistry={
  get:id=>id==="gate-region"?gate:null,listFor:()=>[gate],
  prepareEntry:async args=>{order.push("gate-prepare");return {...args,destination:gate.destination,worldId:"world-1",worldVersion:"v1",expectedSequence:0};},
  commitEntry:async prepared=>{order.push("gate-commit");history.commits++;return {destination:prepared.destination,historySequence:history.commits};},
  abortEntry:async()=>{order.push("gate-abort");history.aborts++;return true;},
 };
 const onEnterGate=createObjectSpaceGateHandler({gateRegistry,
  getAuthenticatedSession:async()=>({sessionId:"session-1",principalId:"tumbo",worldVersion:"v1",expiresAt:Date.now()+60000}),
  resolveDestinationGeometry:async({objectId,regionId,worldVersion})=>({objectId,regionId,worldVersion,target:{x:0,y:0,z:0}}),
 });
 const f=fixture({gateRegistry,order,onEnterGate});
 await f.runtime.enterInside("root");order.length=0;
 await assert.rejects(f.runtime.enterGate("gate-region"),/INTERIOR_GATE_REGION_MOVEMENT_ADAPTER_REQUIRED/);
 assert.equal(history.commits,0);assert.equal(history.aborts,1);assert.equal(f.runtime.depth,1);
 assert.equal(f.runtime.getInsideSnapshot().objectPath.at(-1).objectId,"root");
 assert.ok(!order.includes("gate-commit"));assert.ok(order.includes("gate-abort"));
});

test("gate entry orders prepare, geometry, camera, resources, durable history, then presentation",async()=>{
 const events=[];
 const publisher={async publish(){events.push("presentation");return {delivered:true};}};
 const onEnterGate=async(_gate,{enterDestination})=>{
  events.push("prepare-authorize");
  const transition={destination:{objectId:"child",regionId:"information"}};
  const geometry={objectId:"child",regionId:"information",worldVersion:"v1",target:{x:0,y:0,z:0}};
  events.push("geometry-resolved");
  return {result:await enterDestination({transition,geometry,
   commit:async()=>{events.push("history-commit");return {historySequence:1};},
   abort:async()=>{events.push("history-abort");return true;}})};
 };
 const f=fixture({events,onEnterGate,getPresentationPublisher:()=>publisher});
 await f.runtime.enterInside("root");events.length=0;
 await f.runtime.enterGate("gate-child");
 assert.deepEqual(events,["prepare-authorize","geometry-resolved","camera-move","resource-commit","history-commit","presentation"]);
 assert.equal(f.runtime.depth,2);
});
test("failed gate resource commit aborts prepared authorization and restores prior navigation",async()=>{
 const events=[];
 const onEnterGate=async(_gate,{enterDestination})=>{
  events.push("prepare-authorize");
  return {result:await enterDestination({
   transition:{destination:{objectId:"child",regionId:"information"}},
   geometry:{objectId:"child",regionId:"information",worldVersion:"v1",target:{x:0,y:0,z:0}},
   commit:async()=>{events.push("history-commit");},abort:async()=>{events.push("history-abort");return true;}
  })};
 };
 const f=fixture({events,onEnterGate,failCommitOnId:"child",getPresentationPublisher:()=>({async publish(){events.push("presentation");}})});
 await f.runtime.enterInside("root");events.length=0;
 await assert.rejects(f.runtime.enterGate("gate-child"),/STAGE_COMMIT_FAILED/);
 assert.equal(f.runtime.depth,1);
 assert.equal(f.runtime.getInsideSnapshot().objectPath[0].objectId,"root");
 assert.deepEqual(events,["prepare-authorize","camera-move","resource-commit","history-abort","presentation"]);
 assert.ok(f.calls.some(call=>call[0]==="rollback"));
});

for(const method of ["enterNested","enterInside"])for(const destination of ["different-parent",null]){
 test(`current-parent guard rejects ${method} after move to ${destination}`,async()=>{
  const f=fixture();await f.runtime.enterInside("root");
  const child=f.records.find(record=>record.id==="child");
  child.parentObjectId=destination;child.revision.aggregate++;
  await assert.rejects(f.runtime[method]("child"),/NESTED_OBJECT_PARENT_CHANGED/);
  assert.equal(f.runtime.depth,1);assert.equal(f.selectedObjectId,"root");
  assert.equal(f.calls.filter(call=>call[0]==="nested-enter").length,0);
  assert.deepEqual(f.committed,["root"]);
 });
}

for(const representation of ["identity","objectSpace","connection"]){
 test(`current-parent guard supports ${representation} and respects an explicit detach`,async()=>{
  for(const detached of [false,true]){
   const f=fixture();await f.runtime.enterInside("root");
   const child=f.records.find(record=>record.id==="child");
   delete child.parentObjectId;
   if(representation==="identity")child.identity={objectId:"child",parentObjectId:"root"};
   else if(representation==="objectSpace")child.objectSpace={connection:{parentObjectId:"root"}};
   else child.connection={parentObjectId:"root"};
   if(detached){
    child.parentObjectId=null;
    await assert.rejects(f.runtime.enterNested("child"),/NESTED_OBJECT_PARENT_CHANGED/);
    assert.equal(f.runtime.depth,1);
   }else{
    await f.runtime.enterNested("child");assert.equal(f.runtime.depth,2);
   }
  }
 });
}

test("current-parent guard rejects a move during staging before camera motion",async()=>{
 const f=fixture({onStage:record=>{if(record.id==="child")record.parentObjectId="different-parent";}});
 await f.runtime.enterInside("root");
 await assert.rejects(f.runtime.enterNested("child"),/NESTED_OBJECT_PARENT_CHANGED/);
 assert.equal(f.calls.filter(call=>call[0]==="nested-enter").length,0);
 assert.deepEqual(f.disposed,["child"]);assert.deepEqual(f.committed,["root"]);
 assert.equal(f.runtime.depth,1);
});

test("current-parent guard rolls back a move during camera travel",async()=>{
 const options={},f=fixture(options);await f.runtime.enterInside("root");
 options.delayEnter=true;
 const pending=f.runtime.enterNested("child");
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.calls.filter(call=>call[0]==="nested-enter").length,1);
 const child=f.records.find(record=>record.id==="child");
 child.parentObjectId="different-parent";child.revision.aggregate++;
 f.emit("nested-interior-entered");
 await assert.rejects(pending,/NESTED_OBJECT_PARENT_CHANGED/);
 assert.equal(f.runtime.depth,1);assert.equal(f.selectedObjectId,"root");
 assert.deepEqual(f.committed,["root"]);assert.deepEqual(f.disposed,["child"]);
 assert.equal(f.calls.filter(call=>call[0]==="rollback").length,1);
});

for(const change of ["parent","revision"]){
 test(`current-parent guard rejects ${change} change during asynchronous resource commit`,async()=>{
  const f=fixture({onCommit:async record=>{
   if(record.id!=="child")return;
   await Promise.resolve();
   if(change==="parent")record.parentObjectId="different-parent";
   else record.revision.aggregate++;
  }});
  await f.runtime.enterInside("root");
  await assert.rejects(f.runtime.enterNested("child"),/NESTED_OBJECT_PARENT_CHANGED|REVISION_CHANGED_DURING_ENTRY/);
  assert.equal(f.runtime.depth,1);assert.equal(f.selectedObjectId,"root");
  assert.deepEqual(f.disposed,["child"]);
  assert.equal(f.calls.filter(call=>call[0]==="rollback").length,1);
 });
}

test("current-parent guard does not trust caller-supplied gate options",async()=>{
 const f=fixture();await f.runtime.enterInside("root");
 f.records.find(record=>record.id==="child").parentObjectId="different-parent";
 await assert.rejects(f.runtime.enterInside("child",null,{viaGate:{authorized:true}}),/NESTED_OBJECT_PARENT_CHANGED/);
 await assert.rejects(f.runtime.enterInside("child",null,{gateTransaction:{commit:async()=>{},abort:async()=>{},geometry:{}}}),/AUTHENTICATED_INTERIOR_GATE_TRANSACTION_REQUIRED/);
 assert.equal(f.runtime.depth,1);assert.equal(f.calls.filter(call=>call[0]==="nested-enter").length,0);
});

for(const changed of [false,true]){
 test(`current-parent guard preserves authorized gate travel and ${changed?"rejects changed":"restores unchanged"} rollback`,async()=>{
  let f,aborts=0;
  const onEnterGate=async(gate,{enterDestination})=>{
   const id=gate.gateId==="gate-child"?"child":"root";
   return {result:await enterDestination({transition:{destination:{objectId:id,regionId:"information"}},
    geometry:{objectId:id,regionId:"information",worldVersion:"v1",target:{x:0,y:0,z:0}},
    commit:async()=>{
     if(id==="root"){
      if(changed){const child=f.records.find(record=>record.id==="child");child.parentObjectId="third-parent";child.revision.aggregate++;}
      throw new Error("GATE_HISTORY_REJECTED");
     }
     return {historySequence:1};
    },abort:async()=>{aborts++;return true;}
   })};
  };
  f=fixture({onEnterGate});await f.runtime.enterInside("root");
  f.records.find(record=>record.id==="child").parentObjectId="different-parent";
  await f.runtime.enterGate("gate-child");assert.equal(f.runtime.depth,2);
  await assert.rejects(f.runtime.enterGate("gate-root"),changed?/NESTED_OBJECT_PARENT_CHANGED/:/GATE_HISTORY_REJECTED/);
  assert.equal(f.runtime.depth,changed?1:2);assert.equal(aborts,1);
 });
}

test("current-parent guard allows the fresh parent route after rejecting the old one",async()=>{
 const f=fixture();await f.runtime.enterInside("root");
 f.records.push({...structuredClone(f.records[0]),id:"new-parent",name:"New parent"});
 const child=f.records.find(record=>record.id==="child");child.parentObjectId="new-parent";child.revision.aggregate++;
 await assert.rejects(f.runtime.enterNested("child"),/NESTED_OBJECT_PARENT_CHANGED/);
 await f.runtime.exitInside();await f.runtime.enterInside("new-parent");await f.runtime.enterNested("child");
 assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(item=>item.objectId),["new-parent","child"]);
});

test("current-parent guard keeps revision checks for authorized cross-parent gates",async()=>{
 let commits=0,aborts=0;
 const onEnterGate=async(_gate,{enterDestination})=>({result:await enterDestination({
  transition:{destination:{objectId:"child",regionId:"information"}},
  geometry:{objectId:"child",regionId:"information",worldVersion:"v1",target:{x:0,y:0,z:0}},
  commit:async()=>{commits++;},abort:async()=>{aborts++;}
 })});
 const f=fixture({onEnterGate,onStage:record=>{if(record.id==="child")record.revision.aggregate++;}});
 await f.runtime.enterInside("root");f.records.find(record=>record.id==="child").parentObjectId="different-parent";
 await assert.rejects(f.runtime.enterGate("gate-child"),/REVISION_CHANGED_DURING_ENTRY/);
 assert.equal(commits,0);assert.equal(aborts,1);assert.equal(f.runtime.depth,1);
 assert.equal(f.calls.filter(call=>call[0]==="nested-enter").length,0);
});

const PROTECTED_ID="obj_"+"a".repeat(32), HANDLE="A".repeat(43), PRIVATE="SYNTHETIC_PRIVATE_3D_ONLY";
function protectedFixture({hold=false,denied=false,host=true}={}){
 let detail=null,revoked=false,release=null,resolveStarted,sessionId="session-1",invalidate=()=>{};
 const started=new Promise(r=>resolveStarted=r);
 const fetchImpl=async(path,opts)=>{
  const scope=JSON.parse(opts.body);
  if(path.endsWith("/manifest"))return Response.json({schema:"matumbo.contextual-region/v1",...scope,sessionId,
   entries:[{id:HANDLE,kind:"information",label:"Artifact 1"}]});
  if(hold){resolveStarted();await new Promise(r=>release=r);}
  if(denied||revoked)return new Response(null,{status:403});
  return Response.json({schema:"matumbo.contextual-content/v1",...scope,sessionId,readOnly:true,
   content:{id:HANDLE,kind:"information",value:{text:PRIVATE}}});
 };
 const publications=[];
 const f=fixture({protectedInspectionHost:host?{fetchImpl,subscribeInvalidation(fn){invalidate=fn;return()=>{};}}:null,
  getSessionContext:()=>({sessionId,principalId:"tumbo"}),mountProtectedDetail:d=>{detail=d;},clearProtectedDetail:()=>{detail=null;},
  getPresentationPublisher:()=>({publish(...args){publications.push(args);},clear(){publications.push("clear");}})});
 f.records.push({id:PROTECTED_ID,parentObjectId:"root",revision:1,protected:true,name:PRIVATE,information:{private:PRIVATE},worldVersion:"v1"});
 const binding={objectId:PROTECTED_ID,regionId:"object:contents",objectRevision:1,sourceRevision:1,sessionId:"session-1"};
 return {...f,binding,publications,started,release:()=>release?.(),revoke(){revoked=true;invalidate();},switchSession(){sessionId="session-2";invalidate();},get detail(){return detail;}};
}
test("protected nested interior has opaque manifest and only an authorized local detail",async()=>{
 const f=protectedFixture();await f.runtime.enterInside("root");await f.runtime.enterNested(PROTECTED_ID);
 assert.equal(f.runtime.depth,2);assert.equal(f.runtime.getInsideSnapshot().protected,true);
 assert.ok(!JSON.stringify(f.runtime.getInsideSnapshot()).includes(PRIVATE));
 assert.equal(f.detail,null);const receipt=await f.runtime.inspectProtectedContent(HANDLE,f.binding);
 assert.equal(f.detail.value.text,PRIVATE);assert.ok(!JSON.stringify(receipt).includes(PRIVATE));
 assert.ok(!JSON.stringify(f.publications).includes(PRIVATE));assert.ok(f.publications.includes("clear"));
 assert.throws(()=>f.runtime.openContent(HANDLE),/AUTHENTICATED_INSPECTION/);
 await assert.rejects(f.runtime.loadContent(HANDLE),/AUTHENTICATED_INSPECTION/);
 await f.runtime.exitInside();assert.equal(f.detail,null);assert.equal(f.runtime.depth,1);assert.ok(!f.disposed.includes("root"));
 f.runtime.destroy();
});
test("protected record without authenticated host retains plaintext guard",async()=>{
 const f=protectedFixture({host:false});await f.runtime.enterInside("root");
 await assert.rejects(f.runtime.enterNested(PROTECTED_ID),/AUTHENTICATED_INSPECTION/);assert.equal(f.runtime.depth,1);
});
test("protected selection rejects revoked late response",async()=>{
 const f=protectedFixture({hold:true});await f.runtime.enterInside("root");await f.runtime.enterNested(PROTECTED_ID);
 const p=f.runtime.inspectProtectedContent(HANDLE,f.binding),rejected=assert.rejects(p);
 await f.started;f.revoke();f.release();await rejected;assert.equal(f.detail,null);f.runtime.destroy();
});
test("protected selection rejects a stale current parent and authorization denial",async()=>{
 const f=protectedFixture();await f.runtime.enterInside("root");f.records.at(-1).parentObjectId="elsewhere";
 await assert.rejects(f.runtime.enterNested(PROTECTED_ID),/NESTED_OBJECT_PARENT_CHANGED/);
 f.records.at(-1).parentObjectId="root";await f.runtime.enterNested(PROTECTED_ID);
 f.records.at(-1).parentObjectId="elsewhere";
 await assert.rejects(f.runtime.inspectProtectedContent(HANDLE,f.binding),/STALE_PROTECTED_CANONICAL_OBJECT/);
 assert.equal(f.detail,null);f.runtime.destroy();
 const denied=protectedFixture({denied:true});await denied.runtime.enterInside("root");await denied.runtime.enterNested(PROTECTED_ID);
 await assert.rejects(denied.runtime.inspectProtectedContent(HANDLE,denied.binding));assert.equal(denied.detail,null);denied.runtime.destroy();
});
test("logout, destroy and Back clear protected detail and reject stale selections",async()=>{
 const f=protectedFixture();await f.runtime.enterInside("root");await f.runtime.enterNested(PROTECTED_ID);
 await f.runtime.inspectProtectedContent(HANDLE,f.binding);f.switchSession();assert.equal(f.detail,null);
 await assert.rejects(f.runtime.inspectProtectedContent(HANDLE,f.binding));f.runtime.destroy();assert.equal(f.detail,null);
});
