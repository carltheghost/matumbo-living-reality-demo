import assert from "node:assert/strict";
import {test} from "node:test";
import {createObjectInteriorHierarchy} from "../src/render/object-interior-hierarchy.js";

function fixture(){
 const calls=[];
 const movement={
  moveInside:d=>(calls.push(["move",d]),true),
  enterInterior:o=>(calls.push(["enter",o]),true),
  exitInterior:o=>(calls.push(["exit",o]),true),
 };
 const manifest={schema:"matumbo.object-interior/v1",objectId:"coin",worldId:"w",worldVersion:"v",nodes:[
  {id:"root",parentId:null,label:"Coin",content:[{id:"overview",value:"coin overview"}]},
  {id:"evidence",parentId:"root",label:"Evidence",content:[{id:"evidence:item",value:"source-backed",sourcePath:"record.evidence",sourceRevision:3}]},
  {id:"nested",parentId:"root",label:"Nested object",objectRef:"child",content:{childObjectId:"child"}},
 ]};
 return {calls,movement,manifest};
}

test("hierarchy remains a pure content adapter and delegates movement to #205",()=>{
 const f=fixture();let entered=null;
 const h=createObjectInteriorHierarchy({movement:f.movement,objectId:"coin",worldId:"w",worldVersion:"v",
  objectRevision:7,sourceRevision:3,sessionId:"session-1",manifest:f.manifest,
  onEnterNested:args=>(entered=args)});
 h.selectRegion("evidence");
 const opened=h.openContent("evidence:item");
 assert.equal(opened.content.value,"source-backed");
 assert.equal(opened.sourceRevision,3);
 assert.throws(()=>h.openContent("evidence:item",{expectedSourceRevision:2}),/STALE_INTERIOR_CONTENT_CONTEXT/);
 assert.equal(h.moveInside({x:0.1,y:0,z:0}),true);
 h.enterNested("child");
 assert.equal(entered.targetObjectId,"child");
 assert.equal(entered.sourceRegionId,"evidence");
 assert.equal(entered.breadcrumbs.length,2);
 assert.equal(h.getBreadcrumbs().length,1,"the pure hierarchy does not mutate the runtime navigation stack");
 assert.equal(h.getSnapshot().movementOwner,"world-movement");
 assert.deepEqual(f.calls,[["move",{x:0.1,y:0,z:0}]]);
});

test("gate entry delegates canonical source context to the authenticated handler",async()=>{
 const f=fixture();let gate=null;
 const registered=[{gateId:"gate:other",sourceObjectId:"coin",sourceRegionId:"evidence"}];
 const h=createObjectInteriorHierarchy({movement:f.movement,objectId:"coin",worldId:"w",worldVersion:"v",
  sessionId:"session-1",manifest:f.manifest,gateRegistry:{listFor:id=>id==="coin"?registered:[]},
  onEnterGate:async args=>(gate=args,{accepted:true})});
 h.selectRegion("evidence");
 assert.deepEqual(h.getGates(),registered);
 const result=await h.enterGate("gate:other",{principalId:"viewer",sessionId:"session-1"});
 assert.deepEqual(result,{accepted:true});
 assert.equal(gate.gateId,"gate:other");
 assert.equal(gate.sourceObjectId,"coin");
 assert.equal(gate.sourceRegionId,"evidence");
 assert.equal(gate.principalId,"viewer");
 assert.equal(gate.sessionId,"session-1");
 assert.equal(gate.worldId,"w");
 assert.equal(gate.worldVersion,"v");
});

test("hierarchy rejects references absent from canonical interior",()=>{
 const f=fixture();
 const h=createObjectInteriorHierarchy({movement:f.movement,objectId:"coin",worldId:"w",worldVersion:"v",manifest:f.manifest});
 assert.throws(()=>h.enterNested("forged"),/NESTED_OBJECT_NOT_IN_CANONICAL_INTERIOR/);
 assert.throws(()=>h.openContent("missing"),/OBJECT_INTERIOR_CONTENT_NOT_FOUND/);
 assert.throws(()=>h.selectRegion("missing"),/OBJECT_INTERIOR_REGION_NOT_FOUND/);
});
