import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GeometryGeneratorRegistry, geometryGeneratorRegistry, encodeGlb,
  createSixRegionSurfaceLayout, SIX_REGION_ORDER,
  MemoryGeometryArtifactBackend, GeometryArtifactStore
} from "../src/domains/geometry-artifact-store.js";
import { FileSystemGeometryArtifactBackend } from "../src/domains/geometry-artifact-fs-store.node.js";
import { sha256 } from "../src/domains/living-object-integrity.js";
import { createObjectWithGeometry } from "../src/domains/living-object-identity.js";

const boxParams={width:{value:1,unit:"meter"},height:{value:2,unit:"meter"},depth:{value:3,unit:"meter"}};
const sphereParams={radius:{value:1,unit:"meter"},segments:{value:16,unit:"count"},rings:{value:8,unit:"count"}};

test("generator registry exposes immutable versioned built-ins",()=>{
  const items=geometryGeneratorRegistry.list();
  assert.deepEqual(items.map(x=>x.id),["matumbo.geometry.box","matumbo.geometry.uv-sphere","matumbo.geometry.torus"]);
  assert.ok(items.every(x=>Object.isFrozen(x)&&x.version===1));
  assert.throws(()=>geometryGeneratorRegistry.register({id:"matumbo.geometry.box",version:1,family:"box",shape:"cube",generate:()=>({})}),/GENERATOR_ID_IMMUTABLE/);
});

test("registry rejects unknown generator versions and incorrect parameter units",()=>{
  assert.throws(()=>geometryGeneratorRegistry.generate("matumbo.geometry.box",99,boxParams),/unknown immutable/);
  assert.throws(()=>geometryGeneratorRegistry.generate("matumbo.geometry.box",1,{...boxParams,width:{value:1,unit:"world-unit"}}),/unit mismatch/);
  assert.throws(()=>geometryGeneratorRegistry.generate("matumbo.geometry.uv-sphere",1,{...sphereParams,segments:{value:16.5,unit:"count"}}),/integer/);
});

test("box generator emits actual indexed triangle geometry",()=>{
  const result=geometryGeneratorRegistry.generate("matumbo.geometry.box",1,boxParams);
  assert.equal(result.mesh.positions.length/3,24);
  assert.equal(result.mesh.indices.length/3,12);
  assert.equal(result.mesh.normals.length,result.mesh.positions.length);
});

test("GLB encoder emits a valid binary glTF v2 with matching actual length",()=>{
  const generated=geometryGeneratorRegistry.generate("matumbo.geometry.box",1,boxParams);
  const glb=encodeGlb(generated.mesh,{generator:generated.generator,parameters:generated.parameters});
  const bytes=glb.bytes;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  assert.equal(view.getUint32(0,true),0x46546c67);
  assert.equal(view.getUint32(4,true),2);
  assert.equal(view.getUint32(8,true),bytes.byteLength);
  assert.equal(view.getUint32(16,true),0x4e4f534a);
  const jsonLength=view.getUint32(12,true);
  const json=JSON.parse(new TextDecoder().decode(bytes.slice(20,20+jsonLength)).trim());
  assert.equal(json.asset.version,"2.0");
  assert.equal(json.meshes[0].primitives[0].mode,4);
  assert.equal(glb.vertexCount,24);
  assert.equal(glb.triangleCount,12);
});

test("six-region layout preserves canonical IDs and order without inventing placements",()=>{
  const layout=createSixRegionSurfaceLayout({ownerObjectId:"obj_"+"a".repeat(32),geometryFamily:"sphere"});
  assert.deepEqual(layout.evidenceSectionOrder,SIX_REGION_ORDER);
  assert.deepEqual(layout.regions.map(x=>x.regionId),SIX_REGION_ORDER);
  assert.deepEqual(layout.regions.map(x=>x.contentKey),[
    "information.evidence.sixLenses.writers",
    "information.evidence.sixLenses.h2h",
    "information.evidence.sixLenses.form",
    "information.evidence.sixLenses.transitive",
    "information.evidence.sixLenses.ownRead",
    "information.evidence.sixLenses.possession"
  ]);
  assert.equal(layout.status,"unresolved");
  assert.ok(layout.regions.every(x=>x.anchorStatus==="pending"&&x.topologyAnchor===null));
  assert.ok(Object.isFrozen(layout.regions));
});

test("memory CAS stores real GLB bytes, verifies digest, and deduplicates identical writes",async()=>{
  const backend=new MemoryGeometryArtifactBackend();
  const store=new GeometryArtifactStore({backend});
  const artifact=await store.createGeometryArtifact({generatorId:"matumbo.geometry.box",generatorVersion:1,parameters:boxParams,worldUnitsPerMeter:2});
  assert.match(artifact.artifact.contentHash,/^sha256:[a-f0-9]{64}$/);
  assert.equal(artifact.artifact.uri,"cas://sha256/"+artifact.artifact.contentHash.slice(7));
  const storedBytes=await store.get(artifact.artifact.uri);
  assert.equal(artifact.artifact.byteLength,storedBytes.byteLength);
  assert.equal(await sha256(storedBytes),artifact.artifact.contentHash);
  assert.match(artifact.topologyHash,/^sha256:[a-f0-9]{64}$/);
  assert.equal(artifact.artifact.format,"glb");
  assert.equal(artifact.artifact.mediaType,"model/gltf-binary");
  assert.equal(artifact.artifact.coordinateUnit,"meter");
  assert.equal(artifact.artifact.worldUnitsPerMeter,2);
  assert.equal(artifact.artifact.vertexCount,24);
  assert.equal(artifact.artifact.triangleCount,12);
  const retrieved=await store.get(artifact.artifact.uri);
  assert.deepEqual(retrieved,storedBytes);
  const second=await store.createGeometryArtifact({generatorId:"matumbo.geometry.box",generatorVersion:1,parameters:boxParams,worldUnitsPerMeter:2});
  assert.equal(second.artifact.contentHash,artifact.artifact.contentHash);
});

test("filesystem CAS persists bytes across backend instances and verifies readback",async()=>{
  const root=await mkdtemp(join(tmpdir(),"matumbo-geometry-cas-"));
  try {
    const store=new GeometryArtifactStore({backend:new FileSystemGeometryArtifactBackend({rootDirectory:root})});
    const artifact=await store.createGeometryArtifact({generatorId:"matumbo.geometry.uv-sphere",generatorVersion:1,parameters:sphereParams});
    const secondStore=new GeometryArtifactStore({backend:new FileSystemGeometryArtifactBackend({rootDirectory:root})});
    const bytes=await secondStore.get(artifact.artifact.uri);
    assert.deepEqual(bytes,await store.get(artifact.artifact.uri));
    assert.equal(await sha256(bytes),artifact.artifact.contentHash);
    const file=join(root,artifact.artifact.contentHash.slice(7,9),artifact.artifact.contentHash.slice(7)+".glb");
    const disk=await readFile(file);
    assert.equal(disk.byteLength,artifact.artifact.byteLength);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test("identity adapter obtains and binds a real content-addressed geometry artifact",async()=>{
  const backend=new MemoryGeometryArtifactBackend(),store=new GeometryArtifactStore({backend});
  const object={identity:{objectId:"obj_"+"b".repeat(32),lineageId:"lin_"+"b".repeat(32),kind:"sports-event",parentObjectId:null,lineageRole:"root"},geometry:{revision:0,topologyRevision:0,topologyHash:"sha256:"+"0".repeat(64)}};
  const result=await createObjectWithGeometry(object,store,{generatorId:"matumbo.geometry.box",generatorVersion:1,parameters:boxParams});
  assert.equal(result.record.identity.objectId,object.identity.objectId);
  assert.equal(result.record.geometry.artifact.uri,"cas://sha256/"+result.record.geometry.artifact.contentHash.slice(7));
  assert.equal(result.record.geometry.topologyHash,result.topologyHash);
  assert.notEqual(result.record.geometry.topologyHash,result.record.geometry.artifact.contentHash);
  assert.equal(result.bytes.byteLength,result.record.geometry.artifact.byteLength);
  assert.equal(await sha256(result.bytes),result.record.geometry.artifact.contentHash);
  assert.equal(result.record.geometry.shapeChangePolicy,"transform");
});

test("artifact store rejects invalid units and missing durable backend",async()=>{
  assert.throws(()=>new GeometryArtifactStore(),/backend/);
  const store=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  await assert.rejects(()=>store.createGeometryArtifact({generatorId:"matumbo.geometry.box",generatorVersion:1,parameters:boxParams,worldUnitsPerMeter:0}),/positive/);
});

test("generator descriptors reject unsupported family substitutions",()=>{
  const registry=new GeometryGeneratorRegistry();
  registry.register({id:"matumbo.geometry.test.irregular",version:1,family:"artifact-stone",shape:"irregular",parameterUnits:["revision:count"],generate:()=>({positions:new Float32Array([0,0,0,1,0,0,0,1,0]),indices:new Uint32Array([0,1,2])})});
  assert.equal(registry.get("matumbo.geometry.test.irregular",1).descriptor.family,"artifact-stone");
  assert.throws(()=>registry.register({id:"matumbo.geometry.test.irregular",version:1,family:"sphere",shape:"sphere",generate:()=>({})}),/GENERATOR_ID_IMMUTABLE/);
});
