import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createHomeAnchor,
  createHomeAnchorRegistry,
  reconcileHomeAnchors,
  restoreHomeAnchors,
} from "../src/domains/home-anchor.js";

test("creates a stable canonical home anchor with identity and transform",()=>{
  const anchor=createHomeAnchor({id:"object:seal",worldId:"world:one",worldVersion:"v7",position:{x:1,y:2,z:3}});
  assert.equal(anchor.objectId,"object:seal");
  assert.equal(anchor.worldId,"world:one");
  assert.equal(anchor.worldVersion,"v7");
  assert.deepEqual(anchor.position,{x:1,y:2,z:3});
  assert.deepEqual(anchor.scale,{x:1,y:1,z:1});
});

test("rejects malformed anchor identity, position and transform",()=>{
  assert.throws(()=>createHomeAnchor({position:{x:0,y:0,z:0}}),/stable id/);
  assert.throws(()=>createHomeAnchor({id:"x",position:{x:0,y:NaN,z:0}}),/finite/);
  assert.throws(()=>createHomeAnchor({id:"x",position:{x:0,y:0,z:0},homeAnchor:{scale:{x:0,y:1,z:1}}}),/scale positive/);
});

test("reconciliation detects drift, missing, unanchored and unknown objects",()=>{
  const records=[
    {id:"a",position:{x:0,y:0,z:0}},
    {id:"b",position:{x:5,y:0,z:0}},
    {id:"c"},
  ];
  const report=reconcileHomeAnchors(records,[
    {id:"a",position:{x:2,y:0,z:0}},
    {id:"extra",position:{x:0,y:0,z:0}},
  ]);
  assert.deepEqual(report.drifted.map((item)=>item.objectId),["a"]);
  assert.deepEqual(report.missing.map((item)=>item.objectId),["b"]);
  assert.deepEqual(report.unanchored,["c"]);
  assert.deepEqual(report.unknown,["extra"]);
  assert.equal(report.clean,false);
  assert.equal(report.canonicalRecordsMutated,false);
});

test("registry seeds once and automatically reports observed drift",()=>{
  const registry=createHomeAnchorRegistry({worldId:"world:test",worldVersion:"v1",tolerance:0.1});
  const records=[{id:"seal",position:{x:1,y:0,z:0}}];
  registry.seed(records,(record)=>record.position);
  registry.seed([{id:"seal",position:{x:99,y:0,z:0}}],(record)=>record.position);
  assert.equal(registry.size,1);
  const report=registry.reconcile(records,()=>({x:4,y:0,z:0}));
  assert.equal(report.drifted.length,1);
  assert.equal(report.drifted[0].objectId,"seal");
});

test("restore applies only missing or drifted anchors through host callback",()=>{
  const report=reconcileHomeAnchors([
    {id:"drift",position:{x:0,y:0,z:0}},
    {id:"missing",position:{x:2,y:0,z:0}},
  ],[{id:"drift",position:{x:4,y:0,z:0}}]);
  const applied=[];
  const result=restoreHomeAnchors(report,(id,anchor)=>applied.push([id,anchor.position]));
  assert.equal(result.restored,2);
  assert.deepEqual(applied,[["missing",{x:2,y:0,z:0}],["drift",{x:0,y:0,z:0}]]);
});

test("restore rejects invalid reports and callbacks",()=>{
  assert.throws(()=>restoreHomeAnchors({},()=>{}),/valid placement report/);
  assert.throws(()=>restoreHomeAnchors({schema:"matumbo.placement-report/v1"},null),/valid placement report/);
});
