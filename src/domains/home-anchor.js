/** Canonical, parent-relative home anchors with persistence and CAS relocation. */
export const HOME_ANCHOR_SCHEMA = "matumbo.home-anchor/v1";
export const PLACEMENT_REPORT_SCHEMA = "matumbo.placement-report/v1";
const isRecord=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const point=(v,label)=>{if(!isRecord(v)||!["x","y","z"].every(k=>Number.isFinite(v[k])))throw new TypeError(label+" must contain finite x/y/z");return Object.freeze({x:v.x,y:v.y,z:v.z});};
const transform=(v={})=>Object.freeze({
  position:point(v.position,"local position"),
  rotation:point(v.rotation??{x:0,y:0,z:0},"local rotation"),
  scale:point(v.scale??{x:1,y:1,z:1},"local scale"),
});
const scaleMagnitude=s=>Math.max(Math.abs(s.x),Math.abs(s.y),Math.abs(s.z));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const freeze=v=>Object.freeze(v);

export function createHomeAnchor(record={},defaults={}) {
  if(!isRecord(record)||typeof record.id!=="string"||!record.id.trim())throw new TypeError("canonical object requires a stable id");
  const declared=record.homeAnchor??record.anchor??{};
  const local=declared.localTransform??declared.transform??{
    position:declared.position??record.localTransform?.position??record.position??defaults.position,
    rotation:declared.rotation??record.localTransform?.rotation??record.rotation??defaults.rotation,
    scale:declared.scale??record.localTransform?.scale??record.scale??defaults.scale,
  };
  const localTransform=transform(local);
  if([localTransform.scale.x,localTransform.scale.y,localTransform.scale.z].some(v=>v<=0))throw new TypeError("home anchor scale positive values required");
  const toleranceFraction=declared.toleranceFraction??defaults.tolerance??0.05;
  if(!Number.isFinite(toleranceFraction)||toleranceFraction<0)throw new TypeError("anchor tolerance must be finite and non-negative");
  const dmax=toleranceFraction*scaleMagnitude(localTransform.scale);
  const revision=declared.revision??declared.placementRevision??0;
  if(!Number.isSafeInteger(revision)||revision<0)throw new TypeError("placement revision must be a non-negative safe integer");
  const ownerId=declared.ownerId??record.ownerId??defaults.ownerId??null;
  if(ownerId!==null&&(typeof ownerId!=="string"||!ownerId.trim()))throw new TypeError("anchor ownerId must be a non-empty string");
  const rawMovePolicy=declared.movePolicy??record.movePolicy??"owner";
  const movePolicy=typeof rawMovePolicy==="string"?rawMovePolicy:rawMovePolicy?.mode;
  if(!["fixed","owner","delegated","system"].includes(movePolicy))throw new TypeError("unsupported home-anchor move policy");
  return freeze({
    schema:HOME_ANCHOR_SCHEMA,objectId:record.id,worldId:String(record.worldId??defaults.worldId??"world:canonical"),
    worldVersion:String(record.worldVersion??defaults.worldVersion??""),
    parentObjectId:declared.parentObjectId??record.parentObjectId??null,
    coordinateFrame:"parent-local",localTransform,
    position:localTransform.position,rotation:localTransform.rotation,scale:localTransform.scale,
    toleranceFraction,dmax,ownerId,movePolicy,
    returnDestination:declared.returnDestination??{kind:"parent-home",id:declared.parentObjectId??record.parentObjectId??null},
    revision,placementRevision:revision,source:declared.source??"canonical-record",
  });
}

function normalizeObserved(value, anchor = null) {
  if(!value)return null;
  if(value.localTransform)return {parentObjectId:value.parentObjectId??anchor?.parentObjectId??null,localTransform:transform(value.localTransform)};
  if(value.position)return {parentObjectId:value.parentObjectId??anchor?.parentObjectId??null,localTransform:transform(value)};
  if(["x","y","z"].every(key=>Number.isFinite(value[key]))) {
    return {parentObjectId:anchor?.parentObjectId??null,localTransform:transform({
      position:value,rotation:anchor?.localTransform?.rotation??{x:0,y:0,z:0},
      scale:anchor?.localTransform?.scale??{x:1,y:1,z:1},
    })};
  }
  return {parentObjectId:value.parentObjectId??anchor?.parentObjectId??null,localTransform:transform(value)};
}
function validAnchor(a) {
  return isRecord(a)&&a.schema===HOME_ANCHOR_SCHEMA&&typeof a.objectId==="string"&&
    isRecord(a.localTransform)&&Number.isFinite(a.dmax)&&Number.isSafeInteger(a.revision);
}
function differs(anchor,observed) {
  if(!observed)return true;
  if((anchor.parentObjectId??null)!==(observed.parentObjectId??null))return true;
  const a=anchor.localTransform,b=observed.localTransform;
  if(distance(a.position,b.position)>anchor.dmax)return true;
  const wrapAngle=value=>Math.atan2(Math.sin(value),Math.cos(value));
  const angleDelta=Math.hypot(wrapAngle(a.rotation.x-b.rotation.x),wrapAngle(a.rotation.y-b.rotation.y),wrapAngle(a.rotation.z-b.rotation.z));
  if(angleDelta>Math.max(anchor.toleranceFraction,0.001))return true;
  return ["x","y","z"].some(k=>Math.abs(a.scale[k]-b.scale[k])/a.scale[k]>Math.max(anchor.toleranceFraction,0.001));
}

export function reconcileHomeAnchors(records=[],observed=[],options={}) {
  if(!Array.isArray(records)||!Array.isArray(observed))throw new TypeError("records and observed poses must be arrays");
  const byId=new Map(observed.map(p=>[p?.id,p]));
  const anchors=[],missing=[],unanchored=[],drifted=[];
  for(const record of records){
    if(!record?.id){unanchored.push(null);continue;}
    let anchor;
    try{anchor=options.resolveAnchor?.(record)??createHomeAnchor(record,options.defaults);}
    catch{unanchored.push(record.id);continue;}
    anchors.push(anchor);
    const pose=normalizeObserved(byId.get(record.id),anchor);
    if(!pose){missing.push(anchor);continue;}
    if(differs(anchor,pose))drifted.push(freeze({objectId:record.id,anchor,observed:pose,distance:distance(anchor.localTransform.position,pose.localTransform.position)}));
  }
  const known=new Set(records.map(r=>r?.id));
  const unknown=observed.filter(p=>!known.has(p?.id)).map(p=>p?.id??null);
  return freeze({schema:PLACEMENT_REPORT_SCHEMA,anchors:freeze(anchors),missing:freeze(missing),unanchored:freeze(unanchored),
    drifted:freeze(drifted),unknown:freeze(unknown),clean:!missing.length&&!unanchored.length&&!drifted.length&&!unknown.length,canonicalRecordsMutated:false});
}
export function restoreHomeAnchors(report,applyTransform) {
  if(report?.schema!==PLACEMENT_REPORT_SCHEMA||typeof applyTransform!=="function")throw new TypeError("valid placement report and applyTransform callback are required");
  const corrections=[...report.missing,...report.drifted.map(x=>x.anchor)];
  for(const a of corrections)applyTransform(a.objectId,a);
  return freeze({restored:corrections.length,objectIds:freeze(corrections.map(a=>a.objectId)),canonicalRecordsMutated:false});
}

/** Owner-only permanent relocation with optimistic concurrency. */
export function compareAndSwapHomeAnchor(current,proposed,{expectedRevision,principalId}={}) {
  if(!validAnchor(current))throw new TypeError("valid current home anchor required");
  if(expectedRevision!==current.revision)throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
  if(!current.ownerId||principalId!==current.ownerId)throw new Error("HOME_ANCHOR_OWNER_REQUIRED");
  const nextTransform=transform(proposed.localTransform??proposed);
  if([nextTransform.scale.x,nextTransform.scale.y,nextTransform.scale.z].some(v=>v<=0))throw new TypeError("home anchor scale must be positive");
  return freeze({...current,parentObjectId:proposed.parentObjectId??current.parentObjectId,localTransform:nextTransform,
    position:nextTransform.position,rotation:nextTransform.rotation,scale:nextTransform.scale,
    dmax:current.toleranceFraction*scaleMagnitude(nextTransform.scale),revision:current.revision+1,placementRevision:current.revision+1,source:"owner-authorized-relocation"});
}

export function createHomeAnchorRegistry({worldId="world:canonical",worldVersion="",tolerance=0.05,ownerId=null,storage=globalThis.localStorage,storageKey="matumbo.home-anchor/v1"}={}) {
  const anchors=new Map();
  function persist(){
    if(!storage?.setItem)return;
    try{storage.setItem(storageKey,JSON.stringify([...anchors.values()]));}catch{}
  }
  function restorePersisted(){
    if(!storage?.getItem)return;
    try{
      const saved=JSON.parse(storage.getItem(storageKey)??"[]");
      if(!Array.isArray(saved))return;
      for(const a of saved)if(validAnchor(a)&&a.worldId===worldId&&a.worldVersion===String(worldVersion))anchors.set(a.objectId,freeze(a));
    }catch{}
  }
  restorePersisted();
  function seed(records,resolveTransform){
    if(!Array.isArray(records)||typeof resolveTransform!=="function")throw new TypeError("records and resolveTransform are required");
    for(const record of records){
      if(!record?.id||anchors.has(record.id))continue;
      let source=record;
      if(!record.homeAnchor&&!record.anchor){
        const observed=resolveTransform(record);
        if(!observed)continue;
        const observedTransform=observed.localTransform ?? (observed.position ? observed : {
          position:observed,rotation:record.rotation??{x:0,y:0,z:0},scale:record.scale??{x:1,y:1,z:1},
        });
        source={...record,homeAnchor:{localTransform:observedTransform,parentObjectId:observed.parentObjectId??record.parentObjectId??null,
          toleranceFraction:tolerance,ownerId:record.ownerId??ownerId,source:"persisted-initial-projection"}};
      }
      try{anchors.set(record.id,createHomeAnchor({...source,worldId,worldVersion},{worldId,worldVersion,tolerance,ownerId}));}catch{}
    }
    persist();return getAnchors();
  }
  function getAnchors(){return freeze([...anchors.values()]);}
  function reconcile(records,getObservedTransform){
    if(typeof getObservedTransform!=="function")throw new TypeError("getObservedTransform is required");
    const observed=[];
    for(const a of anchors.values()){const pose=getObservedTransform(a.objectId);if(pose)observed.push({id:a.objectId,...pose});}
    const byId=new Map([...anchors.values()].map(a=>[a.objectId,a]));
    const source=records.map(record=>{
      const a=byId.get(record?.id);
      if(!a)return record;
      return {...record,worldId:a.worldId,worldVersion:a.worldVersion,ownerId:a.ownerId,parentObjectId:a.parentObjectId,
        homeAnchor:{localTransform:a.localTransform,parentObjectId:a.parentObjectId,toleranceFraction:a.toleranceFraction,
          ownerId:a.ownerId,movePolicy:a.movePolicy,revision:a.revision,source:a.source}};
    });
    return reconcileHomeAnchors(source,observed);
  }
  function restore(report,applyTransform){return restoreHomeAnchors(report,applyTransform);}
  function relocate(objectId,proposed,options){
    const current=anchors.get(objectId);if(!current)throw new Error("HOME_ANCHOR_NOT_FOUND");
    const next=compareAndSwapHomeAnchor(current,proposed,options);anchors.set(objectId,next);persist();return next;
  }
  return Object.freeze({seed,getAnchors,reconcile,restore,relocate,get size(){return anchors.size;}});
}
