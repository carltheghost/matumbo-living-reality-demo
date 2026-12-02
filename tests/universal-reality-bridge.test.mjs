import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { indexedDB } from 'fake-indexeddb';
import { createUniversalRealityBridge } from '../src/render/universal-reality-bridge.js';
import { GeometryArtifactStore } from '../src/domains/geometry-artifact-store.js';
import { IndexedDBGeometryArtifactBackend } from '../src/domains/geometry-artifact-indexeddb.js';
import { sha256 } from '../src/domains/living-object-integrity.js';
import {
  contractEntitiesFromRecords,
  entitiesForFeature,
  inferProjectionEntityKind,
  projectionEntitiesForFeature,
} from '../src/render/universal-reality-bridge.js';
import { createUniversalObjectRenderer } from '../src/universal/universal-object-renderer.js';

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
  const entities=contractEntitiesFromRecords([contract],'c-1');
  assert.deepEqual(entities.map(entity=>entity.kind),['contract','slip','contractor']);
  assert.equal(entities[0].title,'Build the bridge');
  assert.equal(entities[1].title,'Covenant Slip');
  assert.equal(entities[1].metrics.evidence,1);
  assert.equal(entities[2].metrics.parties,2);
  assert.ok(entities[0].content.some(block=>block.id==='rule-r1'));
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

test('all fallback feature objects still receive a universal entity',()=>{
  const entities=entitiesForFeature({
    feature:{id:'academy',label:'Academy',description:'Knowledge object'},
    featureId:'academy',
    projection:{entities:[]},
    selected:false,
    scope:{},
  });
  assert.equal(entities.length,1);
  assert.equal(entities[0].id,'assembly:academy:academy');
  assert.ok(entities[0].geometryFamily);
});

test('selected features can expand into multiple object-native companions',()=>{
  const entities=entitiesForFeature({
    feature:{id:'agent',label:'Agent',description:'Bounded assistant'},
    featureId:'agent',
    projection:{entities:[]},
    selected:true,
    scope:{},
  });
  assert.deepEqual(entities.map(entity=>entity.kind),['bot','slip','proof']);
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
  const mainIndex=html.indexOf('./src/main.js?v=20260924-aspectus1');
  const bridgeIndex=html.indexOf('./src/render/universal-reality-bridge.js?v=20260924-universal-live1');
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
});

test('Block World remains preserved by the universal bridge',async()=>{
  const bridge=await readFile(new URL('../src/render/universal-reality-bridge.js',import.meta.url),'utf8');
  assert.match(bridge,/SPECIAL_PRESERVE=new Set\(\['block-world'\]\)/);
  assert.match(bridge,/if\(preserveFeature\(featureId\)\)/);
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
