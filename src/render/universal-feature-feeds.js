/** Read-only projections from the existing feature owners. No new provider or execution authority. */
const FEATURE_REAL_FEEDS=Object.freeze({
  'reality-lens':['__TUMBO_REALITY_ASSEMBLY__'],
  person:['__TUMBO_PERSON_STUDIO__'],
  rooms:['__TUMBO_ROOM_SPACES__'],
  'block-world':['__TUMBO_BLOCK_WORLD__'],
  'runtime-sync':['__TUMBO_BLOCK_WORLD_RUNTIME_SYNC__'],
  migration:['__TUMBO_BLOCK_MIGRATION__'],
  'asset-token':['__TUMBO_ASSET_TOKEN_LAUNCH__','__TUMBO_TOKEN_BLOCK__'],
  'asset-market':['__TUMBO_ASSET_MARKET__'],
  'launch-distribution':['__TUMBO_DISTRIBUTION_EXPLORER__','__TUMBO_LAUNCH_CONSOLE__'],
  'social-explorer':['__TUMBO_SOCIAL_EXPLORER__'],
  'social-mirror':['__TUMBO_SOCIAL_MIRROR__'],
  youtube:['__TUMBO_YOUTUBE_SURFACE__'],
  paycore:['__TUMBO_PAYCORE__'],
  contracts:['__TUMBO_CONTRACTS_MARKETS__','__TUMBO_CONTRACT_LEDGER__'],
  'contract-atelier':['__TUMBO_CONTRACT_AUTOMATION__','__TUMBO_CONTRACT_ATELIER__','__TUMBO_CONTRACT_LEDGER__'],
  ledger:['__TUMBO_LEDGER_PROOF__','__TUMBO_CONTRACT_LEDGER__'],
  t402:['__TUMBO_T402__'],
  agent:['__TUMBO_MUSE_AGENT__','__TUMBO_LUNA__','__TUMBO_BOT_PLAZA__.console'],
  'neural-mesh':['__TUMBO_NEURAL_MESH__'],
  'muse-agent':['__TUMBO_MUSE_AGENT__'],
  'bot-plaza':['__TUMBO_BOT_PLAZA__.console','__TUMBO_BOT_PLAZA__.runtime'],
  'luna-companion':['__TUMBO_LUNA__'],
  'picture-matter':['__TUMBO_PICTURE_MATTER__'],
  'nft-atelier':['__TUMBO_NFT_ATELIER__'],
  'wardrobe-atelier':['__TUMBO_WARDROBE__'],
  'white-paper':['__TUMBO_WHITE_PAPER__'],
  'gesture-lens':['__TUMBO_GESTURE_LENS__','__TUMBO_GESTURE_INPUT__'],
  gateway:['__TUMBO_LIVE_GATEWAY__','__TUMBO_GATEWAY_TENTACLES__'],
  'world-events':['__TUMBO_WORLD_EVENTS__','__TUMBO_WORLD_EVIDENCE__'],
  'sports-events':['__TUMBO_SPORTS_EVENTS__'],
  'multi-sport-events':['__TUMBO_MULTI_SPORT_EVENTS__'],
  arena:['__TUMBO_ARENA_GAMES__'],
  chess:['__TUMBO_CHESS_ARENA__'],
  'web-ai':['__TUMBO_WEB_AI__'],
  academy:['__TUMBO_ACADEMY__'],
  projections:['__TUMBO_DEVICE_PROJECTION__','__TUMBO_PROJECTION_SESSION__'],
  'shared-session':['__TUMBO_PROJECTION_SESSION__'],
  'provider-adapters':['__TUMBO_PROTOCOL_EVIDENCE__','__TUMBO_LIVE_STATUS_BATCH__'],
  'xr-host':['__TUMBO_HAND_LENS__','__TUMBO_DEVICE_PROJECTION__'],
  'original-seal':['__MATUMBO_ORIGINAL_SEAL_STATUS__'],
});
export { FEATURE_REAL_FEEDS };

const text=(value,fallback='')=>typeof value==='string'&&value.trim()?value.trim().slice(0,240):fallback;
const RECORD_KEYS=Object.freeze(['selectedRecord','selected','current','records','items','contracts','pools','positions','rooms','events','allocations','profiles','modes','entries','results','evidence','receipts']);
const COUNT_KEYS=Object.freeze(['records','items','contracts','pools','positions','rooms','events','allocations','profiles','entries','results','evidence','receipts','messages','agents','objects']);
const METRIC_KEYS=Object.freeze(['count','total','revision','sequence','tick','score','round','level','progress','activeCount','completedCount','pendingCount','balance','supply']);

async function snapshotOf(source){
  if(!source||typeof source!=='object')return null;
  let hasReader=false;
  for(const name of ['getSnapshot','snapshot','getState','list']){
    if(typeof source[name]!=='function')continue;
    hasReader=true;
    try{
      const result=source[name]();
      // Renderer synchronization must remain bounded even when one owner is
      // still starting or rejects its asynchronous snapshot.
      let timer;
      const value=result&&typeof result.then==='function'
        ?await Promise.race([Promise.resolve(result).catch(()=>null),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),500);})]).finally(()=>clearTimeout(timer))
        :result;
      if(value!==null&&value!==undefined)return value;
    }catch{/* Another read API or catalog projection remains available. */}
  }
  // Some owners intentionally publish an immutable snapshot instead of an API.
  return hasReader?null:source;
}

export async function resolveRealFeatureFeed(featureId,scope=globalThis){
  for(const path of FEATURE_REAL_FEEDS[featureId]??[]){
    let source;
    try{source=path.split('.').reduce((value,key)=>value?.[key],scope);}catch{continue;}
    if(!source)continue;
    const snapshot=await snapshotOf(source);
    if(snapshot!==null&&snapshot!==undefined)return Object.freeze({available:true,sourceName:path,snapshot});
  }
  return Object.freeze({available:false,sourceName:null,snapshot:null});
}

function metricsOf(snapshot){
  if(Array.isArray(snapshot))return {records:snapshot.length};
  if(!snapshot||typeof snapshot!=='object')return {};
  const metrics={};
  for(const key of METRIC_KEYS){
    if(typeof snapshot[key]==='number'&&Number.isFinite(snapshot[key]))metrics[key]=snapshot[key];
    if(Object.keys(metrics).length===3)return metrics;
  }
  for(const key of COUNT_KEYS){
    if(Array.isArray(snapshot[key]))metrics[key]=snapshot[key].length;
    if(Object.keys(metrics).length===3)return metrics;
  }
  return metrics;
}

function feedBoundary(snapshot,parent=null){
  const values=[snapshot,parent].filter(value=>value&&typeof value==='object');
  const metrics=metricsOf(snapshot),provenance=[];
  // A selected record cannot remove its owner's simulation/local boundary.
  // Omitted flags stay unknown; the presence of a read API is not live data.
  for(const key of ['simulation','localOnly']){
    if(values.some(value=>value[key]===true))metrics[key]=true;
    else if(values.some(value=>value[key]===false))metrics[key]=false;
  }
  for(const key of ['truthClaim','executable']){
    if(values.some(value=>value[key]===false))metrics[key]=false;
  }
  const sourceStatus=text(snapshot?.status??snapshot?.state,text(parent?.status??parent?.state));
  const status=metrics.simulation===true?'simulation':metrics.localOnly===true?'local-only':sourceStatus||'observed';
  if(sourceStatus&&sourceStatus!==status)metrics.sourceStatus=sourceStatus;
  if(metrics.simulation===true)provenance.push('simulation');
  if(metrics.localOnly===true)provenance.push('local-only');
  for(const value of values){
    const source=text(value.source);if(source&&!provenance.includes(source))provenance.push(source);
  }
  // Only the record that explicitly attributes an external observation gets
  // these fields. A local owner may contain such a quote without becoming a
  // provider, verified outcome, or model confidence score itself.
  const provider=text(snapshot?.providerId,text(snapshot?.provider));
  if(snapshot?.externalSource===true&&provider){
    provenance.push('provider-observation','provider:'+provider);
    metrics.providerId=provider;
    if(typeof snapshot.currentPrice==='number'&&Number.isFinite(snapshot.currentPrice)&&snapshot.currentPrice>=0){
      metrics.currentPrice=snapshot.currentPrice;
      const currency=text(snapshot.currency);if(currency)metrics.currency=currency;
    }
    const observed=text(snapshot.sourceObservedAt??snapshot.observedAt);
    const observedStatus=text(snapshot.observedAtStatus);
    if(observedStatus)metrics.observedAtStatus=observedStatus;
    if(observed&&observedStatus!=='unavailable'&&Number.isFinite(Date.parse(observed)))metrics.observedAt=observed;
    const retrieved=text(snapshot.retrievedAt);
    if(retrieved&&Number.isFinite(Date.parse(retrieved)))metrics.retrievedAt=retrieved;
    try{
      const url=new URL(snapshot.sourceUrl);
      if(url.protocol==='https:'&&!url.username&&!url.password){
        // Endpoint attribution is enough here. Never project query tokens.
        url.search='';url.hash='';provenance.push('provider-source:'+url.href);
      }
    }catch{/* Missing public attribution stays missing. */}
  }
  return {status,metrics,provenance};
}

function summaryOf(snapshot,fallback){
  if(typeof snapshot==='string')return text(snapshot,fallback);
  for(const key of ['summary','description','message','boundary','status','state']){
    const value=text(snapshot?.[key]);if(value)return value;
  }
  return fallback;
}

function recordsOf(snapshot,limit){
  const rows=[],seen=new Set();
  const add=value=>{
    if(rows.length>=limit||!value||typeof value!=='object'||Array.isArray(value))return;
    const identity=text(value.id??value.key??value.title??value.label);
    if(!identity||seen.has(identity))return;
    seen.add(identity);rows.push(value);
  };
  if(Array.isArray(snapshot))for(const row of snapshot)add(row);
  else for(const key of RECORD_KEYS){
    const value=snapshot?.[key];
    if(Array.isArray(value))for(const row of value)add(row);else add(value);
    if(rows.length>=limit)break;
  }
  return rows;
}

export function realFeatureFeedSeeds({feature,featureId=feature?.id,feed,selected=false,limit=3,inferKind=()=> 'artifact'}={}){
  if(!featureId||!feed?.available)return [];
  const title=text(feature?.label??feature?.title,featureId);
  const kind=inferKind({id:featureId,kind:feature?.kind,type:feature?.type,group:feature?.group});
  const boundary=feedBoundary(feed.snapshot);
  const ownerProvenance=['matumbo-universal-reality-bridge','owner-snapshot',feed.sourceName];
  const primary={entityKey:'assembly:'+featureId+':live',kind:kind==='generic'?'artifact':kind,
    title,summary:summaryOf(feed.snapshot,text(feature?.summary??feature?.description,'Local feature state')),
    status:boundary.status,metrics:boundary.metrics,
    relations:['assembly:'+featureId],provenance:[...ownerProvenance,...boundary.provenance],content:[]};
  const result=[primary];
  if(selected)for(const record of recordsOf(feed.snapshot,Math.max(0,limit-1))){
    const recordId=text(record.id??record.key??record.title??record.label);
    const inferred=inferKind(record);
    const recordBoundary=feedBoundary(record,feed.snapshot);
    result.push({entityKey:'assembly:'+featureId+':live:'+recordId,kind:inferred==='generic'?primary.kind:inferred,
      title:text(record.title??record.label??record.name,recordId),summary:summaryOf(record,'Local record from '+feed.sourceName),
      status:recordBoundary.status,metrics:recordBoundary.metrics,relations:[primary.entityKey],
      provenance:[...new Set([...ownerProvenance,...recordBoundary.provenance,recordId])],content:[]});
  }
  // Only allowlisted presentation fields cross into canonical materialization.
  // Raw provider objects, credentials and complete private records stay owned
  // by their source runtime and never become geometry artifacts or telemetry.
  return result;
}
