import test from "node:test";
import assert from "node:assert/strict";
import {buildObjectInteriorContents,verifyObjectHomeAnchor} from "../src/render/object-interior-content.js";

function object(overrides={}) {
 const id="obj_"+"a".repeat(32);
 return {
  identity:{objectId:id,lineageId:"lin_"+"b".repeat(32),kind:"token",lineageRole:"root",parentObjectId:null},
  revision:{aggregate:3,information:2,surface:1,live:0,settlement:0},
  transform:{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0,w:1},scale:{x:1,y:1,z:1},revision:3},
  semanticSurface:{layout:{status:"resolved"},regions:[
   ["lens:writers","writers"],["lens:h2h","h2h"],["lens:form","form"],
   ["lens:transitive","transitive"],["lens:own-read","ownRead"],["lens:possession","possession"]
  ].map(([regionId,key])=>({regionId,sectionId:regionId,ownerObjectId:id,label:key,contentKey:"information.evidence.sixLenses."+key,value:null,kind:"evidence"}))},
  information:{
   evidence:{sixLenses:{writers:{status:"available",value:["source A"]},h2h:{status:"available",value:{count:4}},form:{status:"partial",value:"form data"},transitive:{status:"available",value:"chain"},ownRead:{status:"available",value:"owner note"},possession:{status:"available",value:"holder"}}},
   content:[{id:"description",key:"description",value:"A sealed original"}],
   provenance:[{source:"mint-record",id:"mint-1"}],
   transformations:[{revision:2,operation:"shape-change"}],
   forecastHistory:{headReceiptId:"receipt-2",receipts:[{id:"receipt-1"},{id:"receipt-2"}]}
  },
  ...overrides
 };
}

test("entering an object interior reveals all six evidence regions and attached information",()=>{
 const parent=object();
 const child=object({identity:{objectId:"obj_"+"c".repeat(32),lineageId:"lin_"+"d".repeat(32),kind:"proof",lineageRole:"child",parentObjectId:parent.identity.objectId}});
 const interior=buildObjectInteriorContents(parent,[child]);
 assert.equal(interior.hasInformation,true);
 assert.equal(interior.completeness,"six-regions-present");
 assert.equal(interior.counts.evidencePresent,6);
 assert.equal(interior.counts.contentItems,1);
 assert.equal(interior.counts.transformations,1);
 assert.equal(interior.counts.receipts,2);
 assert.equal(interior.counts.provenance,1);
 assert.equal(interior.counts.nestedObjects,1);
 assert.deepEqual(interior.sections.find(x=>x.id==="nested-objects").value[0].objectId,child.identity.objectId);
 assert.deepEqual(interior.sections.find(x=>x.id==="evidence").value[0].value, parent.information.evidence.sixLenses.writers);
});

test("empty object information is reported as empty, never replaced with invented room content",()=>{
 const parent=object({information:{evidence:{sixLenses:{}},content:[],provenance:[],transformations:[],forecastHistory:{receipts:[],headReceiptId:null}}});
 const interior=buildObjectInteriorContents(parent,[]);
 assert.equal(interior.hasInformation,false);
 assert.equal(interior.completeness,"incomplete-evidence");
 assert.equal(interior.counts.evidencePresent,0);
 assert.equal(interior.counts.nestedObjects,0);
});

test("evidence regions owned by another object are not disclosed as this object's evidence",()=>{
 const parent=object();
 parent.semanticSurface.regions[0].ownerObjectId="obj_"+"e".repeat(32);
 const interior=buildObjectInteriorContents(parent);
 assert.equal(interior.sections.find(x=>x.id==="evidence").value[0].status,"missing-binding");
 assert.equal(interior.counts.evidencePresent,5);
});

test("home anchor verifier detects misplaced object and provides revision-bound correction",()=>{
 const record=object();
 const result=verifyObjectHomeAnchor(record,[{objectId:record.identity.objectId,anchorId:"seal-home",position:{x:0,y:0,z:0}}],.01);
 assert.equal(result.status,"misplaced");
 assert.ok(result.distance>3);
 assert.deepEqual(result.correction.position,{x:0,y:0,z:0});
 assert.equal(result.correction.expectedRevision,3);
 assert.equal(result.correction.policy,"owner-authorized-cas-required");
});

test("object already at home is not moved and missing home anchor is explicit",()=>{
 const record=object();
 const anchors=[{objectId:record.identity.objectId,position:{x:1.0001,y:2,z:3}}];
 assert.equal(verifyObjectHomeAnchor(record,anchors,.001).status,"at-home");
 assert.equal(verifyObjectHomeAnchor(record,[]).status,"missing-anchor");
});

test("invalid positions and invalid anchor tolerances fail closed",()=>{
 const record=object();
 assert.throws(()=>verifyObjectHomeAnchor({...record,transform:{...record.transform,position:{x:NaN,y:0,z:0}}},[]),/finite/);
 assert.throws(()=>verifyObjectHomeAnchor(record,[],-1),/non-negative/);
});
