import assert from "node:assert/strict";
import {test} from "node:test";
import {createInteriorGateRegistry} from "../src/domains/interior-gates.js";
const A="obj_11111111111111111111111111111111",B="obj_22222222222222222222222222222222";
function fixture({allow=true}={}) {
 const authorized=[];
 const objects=new Map([
  [A,{hasRegion:id=>id==="seal:chamber",resolveRelation:id=>id==="deed:1"?{targetObjectId:B,type:"documents"}:null}],
  [B,{hasRegion:id=>id==="archive:inside",resolveRelation:()=>null}],
 ]);
 const registry=createInteriorGateRegistry({resolveObject:id=>objects.get(id),authorizeDestination:async args=>{authorized.push(args);return allow;}});
 return {registry,authorized};
}
test("gate registration requires an existing canonical relation and both real regions",async()=>{
 const f=fixture();
 assert.throws(()=>f.registry.register({gateId:"bad",sourceObjectId:A,sourceRegionId:"seal:chamber",destinationObjectId:B,destinationRegionId:"archive:inside",relationId:"invented",relationType:"documents",createdBy:"tumbo"}),/RELATION_UNVERIFIED/);
 assert.throws(()=>f.registry.register({gateId:"bad-region",sourceObjectId:A,sourceRegionId:"empty",destinationObjectId:B,destinationRegionId:"archive:inside",relationId:"deed:1",relationType:"documents",createdBy:"tumbo"}),/REGION_NOT_FOUND/);
});
test("gate revalidates relationship and authorizes exact destination session before travel",async()=>{
 const f=fixture();f.registry.register({gateId:"gate:1",sourceObjectId:A,sourceRegionId:"seal:chamber",destinationObjectId:B,destinationRegionId:"archive:inside",relationId:"deed:1",relationType:"documents",createdBy:"tumbo"});
 const route=await f.registry.enter({gateId:"gate:1",sessionId:"session:phone",principalId:"viewer"});
 assert.equal(route.destination.objectId,B);assert.equal(route.destination.regionId,"archive:inside");
 assert.deepEqual(f.authorized,[{sessionId:"session:phone",principalId:"viewer",objectId:B,regionId:"archive:inside",action:"view.inspect"}]);
 assert.equal(f.registry.returnToPrevious(route).destination.objectId,A);
});
test("denied destination cannot become a portal and invalidates no canonical data",async()=>{
 const f=fixture({allow:false});f.registry.register({gateId:"gate:1",sourceObjectId:A,sourceRegionId:"seal:chamber",destinationObjectId:B,destinationRegionId:"archive:inside",relationId:"deed:1",relationType:"documents",createdBy:"tumbo"});
 await assert.rejects(f.registry.enter({gateId:"gate:1",sessionId:"expired",principalId:"viewer"}),/DESTINATION_DENIED/);
 assert.equal(f.registry.listFor(A).length,1);
});

test("relationship revoked during asynchronous destination authorization cannot open a gate",async()=>{
 let relation={targetObjectId:B,type:"documents"};
 const objects=new Map([
  [A,{hasRegion:id=>id==="seal:chamber",resolveRelation:id=>id==="deed:1"?relation:null}],
  [B,{hasRegion:id=>id==="archive:inside",resolveRelation:()=>null}],
 ]);
 const registry=createInteriorGateRegistry({resolveObject:id=>objects.get(id),authorizeDestination:async()=>{
  relation=null;
  return true;
 }});
 registry.register({gateId:"gate:race",sourceObjectId:A,sourceRegionId:"seal:chamber",destinationObjectId:B,
  destinationRegionId:"archive:inside",relationId:"deed:1",relationType:"documents",createdBy:"tumbo"});
 await assert.rejects(registry.enter({gateId:"gate:race",sessionId:"s",principalId:"viewer"}),
  /RELATION_CHANGED_DURING_AUTH/);
});
