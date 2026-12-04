import assert from "node:assert/strict";
import {test} from "node:test";
import {createObjectSpaceRuntime,scaleAwareDiveDuration} from "../src/render/object-space-runtime.js";

function makeFixture(){
 const calls=[],listeners=new Map();
 const emit=type=>(listeners.get(type)??[]).forEach(fn=>fn({type}));
 const movement={
  enterInterior:o=>(calls.push(["enter",o]),true),
  enterNestedInterior:o=>(calls.push(["nested-enter",o]),true),
  moveInside:d=>(calls.push(["move",d]),true),
  exitInterior:o=>(calls.push(["exit",o]),true),
  exitNestedInterior:o=>(calls.push(["nested-exit",o]),true),
  subscribe(type,fn){const list=listeners.get(type)??[];list.push(fn);listeners.set(type,list);return()=>listeners.set(type,list.filter(x=>x!==fn));},
  getSnapshot:()=>({viewRevision:1,mode:"interior"}),
  emit,
 };
 const records=[
  {id:"root",name:"Root object",ownerId:"tumbo",relationships:[{id:"gate:child",targetObjectId:"child",relation:"deed"}]},
  {id:"child",name:"Nested object",parentObjectId:"root",ownerId:"tumbo"},
 ];
 const disposed=[];
 const runtime=createObjectSpaceRuntime({
  movement,resolveRecord:id=>records.find(r=>r.id===id),resolveChildren:id=>records.filter(r=>r.parentObjectId===id),
  mountInterior:record=>({entry:{x:1,y:0,z:0},inside:{x:0,y:0,z:0},target:{x:0,y:0,z:0},solids:[],scale:record.id==="root"?2:1,dispose:()=>disposed.push(record.id)}),
  worldId:"w",worldVersion:"v",
 });
 return {runtime,movement,calls,disposed};
}
test("scale-aware dive duration stays bounded and respects reduced motion",()=>{
 assert.equal(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:1}),800);
 assert.ok(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:64})>800);
 assert.ok(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:64})<=1800);
 assert.equal(scaleAwareDiveDuration({baseMs:800,fromScale:1,toScale:64,reducedMotion:true}),160);
});
test("ObjectSpace delegates root entry and movement to the one runtime",()=>{
 const f=makeFixture();f.runtime.enterInside("root");
 assert.equal(f.calls[0][0],"enter");
 assert.equal(f.runtime.depth,1);
 f.runtime.moveInside({x:.1,y:0,z:0});
 assert.equal(f.calls[1][0],"move");
 assert.equal(f.runtime.getInsideSnapshot().movementOwner,"world-movement");
});
test("recursive nested entry uses continuous nested movement and persistent breadcrumbs",()=>{
 const f=makeFixture();f.runtime.enterInside("root");f.runtime.enterNested("child");
 assert.equal(f.calls[1][0],"nested-enter");
 assert.equal(f.runtime.depth,2);
 assert.deepEqual(f.runtime.getInsideSnapshot().objectPath.map(x=>x.objectId),["root","child"]);
 assert.equal(f.runtime.exitInside(),true);
 f.movement.emit("nested-interior-exited");
 assert.equal(f.runtime.depth,1);
 assert.deepEqual(f.disposed,["child"]);
});
test("semantic interior gates enter only referenced canonical objects",()=>{
 const f=makeFixture();f.runtime.enterInside("root");
 f.runtime.enterGate("gate:child");
 assert.equal(f.runtime.depth,2);
 assert.equal(f.calls[1][0],"nested-enter");
});
test("unknown object references fail closed",()=>{
 const f=makeFixture();f.runtime.enterInside("root");
 assert.throws(()=>f.runtime.enterNested("forged"),/NOT_IN_CANONICAL_INTERIOR/);
});

test("ObjectSpace exposes actual region entries without inventing missing content",()=>{
 const f=makeFixture();f.runtime.enterInside("root");
 const region=f.runtime.selectRegion("information");
 assert.equal(region.objectId,"root");
 assert.ok(region.count>=1);
 assert.equal(region.readOnly,true);
});

test("enterInside can begin at a named canonical information region",()=>{
 const f=makeFixture();f.runtime.enterInside("root","evidence");
 assert.equal(f.runtime.getInsideSnapshot().current.navigation.currentNodeId,"evidence");
});
