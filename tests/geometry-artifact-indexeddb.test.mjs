import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB } from "fake-indexeddb";
import { IndexedDBGeometryArtifactBackend } from "../src/domains/geometry-artifact-indexeddb.js";
import { GeometryArtifactStore } from "../src/domains/geometry-artifact-store.js";
import { sha256 } from "../src/domains/living-object-integrity.js";
import { GEOMETRY_FAMILIES } from "../src/universal/universal-entity.js";
import { createUniversalObjectRenderer, prepareUniversalEntityGeometry } from "../src/universal/universal-object-renderer.js";

let sequence=0;
function backend(databaseName="geometry-cas-test-"+(++sequence)){return new IndexedDBGeometryArtifactBackend({indexedDB,databaseName});}
function uriFor(bytes){return sha256(bytes).then(hash=>"cas://"+hash.replace(":","/"));}
function transactionDone(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??new Error("transaction aborted"));});}

test("IndexedDB CAS put/get round-trips actual bytes and is persistent across backend instances",async()=>{
  const databaseName="geometry-cas-persistence-"+(++sequence);
  const first=backend(databaseName),bytes=Uint8Array.from([0x67,0x6c,0x54,0x46,2,0,0,0,10,20,30]),uri=await uriFor(bytes);
  try{
    const put=await first.put(uri,bytes);
    assert.deepEqual(put,{uri,byteLength:bytes.byteLength,created:true});
    const second=backend(databaseName);
    try{
      const restored=await second.get(uri);
      assert.deepEqual(restored,bytes);
      assert.equal(await sha256(restored),"sha256:"+uri.split("/").at(-1));
      assert.equal((await second.put(uri,bytes)).created,false);
    }finally{await second.close();}
  }finally{await first.close();}
});

test("IndexedDB CAS rejects URI digest mismatch before storing bytes",async()=>{
  const store=backend(),bytes=Uint8Array.from([1,2,3,4]);
  try{
    await assert.rejects(()=>store.put("cas://sha256/"+"0".repeat(64),bytes),/CAS_URI_DIGEST_MISMATCH/);
    assert.equal(await store.get("cas://sha256/"+"0".repeat(64)),null);
  }finally{await store.close();}
});

test("IndexedDB CAS detects a corrupted existing key and never overwrites it",async()=>{
  const store=backend(),bytes=Uint8Array.from([10,20,30,40]),uri=await uriFor(bytes);
  try{
    await store.put(uri,bytes);
    const db=await store.open(),tx=db.transaction("geometry-artifacts","readwrite");
    tx.objectStore("geometry-artifacts").put({uri,byteLength:2,bytes:Uint8Array.from([99,98]).buffer});
    await transactionDone(tx);
    await assert.rejects(()=>store.put(uri,bytes),/CAS_COLLISION/);
    const corrupted=await store.get(uri);
    assert.deepEqual(corrupted,Uint8Array.from([99,98]));
  }finally{await store.close();}
});

test("IndexedDB CAS reports a missing artifact without inventing bytes",async()=>{
  const store=backend();
  try{assert.equal(await store.get("cas://sha256/"+"f".repeat(64)),null);}
  finally{await store.close();}
});

test("GeometryArtifactStore verifies IndexedDB read-back digest and actual GLB byte length",async()=>{
  const store=new GeometryArtifactStore({backend:backend()});
  const params={width:{value:1,unit:"meter"},height:{value:1,unit:"meter"},depth:{value:1,unit:"meter"}};
  try{
    const record=await store.createGeometryArtifact({generatorId:"matumbo.geometry.box",generatorVersion:1,parameters:params});
    const bytes=await store.get(record.artifact.uri);
    assert.ok(bytes instanceof Uint8Array);
    assert.equal(bytes.byteLength,record.artifact.byteLength);
    assert.equal(await sha256(bytes),record.artifact.contentHash);
    assert.equal(new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true),0x46546c67);
  }finally{await store.backend.close();}
});

test("all 18 universal geometry families receive distinct verified source-mesh artifacts",async()=>{
  assert.equal(GEOMETRY_FAMILIES.length,18);
  const artifactStore=new GeometryArtifactStore({backend:backend()});
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  try{
    for(const family of GEOMETRY_FAMILIES){
      const prepared=await prepareUniversalEntityGeometry({
        id:"family-fixture:"+family,kind:"generic",geometryFamily:family,title:family
      },{artifactStore});
      assert.equal(prepared.family,family);
      assert.equal(prepared.generatorId,"matumbo.geometry.universal."+family);
      assert.equal(prepared.artifact.format,"glb");
      assert.equal(prepared.artifact.byteLength,prepared.bytes.byteLength);
      assert.equal(await sha256(prepared.bytes),prepared.artifact.contentHash);
      assert.ok(prepared.artifact.vertexCount>0);
      assert.ok(prepared.artifact.triangleCount>0);
      const rendered=renderer.createPrepared(prepared);
      assert.equal(rendered.geometryFamily,family);
      assert.equal(rendered.mesh.geometry.getAttribute("position").count,prepared.artifact.vertexCount);
      assert.equal(rendered.mesh.userData.geometryFamily,family);
    }
    assert.equal(renderer.objects.size,18);
  }finally{renderer.dispose();await artifactStore.backend.close();}
});

test("renderer refuses unprepared entities through the prepared-create boundary",()=>{
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  try{assert.throws(()=>renderer.createPrepared({entity:{},bytes:new Uint8Array(),artifact:{}}),/UNVERIFIED_GEOMETRY_PREPARATION/);}
  finally{renderer.dispose();}
});
