import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createLivingRealityProjection} from '../src/core/demo-projection.js';
import {createPaycoreConsole} from '../src/render/paycore.js';
import {createT402Console} from '../src/render/t402.js';
import {createLiveGatewayConsole} from '../src/render/live-gateway.js';
import {createAssetMarketConsole} from '../src/render/asset-market.js';
import {fetchAssetMarketEvidence} from '../src/domains/asset-market.js';
import {resolveRealFeatureFeed,realFeatureFeedSeeds} from '../src/render/universal-feature-feeds.js';
import {entitiesForFeature} from '../src/render/universal-reality-bridge.js';
import {GeometryArtifactStore,MemoryGeometryArtifactBackend} from '../src/domains/geometry-artifact-store.js';
import {assertCanonicalUniversalEntity} from '../src/universal/universal-entity.js';
import {createOwnerDocument} from './ui-owner-dom.mjs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
function mountPoints(prefix){
  const doc=createOwnerDocument();
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)){
    if(!id.startsWith(prefix))continue;
    const node=doc.createElement('div');node.id=id;node.hidden=true;doc.body.append(node);
  }
  return doc;
}
const store=()=>new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
const sources=entity=>entity.information.provenance.map(item=>item.source);

for(const [id,globalName,prefix,create,select] of [
  ['paycore','__TUMBO_PAYCORE__','paycore-',createPaycoreConsole,owner=>owner.selectFlow(owner.getSnapshot().summary.flows[0].id,'test')],
  ['t402','__TUMBO_T402__','t402-',createT402Console,owner=>owner.selectRoute('route:demo','test')],
  ['gateway','__TUMBO_LIVE_GATEWAY__','live-gateway-',createLiveGatewayConsole,owner=>owner.selectInterpretation('gateway:interpretation:demo','test')],
])test(`${id} real owner keeps simulation/local-only provenance on primary and selected canonical objects`,async()=>{
  const projection=createLivingRealityProjection().world;
  const projectionBefore=JSON.stringify(projection);
  const owner=create({documentRoot:mountPoints(prefix),projection});
  try{
    select(owner);
    const ownerBefore=JSON.stringify(owner.getSnapshot());
    const result=await entitiesForFeature({feature:{id,label:id},selected:true,artifactStore:store(),scope:{[globalName]:owner}});
    assert.equal(result.length,2,'the real owner and its selected record are projected');
    for(const entity of result){
      await assertCanonicalUniversalEntity(entity);
      assert.equal(entity.information.event.status,'simulation');
      assert.equal(entity.information.event.metrics.simulation,true);
      assert.equal(entity.information.event.metrics.localOnly,true);
      assert.equal(entity.information.event.metrics.executable,false);
      assert.ok(sources(entity).includes('simulation'));
      assert.ok(sources(entity).includes('local-only'));
      assert.ok(sources(entity).includes(globalName));
      assert.ok(sources(entity).includes(owner.getSnapshot().source));
      assert.ok(!sources(entity).includes('real-data'));
      assert.equal(entity.liveState.freshness,'unavailable');
      for(const lens of Object.values(entity.information.evidence.sixLenses))assert.equal(lens.status,'unavailable');
    }
    assert.equal(JSON.stringify(owner.getSnapshot()),ownerBefore,'projection does not replay/select/change the owner');
    assert.equal(JSON.stringify(projection),projectionBefore,'shared source projection stays unchanged');
  }finally{owner.destroy?.();}
});

test('local-only and simulated records cannot promote their parent or turn absent status into live',()=>{
  const project=snapshot=>realFeatureFeedSeeds({featureId:'academy',selected:true,feed:{available:true,sourceName:'academy-owner',snapshot}});
  const local=project({localOnly:true,status:'ready',records:[{id:'record',status:'active',localOnly:false}]});
  assert.deepEqual(local.map(seed=>seed.status),['local-only','local-only']);
  assert.deepEqual(local.map(seed=>seed.metrics.sourceStatus),['ready','active']);
  assert.ok(local.every(seed=>seed.metrics.localOnly===true&&!Object.hasOwn(seed.metrics,'simulation')));
  const simulated=project({simulation:true,status:'live',records:[{id:'record',simulation:false,status:'live'}]});
  assert.ok(simulated.every(seed=>seed.status==='simulation'&&seed.metrics.simulation===true));
  const unspecified=project({records:[{id:'record'}]});
  assert.ok(unspecified.every(seed=>seed.status==='observed'&&!seed.provenance.includes('real-data')));
  assert.equal(unspecified[0].entityKey,'assembly:academy:live','existing identity keys remain stable');
});

test('actual provider price normalization stays attributed inside a local simulation and never becomes forecast confidence',async()=>{
  const observed='2026-12-04T12:00:00.000Z',retrieved='2026-12-04T12:01:00.000Z';
  let requests=0;
  const data=await fetchAssetMarketEvidence({now:()=>retrieved,fetchImpl:async()=>{
    requests++;
    return {ok:true,json:async()=>[{id:'bitcoin',symbol:'btc',name:'Bitcoin',current_price:12345,last_updated:observed}]};
  }});
  assert.equal(requests,1,'fixture uses the real provider adapter without an external call');
  const owner=createAssetMarketConsole({documentRoot:mountPoints('asset-market-'),data});
  const before=JSON.stringify(owner.getSnapshot());
  const feed=await resolveRealFeatureFeed('asset-market',{__TUMBO_ASSET_MARKET__:owner});
  const result=await entitiesForFeature({feature:{id:'asset-market',label:'Asset Market'},selected:true,feed,artifactStore:store()});
  assert.equal(result.length,2);
  const [primary,quote]=result;
  assert.equal(primary.information.event.status,'simulation');
  assert.ok(!sources(primary).includes('provider-observation'),'containing a price does not make the owner itself a provider');
  assert.equal(quote.information.event.status,'simulation');
  assert.equal(quote.information.event.metrics.localOnly,true);
  assert.equal(quote.information.event.metrics.currentPrice,12345);
  assert.equal(quote.information.event.metrics.currency,'usd');
  assert.equal(quote.information.event.metrics.providerId,'coingecko-coins-markets');
  assert.equal(quote.information.event.metrics.observedAt,observed);
  assert.equal(quote.information.event.metrics.retrievedAt,retrieved);
  assert.equal(quote.information.event.metrics.truthClaim,false);
  assert.ok(sources(quote).includes('provider-observation'));
  assert.ok(sources(quote).includes('provider:coingecko-coins-markets'));
  assert.ok(sources(quote).includes('provider-source:https://api.coingecko.com/api/v3/coins/markets'));
  assert.equal(Object.hasOwn(quote.information.event.metrics,'confidence'),false);
  assert.equal(Object.hasOwn(quote.information.event.metrics,'uncertainty'),false);
  assert.equal(quote.liveState.freshness,'unavailable');
  assert.deepEqual(quote.information.forecastHistory.receipts,[]);
  for(const entity of result)await assertCanonicalUniversalEntity(entity);
  assert.equal(JSON.stringify(owner.getSnapshot()),before);
});

test('provider attribution excludes credentials and does not invent provider observation time',()=>{
  const snapshot={externalSource:true,providerId:'public-provider',sourceUrl:'https://api.example.test/quotes?api_key=private-key#private-fragment',
    sourceObservedAt:'2026-12-04T12:00:00.000Z',observedAtStatus:'unavailable',retrievedAt:'2026-12-04T12:00:00.000Z',
    records:[{id:'manual-record',currentPrice:7,confidence:1}],currentPrice:12,confidence:1};
  const seeds=realFeatureFeedSeeds({featureId:'asset-market',selected:true,feed:{available:true,sourceName:'owner',snapshot}});
  assert.doesNotMatch(JSON.stringify(seeds),/private-|confidence/);
  assert.equal(Object.hasOwn(seeds[0].metrics,'observedAt'),false);
  assert.equal(seeds[0].metrics.retrievedAt,snapshot.retrievedAt);
  assert.ok(!seeds[1].provenance.includes('provider-observation'),'a parent attribution does not fabricate attribution for a manual record');
  assert.equal(Object.hasOwn(seeds[1].metrics,'currentPrice'),false);
});
