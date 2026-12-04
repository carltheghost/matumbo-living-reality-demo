import assert from "node:assert/strict";
import {test} from "node:test";
import {createObjectInteriorHierarchy} from "../src/render/object-interior-hierarchy.js";

function fixture(){
 const calls=[];
 const movement={
  moveInside:d=>(calls.push(["move",d]),true),
  enterInterior:o=>(calls.push(["enter",o]),true),
  exitInterior:o=>(calls.push(["exit",o]),true),
  exitNestedInterior:o=>(calls.push(["exitNested",o]),true),
  getSnapshot:()=>({schema:"matumbo.movement-context/v1",viewRevision:1}),
 };
 const manifest={schema:"matumbo.object-interior/v1",objectId:"coin",nodes:[
  {id:"root",parentId:null,label:"Coin",content:{gates:[{id:"gate:other",targetObjectId:"other",relation:"deed"}]}},
  {id:"evidence",parentId:"root",label:"Evidence",content:{id:"evidence",value:"source-backed"}},
  {id:"nested",parentId:"root",label:"Nested object",objectRef:"child",content:{childObjectId:"child"}},
 ]};
 return {calls,movement,manifest};
}
test("hierarchy delegates camera movement to #205 runtime and exposes canonical content",()=>{
 const f=fixture();let entered=null;
 const h=createObjectInteriorHierarchy({movement:f.movement,objectId:"coin",worldId:"w",worldVersion:"v",manifest:f.manifest,
  enterRoot:()=>f.movement.enterInterior({objectId:"coin"}),exitRoot:()=>f.movement.exitInterior(),
  onEnterNested:args=>(entered=args)});
 h.enter();assert.equal(f.calls[0][0],"enter");
 assert.equal(h.openContent("evidence").content.value,"source-backed");
 assert.equal(h.moveInside({x:0.1,y:0,z:0}),true);
 h.enterNested("child");assert.equal(entered.targetObjectId,"child");
 assert.equal(h.getBreadcrumbs().length,2);
});
test("semantic gates require a canonical target and preserve return breadcrumbs",()=>{
 const f=fixture();let gate=null;
 const h=createObjectInteriorHierarchy({movement:f.movement,objectId:"coin",worldId:"w",worldVersion:"v",manifest:f.manifest,
  onEnterGate:args=>(gate=args)});
 h.enter();h.enterGate("gate:other");assert.equal(gate.targetObjectId,"other");
 assert.equal(h.getBreadcrumbs().length,2);
 h.exit();assert.equal(h.getBreadcrumbs().length,1);
});
test("hierarchy rejects references absent from canonical interior",()=>{
 const f=fixture();const h=createObjectInteriorHierarchy({movement:f.movement,objectId:"coin",worldId:"w",worldVersion:"v",manifest:f.manifest});
 assert.throws(()=>h.enterNested("forged"),/NOT_IN_CANONICAL_INTERIOR/);
 assert.throws(()=>h.openContent("missing"),/CONTENT_NOT_FOUND/);
});
