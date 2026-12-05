import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_DEFINITIONS } from '../src/render/feature-navigator.js';
import { FEATURE_REAL_FEEDS, resolveRealFeatureFeed, realFeatureFeedSeeds } from '../src/render/universal-feature-feeds.js';
import { entitiesForFeature } from '../src/render/universal-reality-bridge.js';
import { GeometryArtifactStore, MemoryGeometryArtifactBackend } from '../src/domains/geometry-artifact-store.js';
import { assertCanonicalUniversalEntity } from '../src/universal/universal-entity.js';

test('every existing feature declares an owner snapshot feed',()=>{
  for(const feature of FEATURE_DEFINITIONS)assert.ok(FEATURE_REAL_FEEDS[feature.id]?.length,feature.id);
});

test('asynchronous snapshot is awaited and only read APIs are called',async()=>{
  let reads=0;
  const scope={__TUMBO_ACADEMY__:{
    async getSnapshot(){reads++;return {status:'ready',records:[{id:'course-1',title:'Geometry'}]};},
    execute(){throw new Error('must never execute');},
  }};
  const feed=await resolveRealFeatureFeed('academy',scope);
  assert.equal(reads,1);assert.equal(feed.available,true);assert.equal(feed.snapshot.status,'ready');
  assert.equal(feed.sourceName,'__TUMBO_ACADEMY__');
});

test('failing owners fall back to a later registered owner without claiming availability',async()=>{
  const unavailable=await resolveRealFeatureFeed('academy',{__TUMBO_ACADEMY__:{getSnapshot(){throw new Error('starting');}}});
  assert.equal(unavailable.available,false);
  const fallback=await resolveRealFeatureFeed('asset-token',{
    __TUMBO_ASSET_TOKEN_LAUNCH__:{async getSnapshot(){throw new Error('offline');}},
    __TUMBO_TOKEN_BLOCK__:{status:'ready',supply:10},
  });
  assert.equal(fallback.sourceName,'__TUMBO_TOKEN_BLOCK__');assert.equal(fallback.snapshot.supply,10);
});

test('a hung async owner does not stall the bridge indefinitely',async()=>{
  const feed=await resolveRealFeatureFeed('academy',{__TUMBO_ACADEMY__:{getSnapshot:()=>new Promise(()=>{})}});
  assert.equal(feed.available,false);
});

test('raw credentials and unrelated private nested records are not copied to render seeds',()=>{
  const snapshot={status:'ready',revision:4,apiKey:'private-api-key',accessToken:'private-access-token',
    credentials:{secret:'private-secret'},records:[{id:'course-1',title:'Geometry',status:'active',apiKey:'private-record-key'}],
    privateNotes:[{id:'note',title:'private-note-title'}]};
  const seeds=realFeatureFeedSeeds({feature:{id:'academy',label:'Academy'},feed:{available:true,sourceName:'academy',snapshot},selected:true});
  assert.equal(seeds.length,2);assert.equal(seeds[1].title,'Geometry');assert.equal(seeds[0].metrics.revision,4);
  assert.doesNotMatch(JSON.stringify(seeds),/private-/);assert.equal(snapshot.credentials.secret,'private-secret');
});

test('live feature values go through the existing canonical geometry artifact boundary',async()=>{
  const artifactStore=new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
  const result=await entitiesForFeature({feature:{id:'academy',label:'Academy',description:'catalog fallback'},selected:true,
    projection:{entities:[{id:'academy-stale',label:'stale projection'}]},artifactStore,
    scope:{__TUMBO_ACADEMY__:{getSnapshot:()=>({status:'ready',summary:'Current local course',records:[{id:'course-1',title:'Geometry',revision:2}]})}}});
  assert.equal(result.length,2);
  assert.equal(result[0].information.event.summary,'Current local course');
  assert.equal(result[1].information.event.title,'Geometry');
  for(const record of result)await assertCanonicalUniversalEntity(record);
});
