import assert from "node:assert/strict";
import {test} from "node:test";
import {buildCanonicalObjectInterior,resolveInteriorContent} from "../src/domains/object-interior-content-contract.js";
const id="obj_11111111111111111111111111111111";
function objectRecord(overrides={}) {
 return {
  schema:"matumbo.living-object",version:"3.1",
  identity:{objectId:id,lineageId:"lin_11111111111111111111111111111111",kind:"artifact",parentObjectId:null},
  revision:{aggregate:7},transform:{position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]},
  semanticSurface:{ownerObjectId:id,regions:[]},
  information:{evidence:{sixLenses:{writers:{value:"writers"},h2h:null,form:{value:"form"},transitive:null,ownRead:{value:"owner-read"},possession:null}},
   event:{title:"Canonical object",history:[{id:"event:1",at:"2026-12-04T00:00:00Z"}]},
   content:[{id:"child-ref",objectId:"obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",label:"Nested core"}],
   provenance:[{id:"origin:1",source:"genesis"}],transformations:[{transformationId:"deed:1"}]},
  integrity:{algorithm:"SHA-256",hash:"abc"},settlementCapsule:{status:"committed"},
  ...overrides,
 };
}
test("Object-One 3.1 projection preserves identity, six evidence slots, history, nested objects and commitments",()=>{
 const child={identity:{objectId:"obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",parentObjectId:id,kind:"artifact"},information:{event:{title:"Child"}}};
 const manifest=buildCanonicalObjectInterior(objectRecord(),{resolveChild:parent=>parent===id?[child]:[]});
 assert.equal(manifest.objectId,id);assert.equal(manifest.sourceRevision,7);assert.equal(manifest.regions.length,5);
 const evidence=manifest.regions.find(region=>region.regionId==="object:evidence");
 assert.deepEqual(evidence.content.map(item=>item.contentId),["lens:writers","lens:h2h","lens:form","lens:transitive","lens:own-read","lens:possession"]);
 assert.equal(evidence.content[1].present,false);
 const nested=manifest.regions.find(region=>region.regionId==="object:contents");
 assert.ok(nested.content.some(item=>item.contentId===child.identity.objectId));
 const integrity=manifest.regions.find(region=>region.regionId==="object:integrity");
 assert.ok(integrity.content.some(item=>item.contentId==="object:settlement"));
});
test("missing canonical values remain unavailable and are never fabricated",()=>{
 const manifest=buildCanonicalObjectInterior(objectRecord({information:{evidence:{sixLenses:{}},event:{history:[]},content:[],provenance:[],transformations:[]}}));
 const evidence=manifest.regions.find(region=>region.regionId==="object:evidence");
 assert.ok(evidence.content.every(item=>item.present===false&&item.value===null));
 const history=manifest.regions.find(region=>region.regionId==="object:history");
 assert.equal(history.content[0].present,false);
});
test("content resolver is object/region/content addressed and rejects stale references",()=>{
 const manifest=buildCanonicalObjectInterior(objectRecord());
 const evidence=manifest.regions.find(region=>region.regionId==="object:evidence");
 const resolved=resolveInteriorContent(manifest,{regionId:evidence.regionId,contentId:"lens:writers"});
 assert.equal(resolved.objectId,id);assert.equal(resolved.present,true);
 assert.throws(()=>resolveInteriorContent(manifest,{regionId:"object:missing",contentId:"lens:writers"}),/REGION_NOT_FOUND/);
 assert.throws(()=>resolveInteriorContent(manifest,{regionId:evidence.regionId,contentId:"missing"}),/CONTENT_NOT_FOUND/);
});
