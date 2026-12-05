import test from 'node:test';
import assert from 'node:assert/strict';
import {createContractAutomation} from '../src/domains/contract-automation.js';
import {entitiesForFeature,contractEntitySeedsFromRecords} from '../src/render/universal-reality-bridge.js';
import {resolveRealFeatureFeed} from '../src/render/universal-feature-feeds.js';
import {GeometryArtifactStore,MemoryGeometryArtifactBackend} from '../src/domains/geometry-artifact-store.js';
import {assertCanonicalUniversalEntity} from '../src/universal/universal-entity.js';

const now=()=>Date.parse('2026-12-04T12:00:00Z');
const store=()=>new GeometryArtifactStore({backend:new MemoryGeometryArtifactBackend()});
test('the persisted native workbench contract and receipt become canonical Contract, Slip and Contractor after reload',async()=>{
  const data=new Map(),storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
  const owner=createContractAutomation({now,storage});
  const created=owner.create({templateId:'service',title:'Real persisted delivery acceptance'});
  for(const actor of created.parties)owner.approve(created.id,{actor});
  owner.observe({id:'local-acceptance',contractId:created.id,source:'accepted',value:true,observedAt:now()});
  const completed=owner.get(created.id);assert.equal(completed.status,'completed');assert.equal(completed.receipts.length,1);
  // A newer draft exists, but the native workbench selected the completed
  // contract. A catalog/manual console or market ledger cannot replace it.
  owner.create({templateId:'service',title:'Unselected later draft'});
  const restored=createContractAutomation({now,storage});
  const scope={__TUMBO_CONTRACT_AUTOMATION__:restored,
    __TUMBO_CONTRACT_WORKBENCH__:{getSnapshot:()=>({selectedId:created.id})},
    __TUMBO_CONTRACT_ATELIER__:{getSnapshot:()=>({selectedId:'manual',atelier:{contracts:[]}})},
    __TUMBO_CONTRACT_LEDGER__:{list:()=>[{id:'market',title:'Other market owner',status:'active',parties:[]}]} };
  const before=JSON.stringify(restored.snapshot()),feed=await resolveRealFeatureFeed('contract-atelier',scope);
  assert.equal(feed.sourceName,'__TUMBO_CONTRACT_AUTOMATION__');
  const records=await entitiesForFeature({feature:{id:'contract-atelier',label:'Contract Atelier'},scope,selected:true,artifactStore:store(),feed});
  assert.deepEqual(records.map(record=>record.identity.kind),['contract','slip','contractor']);
  assert.equal(records[0].information.event.title,completed.title);
  assert.ok(records[0].information.provenance.some(item=>item.source===created.id));
  assert.ok(records.every(record=>record.information.provenance.some(item=>item.source==='contract-automation')));
  assert.ok(JSON.stringify(records[1].information).includes(completed.receipts[0].id));
  for(const record of records)await assertCanonicalUniversalEntity(record);
  assert.equal(JSON.stringify(restored.snapshot()),before,'renderer reads must not execute, mutate or duplicate receipts');
  assert.deepEqual(restored.get(created.id),completed);
});

test('Prediction Place retains its market ledger and an empty workbench preserves the prior Atelier fallback',async()=>{
  const ledger={id:'same-id',title:'Existing market ledger',status:'active',parties:['owner','reviewer']};
  const automation={...ledger,title:'Separate automation owner'};
  const scope={__TUMBO_CONTRACT_LEDGER__:{list:()=>[ledger]},__TUMBO_CONTRACT_AUTOMATION__:{list:()=>[automation]}};
  const markets=await entitiesForFeature({feature:{id:'contracts',label:'Prediction Place'},scope,artifactStore:store()});
  assert.equal(markets[0].information.event.title,ledger.title);
  assert.ok(markets[0].information.provenance.some(item=>item.source==='contract-ledger'));
  const automatic=contractEntitySeedsFromRecords([automation],null,{source:'contract-automation',namespace:'contract-automation'});
  assert.notEqual(automatic[0].entityKey,contractEntitySeedsFromRecords([ledger])[0].entityKey,'separate authorities cannot alias their canonical identities');
  scope.__TUMBO_CONTRACT_AUTOMATION__={list:()=>[]};
  const fallback=await entitiesForFeature({feature:{id:'contract-atelier',label:'Contract Atelier'},scope,artifactStore:store()});
  assert.equal(fallback[0].information.event.title,ledger.title);
});
