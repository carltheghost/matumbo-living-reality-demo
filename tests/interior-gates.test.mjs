import assert from "node:assert/strict";
import {test} from "node:test";
import {createInteriorGateRegistry} from "../src/domains/interior-gates.js";

const A="obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",B="obj_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
function fixture({sourceRegion="seal:chamber"}={}){
 const gates=new Map(),relations=new Map([["rel-1",{revision:4,targetObjectId:B,type:"documents",worldVersion:"v1",deleted:false}]]);
 const objects=new Map([
  [A,{objectId:A,worldId:"w",worldVersion:"v1",deleted:false,hasRegion:r=>r==="seal:chamber"}],
  [B,{objectId:B,worldId:"w",worldVersion:"v1",deleted:false,hasRegion:r=>r==="archive:inside"}],
 ]);
 const historyState={sessionId:"s1",worldId:"w",worldVersion:"v1",expiresAt:9999999999999,revoked:false,
  sequence:0,current:{objectId:A,regionId:sourceRegion},stack:[]};
 const repository={
  async get(k){return gates.get(k)??null;},
  async putIfAbsent(k,v){if(gates.has(k))return false;gates.set(k,v);return true;},
  async compareAndSwap(k,expected,v){const old=gates.get(k);if(!old||old.relationshipRevision!==expected)return false;gates.set(k,v);return true;},
  async delete(k,{expectedRevision}={}){const old=gates.get(k);if(!old||old.relationshipRevision!==expectedRevision)return false;gates.delete(k);return true;},
  async list(){return [...gates.values()];}
 };
 const sessionHistory={
  async get(){return historyState;},
  async append(_sessionId,entry){historyState.sequence=entry.sequence;historyState.current=entry.to;historyState.stack=entry.stack;}
 };
 const registry=createInteriorGateRegistry({worldId:"w",worldVersion:"v1",repository,
  resolveObject:async id=>objects.get(id),resolveRelationship:async({relationId})=>relations.get(relationId),
  authorizeDestination:async()=>true,sessionHistory,now:()=>100});
 return {registry,relations,historyState};
}
const gate={gateId:"g1",sourceObjectId:A,sourceRegionId:"seal:chamber",destinationObjectId:B,
 destinationRegionId:"archive:inside",relationId:"rel-1",relationType:"documents",createdBy:"owner"};

test("durable repository and authenticated session history are mandatory",()=>{
 assert.throws(()=>createInteriorGateRegistry({worldId:"w",worldVersion:"v1"}),/required/);
});
test("prepared gate does not advance navigation until camera transaction commits",async()=>{
 const f=fixture();await f.registry.register(gate);
 const prepared=await f.registry.prepareEntry({gateId:"g1",sessionId:"s1",principalId:"viewer"});
 assert.equal(prepared.destination.objectId,B);
 assert.equal(f.historyState.sequence,0);
 const result=await f.registry.commitEntry(prepared);
 assert.equal(result.destination.objectId,B);
 assert.equal(f.historyState.sequence,1);
 assert.equal(f.historyState.current.objectId,B);
});
test("legacy one-call gate entry cannot commit authorization or history",async()=>{
 const f=fixture();await f.registry.register(gate);
 await assert.rejects(f.registry.enter({gateId:"g1",sessionId:"s1",principalId:"viewer"}),/COORDINATED_TRANSITION_REQUIRED/);
 assert.equal(f.historyState.sequence,0);
 assert.equal(f.historyState.current.objectId,A);
});
test("gate commit revalidates relationship after preparation",async()=>{
 const f=fixture();await f.registry.register(gate);
 const prepared=await f.registry.prepareEntry({gateId:"g1",sessionId:"s1",principalId:"viewer"});
 f.relations.set("rel-1",{revision:5,targetObjectId:B,type:"documents",worldVersion:"v1",deleted:false});
 await assert.rejects(f.registry.commitEntry(prepared),/RELATION_STALE/);
 assert.equal(f.historyState.sequence,0);
});
test("gate preparation rejects a session at the wrong source region",async()=>{
 const f=fixture({sourceRegion:"seal:core"});await f.registry.register(gate);
 await assert.rejects(f.registry.prepareEntry({gateId:"g1",sessionId:"s1",principalId:"viewer"}),/SOURCE_CONTEXT_MISMATCH/);
 assert.equal(f.historyState.sequence,0);
});
