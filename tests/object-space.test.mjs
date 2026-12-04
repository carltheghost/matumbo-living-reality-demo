import test from "node:test";
import assert from "node:assert/strict";
import {
  OBJECT_SPACE_SCHEMA,OBJECT_SPACE_CONTENT_SCHEMA,
  validateObjectConnection,isWithinAllowedDrift,canMoveObject,
  validateObjectSpaceContent,buildObjectSpaceRecord,
} from "../src/domains/object-space.js";

const connection={
 schema:OBJECT_SPACE_SCHEMA,anchorId:"anchor-seal-display",
 anchorPosition:[10,2,-4],position:[10.2,2,-4],
 allowedDrift:[.5,.25,.5],movePolicy:{mode:"delegated",mayMove:["owner","placement-agent"]},
 returnDestination:{kind:"anchor",id:"anchor-seal-display"},coordinateFrame:"object-local",
};
const content={schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:"seal-coin",items:[
 {kind:"evidence",id:"mint-proof",sourceId:"source:mint-record",label:"Mint record",summary:"Original mint provenance"},
 {kind:"history",id:"created-event",eventId:"event:created",occurredAt:"2026-12-04T00:00:00Z",label:"Creation history"},
 {kind:"object",id:"seal-inscription",objectRef:"seal-inscription-01",label:"Inscription"},
]};
test("connection contract validates anchor, position, drift, movement authority and return destination",()=>{
 const result=validateObjectConnection(connection);
 assert.equal(result.anchorId,"anchor-seal-display");
 assert.deepEqual(result.position,[10.2,2,-4]);
 assert.deepEqual(result.allowedDrift,[.5,.25,.5]);
 assert.deepEqual(result.returnDestination,{kind:"anchor",id:"anchor-seal-display"});
});
test("drift enforcement is axis-bounded and rejects non-finite proposed coordinates",()=>{
 assert.equal(isWithinAllowedDrift(connection,[10.5,2.2,-4.5]),true);
 assert.equal(isWithinAllowedDrift(connection,[10.51,2,-4]),false);
 assert.throws(()=>isWithinAllowedDrift(connection,[NaN,0,0]),/finite/);
});
test("movement authority is explicit and never inferred",()=>{
 assert.equal(canMoveObject({...connection,movePolicy:{mode:"fixed"}},"owner"),false);
 assert.equal(canMoveObject({...connection,movePolicy:{mode:"owner"}},"owner"),true);
 assert.equal(canMoveObject({...connection,movePolicy:{mode:"owner"}},"visitor"),false);
 assert.equal(canMoveObject(connection,"placement-agent"),true);
 assert.equal(canMoveObject(connection,"stranger"),false);
});
test("invalid anchor, negative drift, ambiguous authority and return target fail closed",()=>{
 assert.throws(()=>validateObjectConnection({...connection,anchorId:""}),/anchorId/);
 assert.throws(()=>validateObjectConnection({...connection,allowedDrift:[-1,0,0]}),/negative/);
 assert.throws(()=>validateObjectConnection({...connection,movePolicy:{mode:"delegated",mayMove:[]}}),/explicit/);
 assert.throws(()=>validateObjectConnection({...connection,returnDestination:{kind:"object"}}),/returnDestination.id/);
});
test("empty or duplicate interior content is a defect, not a valid room",()=>{
 assert.throws(()=>validateObjectSpaceContent({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:"seal-coin",items:[]}),/EMPTY_OBJECT_INTERIOR/);
 assert.throws(()=>validateObjectSpaceContent({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:"seal-coin",items:[{kind:"object",id:"x",objectRef:"child",label:"Child"},{kind:"object",id:"x",objectRef:"child2",label:"Child 2"}]}),/Duplicate/);
});
test("interior content requires real evidence, history or nested-object references",()=>{
 assert.throws(()=>validateObjectSpaceContent({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:"seal",items:[{kind:"text",id:"freeform",label:"Nothing"}]}),/unsupported kind/);
 assert.throws(()=>validateObjectSpaceContent({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:"seal",items:[{kind:"evidence",id:"e",label:"Proof"}]}),/sourceId/);
});
test("canonical ObjectSpace record binds connection and content to same object",()=>{
 const result=buildObjectSpaceRecord({objectId:"seal-coin",connection,content});
 assert.equal(result.objectId,"seal-coin");
 assert.equal(result.content.items.length,3);
 assert.throws(()=>buildObjectSpaceRecord({objectId:"other-object",connection,content}),/same canonical object ID/);
});
