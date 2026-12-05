import * as THREE from '../../vendor/three-r179.1/build/three.module.js';
import { createUniversalObjectRenderer, prepareUniversalEntityGeometry, ensureUniversalFamilyGenerators } from '../universal/universal-object-renderer.js';
import { GeometryArtifactStore } from '../domains/geometry-artifact-store.js';
import { IndexedDBGeometryArtifactBackend } from '../domains/geometry-artifact-indexeddb.js';
import { FEATURE_REAL_FEEDS, resolveRealFeatureFeed, realFeatureFeedSeeds } from './universal-feature-feeds.js';
export { FEATURE_REAL_FEEDS, resolveRealFeatureFeed } from './universal-feature-feeds.js';
import {
  assertCanonicalUniversalEntity,
  createCanonicalUniversalEntity,
  geometryFamilyForKind,
} from '../universal/universal-entity.js';

const BRIDGE_SOURCE='matumbo-universal-reality-bridge';
const ROUTE_FEATURE='reality-lens';
const SPECIAL_PRESERVE=new Set(['block-world']);
const MAX_VISIBLE_ENTITIES=3;
const ROOT_SCALE_BY_SHAPE=Object.freeze({
  phone:.48,
  square:.56,
  rectangle:.54,
  sphere:.62,
  cylinder:.58,
  cube:.56,
  wave:.54,
});

const KIND_HINTS=Object.freeze([
  ['slip',['slip','receipt']],
  ['contract',['contract','agreement','covenant']],
  ['contractor',['contract-party','contractor','participant','party']],
  ['person',['person','profile','avatar','identity']],
  ['pool',['pool','liquidity']],
  ['position',['position','stake']],
  ['proof',['proof','evidence','receipt','relic']],
  ['ledger',['ledger','journal']],
  ['room',['room','space']],
  ['message',['message','statement']],
  ['bot',['agent','bot','neural','assistant']],
  ['treasury',['treasury','vault']],
  ['market',['market','quote']],
  ['event',['event','match','game','sport']],
  ['token',['token','asset']],
  ['gateway',['gateway','route','projection']],
  ['media',['media','youtube','video','picture']],
]);

const FEATURE_PROJECTION_HINTS=Object.freeze({
  'contract-atelier':['contract','party','receipt','evidence','rule'],
  contracts:['contract','pool','position','market'],
  ledger:['ledger','proof','receipt','journal'],
  rooms:['room','message','person'],
  person:['person','profile','avatar','wardrobe'],
  agent:['agent','bot','proof'],
  'bot-plaza':['agent','bot','proof'],
  'neural-mesh':['neural','agent','bot'],
  'world-events':['event','evidence'],
  'sports-events':['sport','event','match'],
  'multi-sport-events':['sport','event','match'],
  'asset-market':['market','position','quote','asset'],
  'asset-token':['token','asset','allocation'],
  paycore:['ledger','journal','balance','receipt'],
  t402:['route','gateway','receipt'],
  'picture-matter':['picture','media','artifact'],
  youtube:['youtube','media','video'],
  gateway:['gateway','route','event'],
});

function clean(value,fallback=''){
  const text=value==null?'':String(value).trim();
  return text||fallback;
}

function array(value){
  return Array.isArray(value)?value:[];
}

function count(value){
  return Array.isArray(value)?value.length:0;
}

function scalar(value){
  if(value==null)return '';
  if(typeof value==='string'||typeof value==='number'||typeof value==='boolean')return value;
  return '';
}

function recordText(record){
  return [
    record?.id,
    record?.kind,
    record?.type,
    record?.source,
    record?.label,
    record?.title,
    record?.featureId,
    record?.group,
  ].filter(Boolean).join(' ').toLowerCase();
}

export function inferProjectionEntityKind(record={}){
  const text=recordText(record);
  for(const [kind,hints] of KIND_HINTS){
    if(hints.some(hint=>text.includes(hint)))return kind;
  }
  return 'generic';
}

function projectionEntities(projection){
  if(Array.isArray(projection?.entities))return projection.entities;
  if(projection?.entities&&typeof projection.entities==='object'){
    return Object.entries(projection.entities).map(([id,value])=>({id,...value}));
  }
  return [];
}

export function projectionEntitiesForFeature(featureId,projection){
  const hints=FEATURE_PROJECTION_HINTS[featureId]??[featureId];
  const normalized=hints.map(value=>String(value).toLowerCase());
  return projectionEntities(projection).filter(record=>{
    const text=recordText(record);
    return normalized.some(hint=>text.includes(hint));
  });
}

function projectionRecordEntity(record,featureId,index=0){
  const kind=inferProjectionEntityKind(record);
  const title=clean(record?.title??record?.label??record?.name??record?.id,kind+' '+(index+1));
  const summary=clean(record?.summary??record?.description??record?.boundary??record?.status,
    'Projected '+kind+' record from the shared Living Reality.');
  const metrics={};
  for(const [key,value] of Object.entries(record??{})){
    if(Object.keys(metrics).length>=3)break;
    if(['id','title','label','name','summary','description','kind','type','source','featureId'].includes(key))continue;
    const simple=scalar(value);
    if(simple!=='')metrics[key]=simple;
  }
  return {
    entityKey:'projection:'+featureId+':'+clean(record?.id,index),
    kind,title,summary,status:clean(record?.status,'observed'),metrics,
    relations:array(record?.relations).map(value=>typeof value==='string'?value:value?.id).filter(Boolean),
    provenance:[BRIDGE_SOURCE,clean(record?.source,'simfabric-projection')],
    content:[],
  };
}

function readContractRecords(owner){
  try{
    const listed=owner?.list?.();
    if(Array.isArray(listed))return listed;
  }catch{}
  try{
    const snapshot=owner?.snapshot?.()??owner?.getSnapshot?.();
    if(Array.isArray(snapshot?.contracts))return snapshot.contracts;
  }catch{}
  return [];
}

function selectedContractId(scope=globalThis){
  try{
    return scope?.__TUMBO_CONTRACT_ATELIER__?.getSnapshot?.()?.selectedId
      ?? scope?.__TUMBO_CONTRACT_FLOW__?.getSnapshot?.()?.selectedId
      ?? null;
  }catch{return null;}
}

export function contractEntitySeedsFromRecords(contracts=[],selectedId=null,{source='contract-ledger',namespace='contract'}={}){
  const list=array(contracts);
  const contract=(selectedId&&list.find(item=>String(item?.id)===String(selectedId)))??list.at(-1);
  if(!contract)return [];
  const rules=array(contract?.terms?.rules);
  const parties=array(contract?.parties).map(party=>typeof party==='string'?party:party?.id??party?.name).filter(Boolean);
  const approvals=array(contract?.approvals);
  const evidence=array(contract?.evidence);
  const receipts=array(contract?.receipts);
  const latestReceipt=receipts.at(-1)??null;
  const title=clean(contract?.title??contract?.label??contract?.id,'Living Contract');
  const contractKey=namespace+':'+contract.id;
  const contractEntity={
    entityKey:contractKey,kind:'contract',title,
    summary:rules.length+' conditions · '+approvals.length+'/'+Math.max(1,parties.length)+' approvals · '+receipts.length+' receipts',
    status:clean(contract?.status,'draft'),
    metrics:{conditions:rules.length,approvals:approvals.length+'/'+parties.length,evidence:evidence.length},
    relations:[...parties.map(party=>'party:'+party),...receipts.slice(-3).map(receipt=>'receipt:'+(receipt?.id??'local'))],
    actions:['inspect','expand','trace'],
    provenance:[BRIDGE_SOURCE,source,String(contract.id)],
    content:rules.slice(0,4).map((rule,index)=>({
      id:'rule-'+(rule?.id??index),label:rule?.label??'Condition '+(index+1),
      value:clean(rule?.state??rule?.when?.op??'condition'),priority:.78-index*.05,
      kind:'condition',action:'inspect',
    })),
  };
  const slipEntity={
    entityKey:contractKey+':slip',kind:'slip',title:'Covenant Slip',
    summary:latestReceipt?'Latest receipt, evidence ancestry and effects carried by this contract.':'Contract state slip awaiting its first local receipt.',
    status:latestReceipt?'attached':'pending',
    metrics:{receipts:receipts.length,evidence:latestReceipt?.evidenceIds?.length??evidence.length,effects:latestReceipt?.effects?.length??0},
    relations:[contractKey,...parties.slice(0,2).map(party=>'party:'+party)],
    actions:['inspect','trace'],provenance:[BRIDGE_SOURCE,source,'covenant-slip'],
    content:latestReceipt?.id?[{id:'receipt-id',label:'RECEIPT',value:String(latestReceipt.id),priority:.84,kind:'proof',action:'inspect'}]:[],
  };
  const contractorEntity={
    entityKey:contractKey+':contractor',kind:'contractor',
    title:parties.length?parties.join(' · '):'Contract Participants',
    summary:'Parties, approval state and obligations connected to the same living contract.',
    status:approvals.length>=parties.length&&parties.length?'approved':'active',
    metrics:{parties:parties.length,approved:approvals.length,obligations:rules.length},
    relations:[contractKey,contractKey+':slip'],actions:['inspect','trace'],
    provenance:[BRIDGE_SOURCE,source,'participants'],content:[],
  };
  return [contractEntity,slipEntity,contractorEntity];
}

function realContractEntitySeeds(scope,featureId){
  // The native workbench persists its approved/evaluated contracts in the
  // automation owner. The market lifecycle ledger is a different domain and
  // cannot stand in for the workbench's real receipt/evidence history.
  if(featureId==='contract-atelier'){
    const contracts=readContractRecords(scope?.__TUMBO_CONTRACT_AUTOMATION__);
    if(contracts.length){
      let selectedId=null;try{selectedId=scope?.__TUMBO_CONTRACT_WORKBENCH__?.getSnapshot?.()?.selectedId??null;}catch{}
      return contractEntitySeedsFromRecords(contracts,selectedId,{source:'contract-automation',namespace:'contract-automation'});
    }
  }
  return contractEntitySeedsFromRecords(readContractRecords(scope?.__TUMBO_CONTRACT_LEDGER__),selectedContractId(scope));
}

const canonicalIdentityByKey=new Map();
const canonicalArtifactByFamily=new WeakMap();

async function canonicalizeSeeds(seeds,artifactStore){
  ensureUniversalFamilyGenerators();
  let artifacts=canonicalArtifactByFamily.get(artifactStore);
  if(!artifacts){artifacts=new Map();canonicalArtifactByFamily.set(artifactStore,artifacts);}
  const records=[];
  for(const seed of seeds){
    const family=geometryFamilyForKind(seed.kind);
    let artifactPromise=artifacts.get(family);
    if(!artifactPromise){
      artifactPromise=artifactStore.createGeometryArtifact({
        generatorId:'matumbo.geometry.universal.'+family,
        generatorVersion:1,
        parameters:{sourceRevision:{value:1,unit:'count'}},
      });
      artifacts.set(family,artifactPromise);
      artifactPromise.catch(()=>{if(artifacts.get(family)===artifactPromise)artifacts.delete(family);});
    }
    const artifactRecord=await artifactPromise;
    const previousIdentity=canonicalIdentityByKey.get(seed.entityKey)??null;
    const record=await createCanonicalUniversalEntity(seed,artifactRecord,{identity:previousIdentity});
    canonicalIdentityByKey.set(seed.entityKey,record.identity);
    records.push(record);
  }
  return Object.freeze(records);
}

export async function entitiesForFeature({
  feature,featureId=feature?.id,projection=null,selected=false,scope=globalThis,artifactStore,feed,
}={}){
  if(!featureId)return Object.freeze([]);
  if(!artifactStore)throw new TypeError('canonical bridge requires a geometry artifact store');
  let seeds=[];
  if(featureId==='contract-atelier'||featureId==='contracts')seeds=realContractEntitySeeds(scope,featureId);
  if(!seeds.length){
    const live=feed??await resolveRealFeatureFeed(featureId,scope);
    seeds=realFeatureFeedSeeds({feature,featureId,feed:live,selected,limit:MAX_VISIBLE_ENTITIES,inferKind:inferProjectionEntityKind});
  }
  if(!seeds.length){
    seeds=projectionEntitiesForFeature(featureId,projection)
      .slice(0,selected?MAX_VISIBLE_ENTITIES:1)
      .map((record,index)=>projectionRecordEntity(record,featureId,index));
  }
  if(!seeds.length){
    const kind=inferEntityKindForFeature(featureId,feature);
    const base={
      entityKey:'assembly:'+featureId+':'+featureId,kind,
      title:clean(feature?.label??feature?.title,featureId),
      summary:clean(feature?.summary??feature?.description,'Living Reality object'),
      status:'observed',metrics:{},relations:['assembly:'+featureId],
      provenance:['ivlens-feature-catalog','feature:'+featureId],content:[],
    };
    seeds=[base];
    if(selected)seeds.push(...companionSeeds(base).slice(0,MAX_VISIBLE_ENTITIES-1));
  }
  return canonicalizeSeeds(seeds,artifactStore);
}

function inferEntityKindForFeature(featureId,feature){
  const kind=inferProjectionEntityKind({id:featureId,kind:feature?.kind,type:feature?.type,group:feature?.group});
  return kind==='generic'?({academy:'artifact',chess:'event','block-world':'artifact','reality-lens':'gateway'}[featureId]??'artifact'):kind;
}

function companionSeeds(primary){
  const prefix=primary.entityKey;
  const add=(suffix,kind,title,summary,metrics={})=>({
    entityKey:prefix+':'+suffix,kind,title,summary,status:'observed',
    metrics,relations:[prefix],provenance:['derived-companion',prefix],content:[],
  });
  if(primary.kind==='contract')return [
    add('slip','slip','Covenant Slip','Receipt, value, state, evidence and ancestry attached to this contract.',{receipts:0,evidence:0}),
    add('contractor','contractor','Contract Participants','Participant identity, role and permissions expressed as a living object.',{parties:0}),
  ];
  if(primary.kind==='person'||primary.kind==='room')return [
    add('message','message','Message / Statement','Local statement attached to this space.',{messages:0}),
    add('slip','slip','Consent Slip','Consent and provenance state belonging to the same object network.',{consent:'unavailable'}),
  ];
  if(primary.kind==='bot')return [
    add('slip','slip','Agent Action Slip','Bounded local proposal/receipt state for the agent.',{proposals:0,applied:0}),
    add('proof','proof','Evidence / Provenance','Visible ancestry for the current advisory projection.',{sources:0}),
  ];
  if(primary.kind==='event'||primary.kind==='market')return [
    add('position','position','Observed Position','A bounded local position/evidence view with no execution authority.',{confidence:'unavailable'}),
    add('proof','proof','Evidence','Evidence object linked to the event/market projection.',{sources:0}),
  ];
  return [
    add('slip','slip','State Slip','Portable semantic state attached to the object.',{revision:0}),
    add('proof','proof','Provenance','Evidence and ancestry linked to the object surface.',{sources:0}),
  ];
}

function preserveFeature(featureId){
  return SPECIAL_PRESERVE.has(featureId);
}

function softenLegacySurface(root,featureId,restore){
  if(!root||preserveFeature(featureId))return;
  root.traverse(child=>{
    if(!child?.material)return;
    const named=String(child.name??'');
    const isLegacy=named.startsWith(`${featureId}/spatial-tab/`);
    if(!isLegacy)return;
    const materials=Array.isArray(child.material)?child.material:[child.material];
    for(const material of materials){
      if(!material||restore.has(material))continue;
      restore.set(material,{
        transparent:material.transparent,
        opacity:material.opacity,
        depthWrite:material.depthWrite,
      });
      material.transparent=true;
      material.opacity=Math.min(.12,Number.isFinite(material.opacity)?material.opacity:1);
      material.depthWrite=false;
      material.needsUpdate=true;
    }
  });
}

function restoreLegacyMaterials(restore){
  for(const [material,state] of restore){
    if(!material)continue;
    material.transparent=state.transparent;
    material.opacity=state.opacity;
    material.depthWrite=state.depthWrite;
    material.needsUpdate=true;
  }
  restore.clear();
}

function layoutRendered(record){
  const items=record.rendered;
  const primaryScale=ROOT_SCALE_BY_SHAPE[record.featureObject?.shape]??.54;
  const placements=[
    {position:[0,.03,.18],scale:primaryScale},
    {position:[-.58,-.50,.30],scale:primaryScale*.42},
    {position:[.58,-.50,.30],scale:primaryScale*.42},
  ];
  items.forEach((rendered,index)=>{
    const placement=placements[index]??placements[0];
    rendered.mesh.position.fromArray(placement.position);
    rendered.mesh.scale.setScalar(placement.scale);
    rendered.mesh.rotation.set(index?-.08:.02,(index-1)*.18,index?-.04:0);
    rendered.mesh.renderOrder=24+index;
  });
}

function sameIds(rendered,entities){
  return rendered.length===entities.length&&rendered.every((item,index)=>item.entity.identity.objectId===entities[index]?.identity?.objectId);
}

async function syncRecord(record,entities,artifactStore){
  if(!Array.isArray(entities)||!entities.length)throw new TypeError("CANONICAL_BRIDGE_ENTITIES_REQUIRED");
  for(const entity of entities)await assertCanonicalUniversalEntity(entity);
  // The bridge boundary is canonical-only. No normalization, migration, or
  // inferred identity is permitted between its inputs and renderer preparation.
  const prepared=await Promise.all(entities.map(entity=>prepareUniversalEntityGeometry(entity,{artifactStore})));
  if(record.disposed)return;
  if(!sameIds(record.rendered,entities)){
    for(const rendered of record.rendered){
      rendered.mesh.removeFromParent();
      record.renderer.remove(rendered.entity.identity.objectId);
    }
    record.rendered=[];
    for(const item of prepared){
      const rendered=record.renderer.createPrepared(item);
      record.group.add(rendered.mesh);
      record.rendered.push(rendered);
    }
  }else{
    prepared.forEach(item=>record.renderer.upsertPrepared(item));
  }
  layoutRendered(record);
}

function createRecord(featureObject,featureId,renderer){
  const group=new THREE.Group();
  group.name=`${featureId}/universal-organism`;
  group.userData={source:BRIDGE_SOURCE,featureId,universal:true};
  featureObject.root.add(group);
  return {
    featureId,
    featureObject,
    group,
    renderer,
    rendered:[],
    restore:new Map(),
  };
}

export function createUniversalRealityBridge({
  scope=globalThis,
  documentRoot=globalThis.document,
  renderer=createUniversalObjectRenderer({
    atlasSize:256,
    topologyOptions:{seamAngle:Math.PI/7,curvatureThreshold:.02},
    enableDisplacement:true,
  }),
  artifactStore=null,
  artifactIndexedDB=globalThis.indexedDB,
  pollMs=900,
}={}){
  const records=new Map();
  const dataFeeds=new Map();
  const durableArtifactStore=artifactStore??new GeometryArtifactStore({backend:new IndexedDBGeometryArtifactBackend({indexedDB:artifactIndexedDB})});
  let timer=0;
  let syncPromise=null;
  let lastPreparationError=null;
  let destroyed=false;
  let projection=scope?.SIMFABRIC?.getProjection?.()??scope?.__SIMFABRIC_PROJECTION__??null;
  let lastSelected=null;

  function assembly(){
    return scope?.__TUMBO_REALITY_ASSEMBLY__??null;
  }

  function removeRecord(featureId){
    const record=records.get(featureId);
    if(!record)return;
    record.disposed=true;
    restoreLegacyMaterials(record.restore);
    for(const rendered of record.rendered){
      rendered.mesh.removeFromParent();
      renderer.remove(rendered.entity.identity.objectId);
    }
    record.group.removeFromParent();
    records.delete(featureId);
    dataFeeds.delete(featureId);
  }

  function sync(){
    if(destroyed)return Promise.resolve(false);
    if(syncPromise)return syncPromise;
    syncPromise=(async()=>{
    const owner=assembly();
    if(!owner?.getSnapshot||!owner?.getFeatureObject)return false;
    const snapshot=owner.getSnapshot();
    const selectedId=snapshot?.selectedId??snapshot?.objects?.find?.(item=>item?.selected)?.id??null;
    lastSelected=selectedId??lastSelected;
    const objects=array(snapshot?.objects);
    const liveIds=new Set();

    for(const object of objects){
      const featureId=clean(object?.id);
      if(!featureId||featureId==='reality-lens')continue;
      const featureObject=owner.getFeatureObject(featureId);
      if(!featureObject?.root||!featureObject?.feature)continue;
      liveIds.add(featureId);
      const feed=await resolveRealFeatureFeed(featureId,scope);
      if(destroyed)return false;
      dataFeeds.set(featureId,Object.freeze({registered:Object.hasOwn(FEATURE_REAL_FEEDS,featureId),available:feed.available,sourceName:feed.sourceName}));

      let record=records.get(featureId);
      if(!record){
        record=createRecord(featureObject,featureId,renderer);
        records.set(featureId,record);
      }else{
        record.featureObject=featureObject;
        if(record.group.parent!==featureObject.root)featureObject.root.add(record.group);
      }

      softenLegacySurface(featureObject.root,featureId,record.restore);
      if(preserveFeature(featureId)){
        record.group.visible=false;
        continue;
      }
      record.group.visible=true;
      const entities=await entitiesForFeature({
        feature:featureObject.feature,
        featureId,
        projection,
        selected:featureId===selectedId||featureId==='contract-atelier',
        scope,
        artifactStore:durableArtifactStore,
        feed,
      });
      await syncRecord(record,entities,durableArtifactStore);
    }

    if(destroyed)return false;
    for(const id of [...records.keys()])if(!liveIds.has(id))removeRecord(id);
    lastPreparationError=null;
    return true;
    })().catch(error=>{
      lastPreparationError=String(error?.message??error);
      throw error;
    }).finally(()=>{syncPromise=null;});
    return syncPromise;
  }

  async function setFeatureEntities(featureId,entities){
    const owner=assembly();
    const featureObject=owner?.getFeatureObject?.(featureId);
    if(!featureObject?.root||!Array.isArray(entities)||!entities.length)throw new TypeError("CANONICAL_BRIDGE_ENTITIES_REQUIRED");
    for(const entity of entities)await assertCanonicalUniversalEntity(entity);
    let record=records.get(featureId);
    if(!record){
      record=createRecord(featureObject,featureId,renderer);
      records.set(featureId,record);
    }
    softenLegacySurface(featureObject.root,featureId,record.restore);
    record.group.visible=!preserveFeature(featureId);
    await syncRecord(record,entities,durableArtifactStore);
    return true;
  }

  function onProjection(event){
    projection=event?.detail?.projection??event?.detail??scope?.SIMFABRIC?.getProjection?.()??projection;
    void sync().catch(()=>{});
  }

  scope?.addEventListener?.('simfabric:projection',onProjection);
  timer=scope?.setInterval?.(()=>{void sync().catch(()=>{});},pollMs)??0;
  void sync().catch(()=>{});

  const api=Object.freeze({
    source:BRIDGE_SOURCE,
    sync,
    setFeatureEntities,
    getSnapshot(){
      return Object.freeze({
        source:BRIDGE_SOURCE,
        route:new URLSearchParams(scope?.location?.search??'').get('feature'),
        selectedId:lastSelected,
        featureCount:records.size,
        universalObjectCount:[...records.values()].reduce((sum,record)=>sum+record.rendered.length,0),
        syncing:Boolean(syncPromise),
        realFeedRegisteredCount:[...dataFeeds.values()].filter(feed=>feed.registered).length,
        realFeedAvailableCount:[...dataFeeds.values()].filter(feed=>feed.available).length,
        dataFeeds:Object.freeze(Object.fromEntries(dataFeeds)),
        geometryPreparationError:lastPreparationError,
        geometryStorage:"indexeddb-content-addressed",
        preserved:Object.freeze([...records.keys()].filter(preserveFeature)),
        features:Object.freeze(Object.fromEntries([...records].map(([id,record])=>[
          id,
          Object.freeze({
            entityIds:Object.freeze(record.rendered.map(item=>item.entity.identity.objectId)),
            kinds:Object.freeze(record.rendered.map(item=>item.entity.identity.kind)),
            geometryFamilies:Object.freeze(record.rendered.map(item=>item.entity.geometryFamily)),
          }),
        ]))),
      });
    },
    destroy(){
      if(destroyed)return;
      destroyed=true;
      if(timer)scope?.clearInterval?.(timer);
      scope?.removeEventListener?.('simfabric:projection',onProjection);
      for(const id of [...records.keys()])removeRecord(id);
      renderer.dispose();
      if(scope?.__TUMBO_UNIVERSAL_OBJECTS__===api)delete scope.__TUMBO_UNIVERSAL_OBJECTS__;
    },
  });
  scope.__TUMBO_UNIVERSAL_OBJECTS__=api;
  return api;
}

function autoBoot(){
  if(typeof window==='undefined'||typeof document==='undefined')return;
  const params=new URLSearchParams(window.location.search);
  if(params.get('feature')!==ROUTE_FEATURE)return;
  let attempts=0;
  const tryMount=()=>{
    if(window.__TUMBO_UNIVERSAL_OBJECTS__)return;
    if(window.__TUMBO_REALITY_ASSEMBLY__){
      createUniversalRealityBridge({scope:window,documentRoot:document});
      return;
    }
    if(++attempts<160)window.setTimeout(tryMount,125);
  };
  tryMount();
}

autoBoot();
