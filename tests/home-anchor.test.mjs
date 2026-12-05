import assert from "node:assert/strict";
import {test} from "node:test";
import {
  createHomeAnchor,createHomeAnchorRegistry,reconcileHomeAnchors,restoreHomeAnchors,compareAndSwapHomeAnchor,
  ANCHOR_PROVENANCE,HOME_ANCHOR_SCHEMA,
} from "../src/domains/home-anchor.js";

const record=(id="coin",revision=0)=>({id,worldId:"world:test",worldVersion:"v1",ownerId:"tumbo",parentObjectId:"gallery",
 homeAnchor:{provenance:ANCHOR_PROVENANCE.AUTHORED,localTransform:{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0},scale:{x:2,y:1,z:1}},
 toleranceFraction:.05,ownerId:"tumbo",recoveryPolicy:"system-recovery",revision}});
const pose=(id,position={x:1,y:2,z:3})=>({id,parentObjectId:"gallery",localTransform:{position,rotation:{x:0,y:0,z:0},scale:{x:2,y:1,z:1}}});

test("creates only authored or owner-approved parent-relative canonical anchors",()=>{
 const anchor=createHomeAnchor(record());
 assert.equal(anchor.schema,HOME_ANCHOR_SCHEMA);assert.equal(anchor.coordinateFrame,"parent-local");
 assert.equal(anchor.parentObjectId,"gallery");assert.equal(anchor.dmax,.1);assert.equal(anchor.provenance,ANCHOR_PROVENANCE.AUTHORED);
 const approved=record();approved.homeAnchor.provenance=ANCHOR_PROVENANCE.OWNER_APPROVED;
 assert.equal(createHomeAnchor(approved).provenance,ANCHOR_PROVENANCE.OWNER_APPROVED);
});
test("observed renderer pose never becomes a home anchor",()=>{
 const report=reconcileHomeAnchors([{id:"unanchored",worldId:"world:test",worldVersion:"v1",ownerId:"tumbo"}],[pose("unanchored")]);
 assert.equal(report.anchors.length,0);assert.equal(report.unanchored[0].objectId,"unanchored");
 assert.equal(report.temporaryObservedFallback[0].authoritative,false);
 assert.equal(report.temporaryObservedFallback[0].provenance,ANCHOR_PROVENANCE.OBSERVED);
});
test("reconciliation uses canonical anchor revision and scale-aware radial Dmax",()=>{
 const report=reconcileHomeAnchors([record()],[pose("coin",{x:1.09,y:2,z:3})]);
 assert.equal(report.drifted.length,0);
 const outside=reconcileHomeAnchors([record()],[pose("coin",{x:1.101,y:2,z:3})]);
 assert.equal(outside.drifted.length,1);assert.equal(outside.drifted[0].expectedRevision,0);
 assert.equal(outside.drifted[0].worldVersion,"v1");
});
test("owner relocation is CAS guarded and produces a new immutable anchor revision",()=>{
 const a=createHomeAnchor(record());
 assert.throws(()=>compareAndSwapHomeAnchor(a,{position:{x:2,y:2,z:3}},{expectedRevision:0,principalId:"viewer"}),/OWNER_REQUIRED/);
 const b=compareAndSwapHomeAnchor(a,{position:{x:2,y:2,z:3}},{expectedRevision:0,principalId:"tumbo"});
 assert.equal(b.revision,1);assert.equal(b.provenance,ANCHOR_PROVENANCE.OWNER_APPROVED);
 assert.throws(()=>compareAndSwapHomeAnchor(b,{position:{x:3,y:2,z:3}},{expectedRevision:0,principalId:"tumbo"}),/REVISION_CONFLICT/);
});
test("restore requires explicit system-recovery and rejects stale report revisions",async()=>{
 const a=createHomeAnchor(record());
 const report=reconcileHomeAnchors([record()],[pose("coin",{x:5,y:2,z:3})]);
 let applied=0;
 const persistence={
  readAnchor:async()=>({...a,revision:1,placementRevision:1}),
  authorizeSystemRecovery:async()=>({authorized:true,expectedRevision:0,leaseId:"lease-1",expiresAt:Date.now()/1000+10}),
  completeSystemRecovery:async()=>({completed:true}),
 };
 const result=await restoreHomeAnchors(report,{persistence,applyTransform:async()=>{applied++;},recoveryPolicy:"system-recovery",principalId:"system:recovery"});
 assert.deepEqual(result.stale,["coin"]);assert.equal(applied,0);assert.equal(result.canonicalAnchorChanged,false);
 await assert.rejects(restoreHomeAnchors(report,{persistence,applyTransform:async()=>{},principalId:"system"}),/POLICY_REQUIRED/);
});
test("system recovery requires explicit policy and a server-issued revision permit",async()=>{
 const a=createHomeAnchor(record());
 const report=reconcileHomeAnchors([record()],[pose("coin",{x:5,y:2,z:3})]);
 let applied=null;
 const persistence={readAnchor:async()=>a,authorizeSystemRecovery:async(c,{policy})=>({authorized:policy==="system-recovery",expectedRevision:c.expectedRevision,leaseId:"lease-2",expiresAt:Date.now()/1000+10}),
  completeSystemRecovery:async()=>({completed:true})};
 const result=await restoreHomeAnchors(report,{persistence,applyTransform:async(id,anchor)=>{applied={id,anchor};},recoveryPolicy:"system-recovery",principalId:"system:recovery"});
 assert.equal(result.restored,1);assert.equal(applied.id,"coin");assert.equal(result.canonicalAnchorChanged,false);
});

test("seed never promotes an observed renderer pose into a permanent home anchor",()=>{
 const registry=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"tumbo",storage:null});
 const record={id:"unanchored",ownerId:"tumbo"};
 registry.seed([record],()=>({position:{x:4,y:5,z:6},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}));
 assert.equal(registry.size,0);
 assert.deepEqual(registry.unanchored,["unanchored"]);
 const report=registry.reconcile([record],()=>({position:{x:4,y:5,z:6},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}));
 assert.equal(report.unanchored[0].objectId,"unanchored");
 assert.equal(report.temporaryObservedFallback[0].authoritative,false);
});
test("localStorage cache is never loaded as an authoritative home anchor",()=>{
 const stored=JSON.stringify([{schema:"matumbo.home-anchor/v1",objectId:"cached",worldId:"w",worldVersion:"v",
  ownerId:"tumbo",coordinateFrame:"parent-local",localTransform:{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}},
  toleranceFraction:.05,dmax:.05,revision:0,placementRevision:0,provenance:"owner-approved",movePolicy:"owner"}]);
 const storage={getItem:()=>stored,setItem:()=>{}};
 const registry=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"tumbo",storage});
 assert.equal(registry.size,0);
 assert.equal(registry.getCachedAnchors().length,0,"local cache is never loaded as authority");
 assert.deepEqual(registry.unanchored,[]);
});

test("manual anchor policy never requests an automatic recovery lease",async()=>{
 const manual=record();manual.homeAnchor.recoveryPolicy="manual";
 const anchor=createHomeAnchor(manual);
 const report=reconcileHomeAnchors([manual],[pose("coin",{x:5,y:2,z:3})]);
 let leaseRequests=0;
 const persistence={readAnchor:async()=>anchor,authorizeSystemRecovery:async()=>{leaseRequests++;return {authorized:true};},
  completeSystemRecovery:async()=>({completed:true})};
 const result=await restoreHomeAnchors(report,{persistence,applyTransform:async()=>{},recoveryPolicy:"system-recovery",principalId:"system:recovery"});
 assert.equal(leaseRequests,0);
 assert.deepEqual(result.failed,[{objectId:"coin",reason:"SYSTEM_RECOVERY_NOT_AUTHORIZED_BY_ANCHOR"}]);
});

test("home anchors have stable IDs and explicit manual/system recovery policy",()=>{
 const authored=createHomeAnchor({id:"coin",worldId:"world-1",worldVersion:"v1",ownerId:"tumbo",
  homeAnchor:{localTransform:{position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}}});
 assert.equal(authored.anchorId,"home:world-1:coin");
 assert.equal(authored.recoveryPolicy,"manual");
 const optedIn=createHomeAnchor({id:"coin",worldId:"world-1",worldVersion:"v1",ownerId:"tumbo",
  homeAnchor:{localTransform:{position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}},recoveryPolicy:"system-recovery"}});
 assert.equal(optedIn.recoveryPolicy,"system-recovery");
 assert.throws(()=>createHomeAnchor({...record(),homeAnchor:{...record().homeAnchor,recoveryPolicy:"silent-auto"}}),/recovery policy/);
});
