import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUniversalEntity } from "../src/universal/universal-entity.js";
import { createUniversalObjectRenderer } from "../src/universal/universal-object-renderer.js";
import { FEATURE_DEFINITIONS } from "../src/render/feature-navigator.js";
import { ObjectIdentityRegistry } from "../src/domains/living-object-identity.js";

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
