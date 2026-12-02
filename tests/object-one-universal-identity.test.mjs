import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUniversalEntity, entitySemanticContent } from "../src/universal/universal-entity.js";
import { createUniversalObjectRenderer } from "../src/universal/universal-object-renderer.js";
import { FEATURE_DEFINITIONS } from "../src/render/feature-navigator.js";
import { ObjectIdentityRegistry } from "../src/domains/living-object-identity.js";
import { GeometryArtifactStore, MemoryGeometryArtifactBackend } from "../src/domains/geometry-artifact-store.js";
import { sha256 } from "../src/domains/living-object-integrity.js";
import { prepareUniversalEntityGeometry } from "../src/universal/universal-object-renderer.js";

test("legacy universal entity IDs adapt to stable canonical identity",()=>{
  const a=normalizeUniversalEntity({id:"contract:one",kind:"contract",title:"One"});
  const b=normalizeUniversalEntity({id:"contract:one",kind:"contract",title:"One"});
  assert.equal(a.identity.objectId,b.identity.objectId);
  assert.equal(a.identity.lineageId,b.identity.lineageId);
  assert.equal(a.id,"contract:one");
  assert.equal(a.identity.legacyId,"contract:one");
});

test("new universal entities receive unique canonical identities",()=>{
  const a=normalizeUniversalEntity({kind:"generic",title:"A"});
  const b=normalizeUniversalEntity({kind:"generic",title:"B"});
  assert.notEqual(a.identity.objectId,b.identity.objectId);
  assert.match(a.identity.objectId,/^obj_[0-9a-f]{32}$/);
});

test("renderer creates one authoritative mesh per canonical object",()=>{
  const renderer=createUniversalObjectRenderer({atlasSize:256,enableDisplacement:false});
  const rendered=renderer.create({id:"object:one",kind:"contract",title:"One"});
  assert.equal(rendered.mesh.children.length,0);
  assert.equal(rendered.mesh.userData.objectId,rendered.entity.identity.objectId);
  assert.equal(renderer.get("object:one"),rendered);
  assert.equal(renderer.get(rendered.entity.identity.objectId),rendered);
  renderer.dispose();
});

test("renderer rejects a canonical object ID collision",()=>{
  const renderer=createUniversalObjectRenderer({atlasSize:256,enableDisplacement:false});
  const objectId="obj_"+"a".repeat(32);
  renderer.create({id:"legacy:a",identity:{objectId,lineageId:"lin_"+"a".repeat(32),kind:"root",parentObjectId:null,lineageRole:"root"},kind:"contract"});
  assert.throws(()=>renderer.create({id:"legacy:b",identity:{objectId,lineageId:"lin_"+"b".repeat(32),kind:"root",parentObjectId:null,lineageRole:"root"},kind:"contract"}),/OBJECT_ID_COLLISION|LEGACY_ID_COLLISION/);
  renderer.dispose();
});

test("built-in feature inventory migrates without canonical identity collisions",()=>{
  const registry=new ObjectIdentityRegistry();
  const records=FEATURE_DEFINITIONS.map(feature=>normalizeUniversalEntity({
    id:"feature:"+feature.id,kind:"feature",title:feature.label,summary:feature.description
  }));
  for(const record of records) registry.claim(record.identity,record.id);
  assert.equal(new Set(records.map(record=>record.identity.objectId)).size,records.length);
});

test("renderer identity update rejects a different canonical owner before mutating the entity",()=>{
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const rendered=renderer.create({id:"identity-owner",kind:"contract",title:"Original"});
  const original=rendered.entity;
  const replacementId="obj_"+ "b".repeat(32);
  assert.throws(()=>rendered.update({
    id:"identity-owner",
    identity:{objectId:replacementId,lineageId:"lin_"+ "b".repeat(32),parentObjectId:null,lineageRole:"root"},
    kind:"contract",title:"Replacement"
  }),/ENTITY_IDENTITY_CHANGE/);
  assert.equal(rendered.entity,original);
  assert.equal(rendered.mesh.userData.objectId,original.identity.objectId);
  renderer.dispose();
});

test("canonical semantic surface binds exactly six evidence regions in canonical order",()=>{
  const objectId="obj_"+ "c".repeat(32);
  const order=["lens:writers","lens:h2h","lens:form","lens:transitive","lens:own-read","lens:possession"];
  const keys=["writers","h2h","form","transitive","ownRead","possession"];
  const record={
    id:"canonical-six",kind:"event",identity:{objectId,lineageId:"lin_"+ "c".repeat(32),parentObjectId:null,lineageRole:"root"},
    semanticSurface:{ownerObjectId:objectId,evidenceSectionOrder:order,regions:order.map((regionId,i)=>({
      regionId,ownerObjectId:objectId,sectionId:regionId,status:"active",label:regionId,contentKey:"information.evidence.sixLenses."+keys[i]
    }))},
    information:{evidence:{sixLenses:Object.fromEntries(keys.map(key=>[key,{status:"available",value:key}]))}}
  };
  const blocks=entitySemanticContent(record);
  assert.deepEqual(blocks.map(block=>block.id),order);
  assert.deepEqual(blocks.map(block=>block.value),keys.map(key=>({status:"available",value:key})));
  assert.equal(blocks.some(block=>["identity","state","metric-1","relations"].includes(block.id)),false);
});

test("canonical semantic surface fails closed when one evidence region is missing",()=>{
  const objectId="obj_"+ "d".repeat(32);
  const order=["lens:writers","lens:h2h","lens:form","lens:transitive","lens:own-read","lens:possession"];
  const record={
    id:"canonical-missing",kind:"event",identity:{objectId,lineageId:"lin_"+ "d".repeat(32),parentObjectId:null,lineageRole:"root"},
    semanticSurface:{ownerObjectId:objectId,evidenceSectionOrder:order,regions:order.slice(0,5).map(regionId=>({regionId,ownerObjectId:objectId,sectionId:regionId,status:"active"}))}
  };
  assert.throws(()=>entitySemanticContent(record),/CANONICAL_SIX_REGION_BINDING_INVALID/);
});

async function canonicalRendererFixture(artifactStore) {
  const source=await prepareUniversalEntityGeometry(
    {id:"canonical-source",kind:"contract",title:"Canonical source"},
    {artifactStore}
  );
  const objectId="obj_"+ "e".repeat(32);
  const lineageId="lin_"+ "e".repeat(32);
  const order=["lens:writers","lens:h2h","lens:form","lens:transitive","lens:own-read","lens:possession"];
  const keys=["writers","h2h","form","transitive","ownRead","possession"];
  const record={
    schema:"matumbo.living-object",version:"3.1",
    identity:{objectId,lineageId,kind:"contract",createdAt:"2026-12-02T00:00:00Z",parentObjectId:null,lineageRole:"root"},
    revision:{aggregate:1,information:0,surface:0,live:0,settlement:0},
    transform:{position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0,w:1},rotationUnit:"dimensionless",scale:{x:1,y:1,z:1},scaleUnit:"dimensionless",unit:"world-unit",revision:0},
    geometry:{schema:"matumbo.geometry",version:1,geometryId:"geometry:canonical",family:source.family,shape:"capsule",generator:{id:source.generatorId,version:1},parameters:{sourceRevision:{value:1,unit:"count"}},artifact:source.artifact,revision:1,topologyRevision:1,topologyHash:source.topologyHash,shapeChangePolicy:"transform"},
    semanticSurface:{ownerObjectId:objectId,revision:0,evidenceSectionOrder:order,layout:{policy:"topology-ranked-six-section",version:1,geometryFamily:source.family,status:"unresolved"},regions:order.map((regionId,i)=>({regionId,ownerObjectId:objectId,sectionId:regionId,contentKey:"information.evidence.sixLenses."+keys[i],kind:"evidence",label:regionId,value:null,action:"inspect-evidence",priority:1-i*.08,topologyAnchor:null,anchorStatus:"pending",status:"active",transformedToObjectId:null}))},
    information:{event:{title:"Canonical object",summary:"Verified canonical record"},evidence:{sixLenses:Object.fromEntries(keys.map(key=>[key,{status:"unavailable",value:null}]))},forecastHistory:{headReceiptId:null,receipts:[]},content:[],provenance:[],transformations:[]},
    liveState:{revision:0,sequence:null,status:"scheduled",score:null,period:null,clock:null,providerUpdatedAt:null,observedAt:null,freshness:"unavailable",missingRevisions:[],reconciliationRequired:false,history:[]},
    settlementCapsule:{status:"uncommitted",identityLock:{locked:false,lockedAt:null,commitmentId:null,economicIdentityHash:null},termsCommitment:null,fundingCommitment:null,finalResultId:null,parentCommitment:null,childCommitments:[],participantOwnership:[],feePolicyVersion:null,entitlements:[],claimReceipts:[],voidRecords:[],integrityChain:[],disputeResolution:{}},
    lifecycle:{state:"active",archivedAt:null,deletedAt:null,tombstonedAt:null,recovery:{policy:"allowed",status:"not-requested",authorizedBy:null,authorizationId:null},auditRetention:"permanent-audit-record"},
    presentation:{visible:true,visibilityScope:"owner",displayMode:"normal"},
    actions:[],concurrency:{writePolicy:"optimistic-compare-and-swap",expectedAggregateRevision:1,idempotencyKeyRequired:true,eventReplay:"ordered-idempotent"},
    integrity:{algorithm:"SHA-256",serialization:"RFC8785",canonicalHash:null,surfaceHash:null,previousRevisionHash:null,revisionHash:null}
  };
  const withoutIntegrity=structuredClone(record);delete withoutIntegrity.integrity;
  const canonicalHash=await sha256(withoutIntegrity);
  const surfaceHash=await sha256(record.semanticSurface);
  record.integrity.canonicalHash=canonicalHash;
  record.integrity.surfaceHash=surfaceHash;
  record.integrity.revisionHash=await sha256({canonicalHash,previousRevisionHash:null});
  return record;
}

test("canonical renderer preparation requires complete 3.1 integrity and stored geometry",async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const record=await canonicalRendererFixture(artifactStore);
  const prepared=await prepareUniversalEntityGeometry(record,{artifactStore});
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const rendered=renderer.createPrepared(prepared);
  assert.equal(rendered.entity.identity.objectId,record.identity.objectId);
  assert.deepEqual(rendered.surface.regions.map(region=>region.id),record.semanticSurface.evidenceSectionOrder);
  renderer.dispose();
});

test("canonical renderer preparation rejects incomplete or tampered 3.1 records",async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const record=await canonicalRendererFixture(artifactStore);
  const incomplete={...record};delete incomplete.integrity;
  await assert.rejects(()=>prepareUniversalEntityGeometry(incomplete,{artifactStore}),/CANONICAL_RENDERER_RECORD_REQUIRED/);
  const tampered=structuredClone(record);tampered.transform.position.x=99;
  await assert.rejects(()=>prepareUniversalEntityGeometry(tampered,{artifactStore}),/CANONICAL_RENDERER_INTEGRITY_MISMATCH/);
});

test("upsert removes the canonical object index before recreating a changed geometry family",()=>{
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const original=renderer.create({id:"family-owner",kind:"contract",title:"Old family"});
  const objectId=original.entity.identity.objectId;
  const replacement=renderer.upsert({id:"family-owner",kind:"event",title:"New family"});
  assert.notEqual(replacement,original);
  assert.equal(original.disposed,true);
  assert.equal(renderer.get(objectId),replacement);
  assert.equal(renderer.get("family-owner"),replacement);
  assert.equal(replacement.geometryFamily,"event-orb");
  renderer.dispose();
});
