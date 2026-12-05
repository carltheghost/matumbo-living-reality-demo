import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { indexedDB } from 'fake-indexeddb';
import { createUniversalRealityBridge } from '../src/render/universal-reality-bridge.js';
import { GeometryArtifactStore, MemoryGeometryArtifactBackend } from '../src/domains/geometry-artifact-store.js';
import { IndexedDBGeometryArtifactBackend } from '../src/domains/geometry-artifact-indexeddb.js';
import { sha256 } from '../src/domains/living-object-integrity.js';
import {
  contractEntitySeedsFromRecords,
  entitiesForFeature,
  inferProjectionEntityKind,
  projectionEntitiesForFeature,
} from '../src/render/universal-reality-bridge.js';
import { assertCanonicalUniversalEntity, supportsUniversalEntity } from '../src/universal/universal-entity.js';
import { validateLivingObject } from '../scripts/object-one-validator.mjs';
import { createUniversalObjectRenderer, ensureUniversalFamilyGenerators } from '../src/universal/universal-object-renderer.js';
import { GEOMETRY_FAMILIES, createCanonicalUniversalEntity } from '../src/universal/universal-entity.js';

test('contract records become contract + Covenant Slip + contractor anatomy',()=>{
  const contract={
    id:'c-1',
    title:'Build the bridge',
    status:'active',
    parties:['Tumbo','Builder'],
    approvals:[{actor:'Tumbo'}],
    terms:{rules:[
      {id:'r1',label:'Deliver structure',when:{op:'all'}},
      {id:'r2',label:'Attach evidence',when:{op:'all'}},
    ]},
    evidence:[{id:'e1',source:'local'}],
    receipts:[{
      id:'receipt-1',
      evidenceIds:['e1'],
      effects:[{type:'record'}],
    }],
  };
  const entities=contractEntitySeedsFromRecords([contract],'c-1');
  assert.deepEqual(entities.map(entity=>entity.kind),['contract','slip','contractor']);
  assert.equal(entities[0].title,'Build the bridge');
  assert.equal(entities[1].title,'Covenant Slip');
  assert.equal(entities[1].metrics.evidence,1);
  assert.equal(entities[2].metrics.parties,2);
  assert.ok(entities[0].content.some(block=>block.id==='rule-r1'));
  assert.ok(entities.every(entity=>typeof entity.entityKey==='string'));
});

test('shared projection records map into semantic domain kinds',()=>{
  assert.equal(inferProjectionEntityKind({kind:'contract-receipt'}),'slip');
  assert.equal(inferProjectionEntityKind({type:'person-profile'}),'person');
  assert.equal(inferProjectionEntityKind({kind:'neural-relationship',label:'agent link'}),'bot');
  const projection={entities:[
    {id:'room:1',kind:'room',label:'Private room'},
    {id:'message:1',kind:'message',label:'Ciphertext message'},
    {id:'ledger:1',kind:'ledger-entry',label:'Journal entry'},
  ]};
  assert.deepEqual(
    projectionEntitiesForFeature('rooms',projection).map(record=>record.id),
    ['room:1','message:1'],
  );
  assert.deepEqual(
    projectionEntitiesForFeature('ledger',projection).map(record=>record.id),
    ['ledger:1'],
  );
});

test('all fallback feature objects are materialized as complete canonical 3.1 records',async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const entities=await entitiesForFeature({
    feature:{id:'academy',label:'Academy',description:'Knowledge object'},
    featureId:'academy',projection:{entities:[]},selected:false,scope:{},artifactStore,
  });
  assert.equal(entities.length,1);
  assert.equal(entities[0].schema,'matumbo.living-object');
  assert.equal(entities[0].version,'3.1');
  assert.equal(entities[0].identity.kind,'artifact');
  assert.equal(entities[0].geometry.family,'artifact-stone');
  await assertCanonicalUniversalEntity(entities[0]);
  assert.deepEqual(validateLivingObject(entities[0],{verifyHashes:true}),{valid:true,errors:[]});
});

test('selected features materialize canonical primary and companion records',async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const entities=await entitiesForFeature({
    feature:{id:'agent',label:'Agent',description:'Bounded assistant'},
    featureId:'agent',projection:{entities:[]},selected:true,scope:{},artifactStore,
  });
  assert.deepEqual(entities.map(entity=>entity.identity.kind),['bot','slip','proof']);
  assert.ok(entities.every(entity=>entity.schema==='matumbo.living-object'&&entity.version==='3.1'));
  for(const entity of entities){
    await assertCanonicalUniversalEntity(entity);
    assert.deepEqual(validateLivingObject(entity,{verifyHashes:true}),{valid:true,errors:[]});
  }
});

test('canonical bridge materializer preserves all 18 registered geometry families',async()=>{
  ensureUniversalFamilyGenerators();
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const records=[];
  for(const family of GEOMETRY_FAMILIES){
    const artifact=await artifactStore.createGeometryArtifact({
      generatorId:'matumbo.geometry.universal.'+family,
      generatorVersion:1,
      parameters:{sourceRevision:{value:1,unit:'count'}},
    });
    const record=await createCanonicalUniversalEntity({
      entityKey:'family:'+family,kind:'artifact',title:family,summary:'canonical family fixture',
    },artifact);
    await assertCanonicalUniversalEntity(record);
    assert.deepEqual(validateLivingObject(record,{verifyHashes:true}),{valid:true,errors:[]});
    records.push(record);
  }
  assert.deepEqual(records.map(record=>record.geometry.family),GEOMETRY_FAMILIES);
});

test('universal renderer puts semantic information on the mesh, not a child card mesh',()=>{
  const renderer=createUniversalObjectRenderer({atlasSize:256,enableDisplacement:false});
  const rendered=renderer.create({
    id:'contract:test',
    kind:'contract',
    title:'Living Contract',
    status:'active',
    metrics:{conditions:4,approvals:'2/2',evidence:3},
  });
  assert.equal(rendered.mesh.children.length,0);
  assert.ok(rendered.surface.regions.length>=2);
  assert.ok(rendered.surface.topologySummary.cells>=1);
  assert.ok(rendered.mesh.material?.isMeshPhysicalMaterial||Array.isArray(rendered.mesh.material));
  rendered.mesh.updateMatrixWorld(true);
  renderer.tick({camera:new THREE.PerspectiveCamera(50,1,.1,100),viewportHeight:720,time:1000});
  renderer.dispose();
});

test('live index loads the universal bridge after main and the bridge is Reality-Lens scoped',async()=>{
  const [html,bridge]=await Promise.all([
    readFile(new URL('../index.html',import.meta.url),'utf8'),
    readFile(new URL('../src/render/universal-reality-bridge.js',import.meta.url),'utf8'),
  ]);
  const mainIndex=/await import\(["']\.\/src\/main\.js(?:\?[^"']*)?["']\)/.exec(html)?.index??-1;
  const bridgeIndex=/await import\(["']\.\/src\/render\/universal-reality-bridge\.js(?:\?[^"']*)?["']\)/.exec(html)?.index??-1;
  assert.ok(mainIndex>=0);
  assert.ok(bridgeIndex>mainIndex);
  assert.match(bridge,/params\.get\('feature'\)!==ROUTE_FEATURE/);
  assert.match(bridge,/__TUMBO_REALITY_ASSEMBLY__/);
  assert.match(bridge,/__TUMBO_CONTRACT_LEDGER__/);
  assert.match(bridge,/__TUMBO_CONTRACT_ATELIER__/);
  assert.match(bridge,/simfabric:projection/);
  assert.match(bridge,/setFeatureEntities/);
  assert.match(bridge,/IndexedDBGeometryArtifactBackend/);
  assert.match(bridge,/await syncRecord\(record,entities,durableArtifactStore\)/);
  assert.match(bridge,/createPrepared\(item\)/);
  assert.match(bridge,/universal-organism/);
  assert.doesNotMatch(bridge,/normalizeUniversalEntity|featureToPrimaryEntity|featureToCompanionEntities/);
});

test('Block World remains preserved by the universal bridge',async()=>{
  const bridge=await readFile(new URL('../src/render/universal-reality-bridge.js',import.meta.url),'utf8');
  assert.match(bridge,/SPECIAL_PRESERVE=new Set\(\['block-world'\]\)/);
  assert.match(bridge,/if\(preserveFeature\(featureId\)\)/);
});


test('Universal Entity support predicate no longer treats legacy shapes as canonical',()=>{
  assert.equal(supportsUniversalEntity({id:'legacy',kind:'artifact',title:'Legacy'}),false);
  assert.equal(supportsUniversalEntity({schema:'matumbo.living-object',version:'3.1'}),false);
});

test('bridge rejects legacy Universal Entity inputs at setFeatureEntities',async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const root=new THREE.Group();
  const featureObject={root,feature:{id:'academy',label:'Academy'},shape:'irregular'};
  const owner={getSnapshot:()=>({selectedId:'academy',objects:[{id:'academy'}]}),getFeatureObject:()=>featureObject};
  const scope={location:{search:'?feature=reality-lens'},__TUMBO_REALITY_ASSEMBLY__:owner,
    addEventListener(){},removeEventListener(){},setInterval(){return 0;},clearInterval(){}};
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const bridge=createUniversalRealityBridge({scope,renderer,artifactStore,pollMs:100000});
  try{
    await assert.rejects(()=>bridge.setFeatureEntities('academy',[{id:'legacy:academy',kind:'artifact',title:'Legacy input'}]),
      /CANONICAL_LIVING_OBJECT_3_1_REQUIRED/);
  }finally{bridge.destroy();}
});

test('bridge rejects incomplete 3.1 records instead of invoking legacy normalization',async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const root=new THREE.Group();
  const featureObject={root,feature:{id:'academy',label:'Academy'},shape:'irregular'};
  const owner={getSnapshot:()=>({selectedId:'academy',objects:[{id:'academy'}]}),getFeatureObject:()=>featureObject};
  const scope={location:{search:'?feature=reality-lens'},__TUMBO_REALITY_ASSEMBLY__:owner,
    addEventListener(){},removeEventListener(){},setInterval(){return 0;},clearInterval(){}};
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const bridge=createUniversalRealityBridge({scope,renderer,artifactStore,pollMs:100000});
  try{
    await assert.rejects(()=>bridge.setFeatureEntities('academy',[{
      schema:'matumbo.living-object',version:'3.1',identity:{objectId:'obj_'+'a'.repeat(32)}
    }]),/CANONICAL_LIVING_OBJECT_3_1_REQUIRED|CANONICAL_LIVING_OBJECT_IDENTITY_INVALID/);
  }finally{bridge.destroy();}
});

test('Reality Lens bridge awaits durable GLB preparation before synchronous entity creation',async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new IndexedDBGeometryArtifactBackend({
    indexedDB,databaseName:'bridge-preparation-'+Date.now()
  })});
  const root=new THREE.Group();
  const feature={id:'academy',label:'Academy',description:'Knowledge object'};
  const featureObject={root,feature,shape:'irregular'};
  const owner={
    getSnapshot:()=>({selectedId:'academy',objects:[{id:'academy'}],revision:1}),
    getFeatureObject:id=>id==='academy'?featureObject:null,
  };
  const scope={
    location:{search:'?feature=reality-lens'},
    __TUMBO_REALITY_ASSEMBLY__:owner,
    addEventListener(){},removeEventListener(){},
    setInterval(){return 0;},clearInterval(){},
  };
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const bridge=createUniversalRealityBridge({scope,renderer,artifactStore,pollMs:100000});
  try{
    await bridge.sync();
    const snapshot=bridge.getSnapshot();
    assert.equal(snapshot.featureCount,1);
    assert.equal(snapshot.universalObjectCount,3,"selected Academy feature renders its primary object and two companion objects");
    const rendered=[...renderer.objects.values()][0];
    assert.ok(rendered.entity.geometryArtifact);
    assert.equal(rendered.entity.geometryArtifact.family,'artifact-stone');
    const bytes=await artifactStore.get(rendered.entity.geometryArtifact.uri);
    assert.ok(bytes instanceof Uint8Array);
    assert.equal(bytes.byteLength,rendered.entity.geometryArtifact.byteLength);
    assert.equal(await sha256(bytes),rendered.entity.geometryArtifact.contentHash);
    assert.equal(rendered.mesh.userData.geometryFamily,'artifact-stone');
  }finally{
    bridge.destroy();
    await artifactStore.backend.close();
  }
});

test('Reality Lens bridge fails closed when durable browser storage is unavailable',()=>{
  const scope={location:{search:'?feature=reality-lens'},__TUMBO_REALITY_ASSEMBLY__:{
    getSnapshot:()=>({objects:[]}),getFeatureObject:()=>null
  },addEventListener(){},removeEventListener(){},setInterval(){return 0;},clearInterval(){}};
  assert.throws(()=>createUniversalRealityBridge({scope,artifactStore:null}),/IndexedDB is unavailable/);
});

function nativeBridgeFixture({listed=true}={}){
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const root=new THREE.Group();root.position.set(2,3,4);root.rotation.set(.1,.2,.3);
  const geometry=new THREE.BoxGeometry(1.42,1.42,1.42);
  const materials=[
    new THREE.MeshPhysicalMaterial({color:0x167c99,opacity:.81,transparent:true,depthWrite:false}),
    new THREE.MeshStandardMaterial({color:0x423688,opacity:.94,transparent:false,depthWrite:true}),
  ];
  const body=new THREE.Mesh(geometry,materials);body.name='academy/spatial-tab/cube';root.add(body);
  // A native neighbor may share these materials; the bridge owns neither mesh.
  const neighbor=new THREE.Mesh(geometry,materials[0]);neighbor.position.set(9,0,0);
  const feature={id:'academy',label:'Academy',description:'Knowledge object'};
  const featureObject={root,feature,shape:'cube'};
  const state={listed};
  const owner={getSnapshot:()=>({selectedId:'academy',objects:state.listed?[{id:'academy'}]:[]}),
    getFeatureObject:id=>id==='academy'?featureObject:null};
  const scope={location:{search:'?feature=reality-lens'},__TUMBO_REALITY_ASSEMBLY__:owner,
    addEventListener(){},removeEventListener(){},setInterval(){return 0;},clearInterval(){}};
  const renderer=createUniversalObjectRenderer({atlasSize:64,enableDisplacement:false});
  const bridge=createUniversalRealityBridge({scope,renderer,artifactStore,pollMs:100000});
  return {artifactStore,root,geometry,materials,body,neighbor,feature,featureObject,state,scope,renderer,bridge};
}

const materialState=material=>({opacity:material.opacity,transparent:material.transparent,
  depthWrite:material.depthWrite,color:material.color.getHex(),version:material.version});

for(const method of ['sync','setFeatureEntities'])test(`canonical bridge ${method} adds its artifacts without changing native bodies or shared materials`,async()=>{
  const f=nativeBridgeFixture({listed:method==='sync'});
  const before=f.materials.map(materialState),position=f.root.position.clone(),rotation=f.root.quaternion.toArray();
  let nativeDisposals=0;
  for(const resource of [f.geometry,...f.materials])resource.addEventListener('dispose',()=>nativeDisposals++);
  try{
    await f.bridge.sync();
    if(method==='setFeatureEntities'){
      const entities=await entitiesForFeature({feature:f.feature,featureId:'academy',projection:{entities:[]},
        selected:true,scope:f.scope,artifactStore:f.artifactStore});
      await f.bridge.setFeatureEntities('academy',entities);
    }
    assert.deepEqual(f.materials.map(materialState),before,'the existing spatial-tab material belongs to its native owner');
    assert.equal(f.body.parent,f.root);assert.equal(f.body.geometry,f.geometry);assert.equal(f.body.material,f.materials);
    assert.equal(f.neighbor.geometry,f.geometry);assert.equal(f.neighbor.material,f.materials[0]);
    assert.deepEqual(f.root.position,position);assert.deepEqual(f.root.quaternion.toArray(),rotation);
    const snapshot=f.bridge.getSnapshot();assert.equal(snapshot.featureCount,1);assert.equal(snapshot.universalObjectCount,3);
    assert.equal(snapshot.geometryPreparationError,null);
    assert.equal(f.root.getObjectByName('academy/universal-organism').children.length,3);
  }finally{f.bridge.destroy();}
  assert.deepEqual(f.materials.map(materialState),before);assert.equal(nativeDisposals,0);
  assert.deepEqual(f.root.children,[f.body]);assert.equal(f.renderer.objects.size,0);
  f.geometry.dispose();f.materials.forEach(material=>material.dispose());
});

for(const cleanup of ['destroy','remove from assembly'])test(`native material edits and replacement bodies survive bridge refresh and ${cleanup}`,async()=>{
  const f=nativeBridgeFixture();
  const replacementGeometry=new THREE.SphereGeometry(.725,12,8);
  const replacementMaterial=new THREE.MeshPhysicalMaterial({opacity:.73,transparent:true,depthWrite:true});
  const replacement=new THREE.Mesh(replacementGeometry,replacementMaterial);replacement.name='academy/spatial-tab/sphere';
  const replacementRoot=new THREE.Group();replacementRoot.position.set(-3,2,1);
  let nativeDisposals=0;
  for(const resource of [f.geometry,...f.materials,replacementGeometry,replacementMaterial])resource.addEventListener('dispose',()=>nativeDisposals++);
  try{
    await f.bridge.sync();
    f.materials[0].opacity=.46;f.materials[0].transparent=false;f.materials[0].depthWrite=true;
    f.materials[0].color.setHex(0xe78b27);f.materials[0].needsUpdate=true;
    const originalEdited=f.materials.map(materialState);
    f.root.remove(f.body);f.root.add(replacement);f.featureObject.shape='sphere';
    await f.bridge.sync();
    replacementRoot.add(replacement);f.featureObject.root=replacementRoot;
    await f.bridge.sync();
    replacementMaterial.opacity=.67;replacementMaterial.transparent=false;replacementMaterial.depthWrite=false;
    replacementMaterial.color.setHex(0x44cc88);replacementMaterial.needsUpdate=true;
    const replacementEdited=materialState(replacementMaterial);
    if(cleanup==='destroy')f.bridge.destroy();
    else{f.state.listed=false;await f.bridge.sync();}
    assert.deepEqual(f.materials.map(materialState),originalEdited,'closing must not restore stale pre-edit material values');
    assert.deepEqual(materialState(replacementMaterial),replacementEdited);
    assert.equal(replacement.geometry,replacementGeometry);assert.equal(replacement.material,replacementMaterial);
    assert.equal(replacement.parent,replacementRoot);assert.deepEqual(replacementRoot.children,[replacement]);
    assert.deepEqual(replacementRoot.position.toArray(),[-3,2,1]);assert.deepEqual(f.root.children,[]);
    assert.equal(f.body.geometry,f.geometry);assert.equal(f.neighbor.material,f.materials[0]);
    assert.equal(nativeDisposals,0);assert.equal(f.renderer.objects.size,0);
  }finally{f.bridge.destroy();f.geometry.dispose();f.materials.forEach(material=>material.dispose());replacementGeometry.dispose();replacementMaterial.dispose();}
});
