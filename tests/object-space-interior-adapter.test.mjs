import test from "node:test";
import assert from "node:assert/strict";
import { createObjectSpaceInteriorAdapter } from "../src/render/object-space-interior-adapter.js";
import { OBJECT_SPACE_SCHEMA,OBJECT_SPACE_CONTENT_SCHEMA } from "../src/domains/object-space.js";

const objectRecord={id:"seal:original"};
const connection={schema:OBJECT_SPACE_SCHEMA,anchorId:"anchor:seal",anchorPosition:{x:0,y:0,z:0},position:{x:0,y:0,z:0},allowedDrift:{x:0,y:0,z:0},movePolicy:{mode:"fixed"},returnDestination:{kind:"world"}};
const content={schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:"seal:original",items:[
 {kind:"evidence",id:"lens:writers",sourceId:"record:writers",label:"Writers"},
 {kind:"object",id:"child:deed",objectRef:"deed:origin",label:"Origin deed"},
]};
function harness({items=content.items,enterResult=true,exitResult=true}={}){
 const calls=[];const movement={
  enterInterior(args){calls.push(["enter",args]);return enterResult;},
  exitInterior(args){calls.push(["exit",args]);return exitResult;},
  getSnapshot(){return {mode:"interior"};},
 };
 const adapter=createObjectSpaceInteriorAdapter({
  movement,resolveObjectRecord:id=>id===objectRecord.id?objectRecord:null,
  resolveConnection:()=>connection,
  resolveContent:()=>({...content,items}),
  resolveInteriorGeometry:()=>({entry:{x:0,y:0,z:2},inside:{x:0,y:0,z:0},solids:[]}),
 });
 return {adapter,calls};
}
test("ObjectSpace adapter delegates camera transition to canonical movement runtime",()=>{
 const {adapter,calls}=harness();
 const result=adapter.enter(objectRecord.id,"lens:writers");
 assert.equal(result.state,"inside");
 assert.equal(result.content.items.length,2);
 assert.equal(calls[0][0],"enter");
 assert.equal(calls[0][1].objectId,objectRecord.id);
 assert.equal(adapter.getSnapshot().inside,true);
 assert.equal(adapter.getSnapshot().regionId,"lens:writers");
});
test("empty interiors fail before calling movement",()=>{
 const {adapter,calls}=harness({items:[]});
 assert.throws(()=>adapter.enter(objectRecord.id),/EMPTY_OBJECT_INTERIOR/);
 assert.equal(calls.length,0);
 assert.equal(adapter.getSnapshot().inside,false);
});
test("missing canonical object and unknown region fail closed",()=>{
 const {adapter,calls}=harness();
 assert.throws(()=>adapter.enter("missing"),/not found/);
 assert.throws(()=>adapter.enter(objectRecord.id,"unknown-region"),/not present/);
 assert.equal(calls.length,0);
});
test("failed movement entry does not create adapter state",()=>{
 const {adapter}=harness({enterResult:false});
 assert.equal(adapter.enter(objectRecord.id),false);
 assert.equal(adapter.getSnapshot().inside,false);
});
test("exit delegates to movement and retains state if movement rejects exit",()=>{
 const {adapter}=harness({exitResult:false});
 adapter.enter(objectRecord.id);
 assert.equal(adapter.exit(),false);
 assert.equal(adapter.getSnapshot().inside,true);
});
test("successful exit returns to outside and clears content context",()=>{
 const {adapter}=harness();
 adapter.enter(objectRecord.id);
 assert.equal(adapter.exit().state,"outside");
 assert.equal(adapter.getSnapshot().inside,false);
});
