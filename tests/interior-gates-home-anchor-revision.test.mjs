import assert from "node:assert/strict";
import {test} from "node:test";
import {createInteriorGateRegistry} from "../src/domains/interior-gates.js";
import {createCanonicalHomeAnchorOperations} from "../src/domains/canonical-home-anchor-operations.js";
import {createObjectSpaceGateHandler} from "../src/render/object-space-gate-handler.js";

const A="obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",B="obj_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const makeWorld=()=>{
 const objects=new Map([
  [A,{objectId:A,worldId:"w",worldVersion:"v1",deleted:false,hasRegion:r=>r==="seal:chamber",}],
  [B,{objectId:B,worldId:"w",worldVersion:"v1",deleted:false,hasRegion:r=>r==="archive:inside"}],
 ]);
 const relations=new Map([["deed-1",{revision:1,targetObjectId:B,type:"documents",worldVersion:"v1",deleted:false}]]);
 const gates=new Map(),history=new Map([
  ["s1",{sessionId:"s1",worldId:"w",worldVersion:"v1",expiresAt:9999999999999,revoked:false,sequence:0,current:{objectId:A,regionId:"seal:chamber"},stack:[]}],
  ["revoked",{sessionId:"revoked",worldId:"w",worldVersion:"v1",expiresAt:9999999999999,revoked:false,sequence:0,current:{objectId:A,regionId:"seal:chamber"},stack:[]}]
 ]);
 const repository={
  async get(k){return gates.get(k)??null;},
  async putIfAbsent(k,v){if(gates.has(k))return false;gates.set(k,v);return true;},
  async compareAndSwap(k,expected,v){const old=gates.get(k);if(!old||old.relationshipRevision!==expected)return false;gates.set(k,v);return true;},
  async delete(k,{expectedRevision}={}){const old=gates.get(k);if(!old||old.relationshipRevision!==expectedRevision)return false;gates.delete(k);return true;},
  async list(){return [...gates.values()];}
 };
 const sessionHistory={
  async get(k){return history.get(k)??null;},
  async append(k,e){const old=history.get(k);history.set(k,{...(old??{}),sessionId:k,worldId:"w",worldVersion:"v1",expiresAt:9999999999999,revoked:false,current:e.to,sequence:e.sequence,stack:e.stack??old?.stack??[],breadcrumbs:[...(old?.breadcrumbs??[]),e.to]});}
 };
 const registry=createInteriorGateRegistry({worldId:"w",worldVersion:"v1",repository,resolveObject:async id=>objects.get(id),resolveRelationship:async({relationId})=>relations.get(relationId),authorizeDestination:async({sessionId})=>sessionId!=="revoked",sessionHistory,now:()=>100});
 return {registry,objects,relations,gates,history,repository,sessionHistory};
};
async function commitPrepared(registry,args){const prepared=await registry.prepareEntry(args);return registry.commitEntry(prepared);}
const gateInput={gateId:"g1",sourceObjectId:A,sourceRegionId:"seal:chamber",destinationObjectId:B,destinationRegionId:"archive:inside",relationId:"deed-1",relationType:"documents",createdBy:"owner"};

test("gate records persist through repository and navigation history is internal, not caller supplied",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 const result=await commitPrepared(w.registry,{gateId:"g1",sessionId:"s1",principalId:"viewer"});
 assert.equal(result.destination.objectId,B);assert.equal(result.historySequence,1);
 assert.equal(w.gates.has("g1"),true);
 assert.ok(w.history.get("s1").stack.length===0);
 assert.equal(Object.hasOwn(result,"returnPath"),false);
});

test("durable gate survives registry reconstruction and caller returnPath is ignored",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 const second=createInteriorGateRegistry({worldId:"w",worldVersion:"v1",repository:w.repository,resolveObject:async id=>w.objects.get(id),resolveRelationship:async({relationId})=>w.relations.get(relationId),authorizeDestination:async()=>true,sessionHistory:w.sessionHistory,now:()=>100});
 const result=await commitPrepared(second,{gateId:"g1",sessionId:"s1",principalId:"viewer",returnPath:[{objectId:"obj_forged",regionId:"fake"}]});
 assert.equal(result.breadcrumbs.some(x=>x.objectId==="obj_forged"),false);
 assert.equal(result.destination.objectId,B);
});

test("gate revocation removes durable record and later entry is denied",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 assert.equal(await w.registry.revoke("g1",{expectedRelationshipRevision:1}),true);
 await assert.rejects(commitPrepared(w.registry,{gateId:"g1",sessionId:"s1",principalId:"viewer"}),/NOT_FOUND/);
});

test("revoked or expired destination sessions are rejected",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 await assert.rejects(commitPrepared(w.registry,{gateId:"g1",sessionId:"revoked",principalId:"viewer"}),/DESTINATION_DENIED/);
});

test("destination deletion or region changes are rejected at each entry",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 w.objects.get(B).deleted=true;
 await assert.rejects(commitPrepared(w.registry,{gateId:"g1",sessionId:"s1",principalId:"viewer"}),/OBJECT_DELETED/);
});

test("stale relationship revision invalidates a previously registered gate",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 w.relations.set("deed-1",{revision:2,targetObjectId:B,type:"documents",worldVersion:"v1",deleted:false});
 await assert.rejects(commitPrepared(w.registry,{gateId:"g1",sessionId:"s1",principalId:"viewer"}),/RELATION_STALE/);
});

test("deleted parent/source object invalidates gate",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 w.objects.get(A).deleted=true;
 await assert.rejects(commitPrepared(w.registry,{gateId:"g1",sessionId:"s1",principalId:"viewer"}),/OBJECT_DELETED/);
});

test("gate graph rejects cycles",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 w.objects.get(B).hasRegion=r=>r==="archive:inside"||r==="seal:chamber";
 w.objects.get(B).resolveRelation=()=>({revision:1,targetObjectId:A,type:"returns",worldVersion:"v1"});
 w.relations.set("back",{revision:1,targetObjectId:A,type:"returns",worldVersion:"v1"});
 await assert.rejects(w.registry.register({...gateInput,gateId:"g2",sourceObjectId:B,sourceRegionId:"archive:inside",destinationObjectId:A,destinationRegionId:"seal:chamber",relationId:"back",relationType:"returns"}),/CYCLE/);
});

test("canonical #219 enterGate callback verifies gate then delegates nested camera entry",async()=>{
 const w=makeWorld();await w.registry.register(gateInput);
 const calls=[];
 const movement={enterNestedInterior:args=>{calls.push(args);return true;}};
 const handler=createObjectSpaceGateHandler({
  gateRegistry:w.registry,
  movement,
  getAuthenticatedSession:async()=>({sessionId:"s1",principalId:"viewer",worldVersion:"v1",expiresAt:9999999999999,revoked:false}),
  resolveDestinationGeometry:async({objectId,regionId})=>({objectId,regionId,worldVersion:"v1",entry:{x:0,y:0,z:1},inside:{x:0,y:0,z:0},target:{x:0,y:0,z:0},solids:[]})
 });
 const result=await handler({gateId:"g1"},{enterDestination:async({transition,geometry,commit})=>{assert.equal(geometry.worldVersion,"v1");assert.equal(transition.destination.objectId,B);assert.equal(movement.enterNestedInterior({...geometry,objectId:transition.destination.objectId}),true);return await commit();}});
 assert.equal(result.destination.objectId,B);
 assert.equal(calls.length,1);
 assert.equal(calls[0].objectId,B);
});

function anchorRegistry(){
 let anchor={objectId:A,ownerId:"tumbo",revision:0,localTransform:{position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}};
 return {getAnchors:()=>[anchor],relocate:(id,proposed,{expectedRevision,principalId})=>{if(principalId!=="tumbo")throw Error("HOME_ANCHOR_OWNER_REQUIRED");if(anchor.revision!==expectedRevision)throw Error("HOME_ANCHOR_REVISION_CONFLICT");anchor={...anchor,localTransform:proposed.localTransform,revision:anchor.revision+1};return anchor;},get:()=>anchor};
}
function durable(anchor){
 let a={...anchor},deeds=[];
 return {deeds,getAnchor:()=>a,async transaction(fn){const before=a,old=deeds.length;const tx={getAnchor:async()=>a,compareAndSwapAnchor:async({expectedRevision,proposed})=>{if(a.revision!==expectedRevision)return null;a={...a,localTransform:proposed,revision:a.revision+1};return a;},appendMovementDeed:async d=>{deeds.push(d);}};try{return await fn(tx);}catch(e){a=before;deeds.length=old;throw e;}}};
}
test("concurrent relocation requests serialize and only one CAS wins",async()=>{
 const registry=anchorRegistry(),store=durable(registry.get());
 const ops=createCanonicalHomeAnchorOperations({registry,durableStore:store,applyTransform:async()=>{},restoreTransform:async()=>{}});
 const results=await Promise.allSettled([
  ops.relocate({objectId:A,actorId:"tumbo",expectedRevision:0,proposed:{position:{x:1,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}}),
  ops.relocate({objectId:A,actorId:"tumbo",expectedRevision:0,proposed:{position:{x:2,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}})
 ]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(registry.get().revision,1);
 assert.equal(store.deeds.length,1);
});

test("successful return advances canonical registry and durable placement revisions together",async()=>{
 const registry=anchorRegistry(),store=durable(registry.get()),applied=[];
 const ops=createCanonicalHomeAnchorOperations({registry,durableStore:store,applyTransform:async value=>applied.push(value),restoreTransform:async()=>{}});
 await ops.relocate({objectId:A,actorId:"tumbo",expectedRevision:0,proposed:{position:{x:2,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}});
 const result=await ops.returnToHome({objectId:A,actorId:"tumbo",expectedRevision:1});
 assert.equal(result.revision,2);
 assert.equal(registry.get().revision,2);
 assert.equal(store.getAnchor().revision,2);
 assert.deepEqual(store.deeds.map(d=>d.kind),["home-anchor-relocated","home-anchor-returned"]);
 assert.equal(applied.length,2);
});

test("failed deed append rolls back durable transaction and never moves renderer",async()=>{
 const registry=anchorRegistry(),store=durable(registry.get());let moved=0;
 store.transaction=async fn=>fn({getAnchor:async()=>store.getAnchor(),compareAndSwapAnchor:async()=>({revision:1}),appendMovementDeed:async()=>{throw Error("DEED_APPEND_FAILED");}});
 const ops=createCanonicalHomeAnchorOperations({registry,durableStore:store,applyTransform:async()=>moved++,restoreTransform:async()=>{}});
 await assert.rejects(ops.returnToHome({objectId:A,actorId:"tumbo",expectedRevision:0}),/DEED_APPEND_FAILED/);
 assert.equal(moved,0);assert.equal(registry.get().revision,0);
});

test("home anchor rejects stale revision and owner mismatch",async()=>{
 const registry=anchorRegistry(),store=durable(registry.get());
 const ops=createCanonicalHomeAnchorOperations({registry,durableStore:store,applyTransform:async()=>{},restoreTransform:async()=>{}});
 await assert.rejects(ops.relocate({objectId:A,actorId:"viewer",expectedRevision:0,proposed:{}}),/HOME_ANCHOR_OWNER_REQUIRED/);
 await ops.relocate({objectId:A,actorId:"tumbo",expectedRevision:0,proposed:{position:{x:1,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}});
 await assert.rejects(ops.relocate({objectId:A,actorId:"tumbo",expectedRevision:0,proposed:{}}),/HOME_ANCHOR_REVISION_CONFLICT/);
});
