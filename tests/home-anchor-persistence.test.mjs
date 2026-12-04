import assert from "node:assert/strict";
import {test} from "node:test";
import {createHomeAnchor,createHomeAnchorRegistry,compareAndSwapHomeAnchor,reconcileHomeAnchors} from "../src/domains/home-anchor.js";

test("creates parent-relative anchors with scale-aware Dmax = 0.05 x S",()=>{
 const a=createHomeAnchor({id:"coin",ownerId:"tumbo",parentObjectId:"room",homeAnchor:{localTransform:{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0},scale:{x:2,y:1,z:1}}}});
 assert.equal(a.coordinateFrame,"parent-local");assert.equal(a.parentObjectId,"room");assert.equal(a.dmax,0.1);
});
test("rejects invalid identity, transforms, scale and tolerance",()=>{
 assert.throws(()=>createHomeAnchor({}),/stable id/);
 assert.throws(()=>createHomeAnchor({id:"x",position:{x:0,y:0,z:0},scale:{x:0,y:1,z:1}}),/positive/);
 assert.throws(()=>createHomeAnchor({id:"x",position:{x:0,y:0,z:0},homeAnchor:{toleranceFraction:-1}}),/tolerance/);
});
test("drift is measured in parent-local coordinates and bounded by scale-aware Dmax",()=>{
 const a=createHomeAnchor({id:"x",ownerId:"o",position:{x:0,y:0,z:0},scale:{x:2,y:2,z:2}});
 const report=reconcileHomeAnchors([{id:"x",homeAnchor:{localTransform:a.localTransform,toleranceFraction:.05,ownerId:"o"}}],[{id:"x",localTransform:{position:{x:.11,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:2,y:2,z:2}}}]);
 assert.equal(report.drifted.length,1);
});
test("only owner can permanently relocate and CAS rejects stale revisions",()=>{
 const a=createHomeAnchor({id:"x",ownerId:"tumbo",position:{x:0,y:0,z:0}});
 assert.throws(()=>compareAndSwapHomeAnchor(a,{position:{x:1,y:0,z:0}},{expectedRevision:0,principalId:"viewer"}),/OWNER_REQUIRED/);
 const b=compareAndSwapHomeAnchor(a,{position:{x:1,y:0,z:0}},{expectedRevision:0,principalId:"tumbo"});
 assert.equal(b.revision,1);assert.throws(()=>compareAndSwapHomeAnchor(b,{position:{x:2,y:0,z:0}},{expectedRevision:0,principalId:"tumbo"}),/REVISION_CONFLICT/);
});
test("anchor records persist across registry reconstruction",()=>{
 const data=new Map();const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
 const first=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"o",storage});
 first.seed([{id:"x",ownerId:"o",position:{x:1,y:2,z:3}}],r=>({position:r.position,rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}));
 const second=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"o",storage});
 assert.equal(second.size,1);assert.deepEqual(second.getAnchors()[0].position,{x:1,y:2,z:3});
});
test("drift report restores through adapter without changing canonical records",()=>{
 const records=[{id:"x",position:{x:0,y:0,z:0}}];
 const report=reconcileHomeAnchors(records,[{id:"x",position:{x:1,y:0,z:0}}]);
 assert.equal(report.drifted.length,1);assert.equal(report.canonicalRecordsMutated,false);
});
