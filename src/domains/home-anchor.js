/** Canonical parent-relative home anchors. Observed renderer poses are never authority. */
export const HOME_ANCHOR_SCHEMA = "matumbo.home-anchor/v1";
export const PLACEMENT_REPORT_SCHEMA = "matumbo.placement-report/v1";
export const ANCHOR_PROVENANCE = Object.freeze({
  AUTHORED: "authored-canonical",
  OWNER_APPROVED: "owner-approved",
  OBSERVED: "temporary-observed-fallback",
  MISSING: "missing-anchor",
});
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const freeze = value => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (isRecord(value)) return Object.freeze(Object.fromEntries(Object.entries(value).map(([key,item])=>[key,freeze(item)])));
  return value;
};
const point = (value,label) => {
  if (!isRecord(value) || !["x","y","z"].every(key=>Number.isFinite(value[key]))) throw new TypeError(label+" must contain finite x/y/z");
  return freeze({x:value.x,y:value.y,z:value.z});
};
const normalizeTransform = value => freeze({
  position:point(value?.position,"local position"),
  rotation:point(value?.rotation??{x:0,y:0,z:0},"local rotation"),
  scale:point(value?.scale??{x:1,y:1,z:1},"local scale"),
});
const scaleMagnitude = scale => Math.max(Math.abs(scale.x),Math.abs(scale.y),Math.abs(scale.z));
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const angleDistance = (a,b) => {
  const wrap=value=>Math.atan2(Math.sin(value),Math.cos(value));
  return Math.hypot(wrap(a.x-b.x),wrap(a.y-b.y),wrap(a.z-b.z));
};
const stableKey = (worldId,worldVersion,objectId) => [worldId,worldVersion,objectId].map(encodeURIComponent).join("/");

export function createHomeAnchor(record={},defaults={}) {
  if (!isRecord(record) || typeof record.id!=="string" || !record.id.trim()) throw new TypeError("canonical object requires a stable id");
  const declared = record.homeAnchor ?? record.anchor ?? null;
  if (!isRecord(declared) || !declared.localTransform) throw new Error("HOME_ANCHOR_NOT_AUTHORED");
  const provenance = declared.provenance ?? (declared.source === "owner-approved" ? ANCHOR_PROVENANCE.OWNER_APPROVED : (declared.source === undefined || declared.source === "canonical-record") ? ANCHOR_PROVENANCE.AUTHORED : declared.source);
  if (![ANCHOR_PROVENANCE.AUTHORED,ANCHOR_PROVENANCE.OWNER_APPROVED].includes(provenance)) {
    throw new Error("HOME_ANCHOR_PROVENANCE_NOT_AUTHORITATIVE");
  }
  const localTransform = normalizeTransform(declared.localTransform);
  if ([localTransform.scale.x,localTransform.scale.y,localTransform.scale.z].some(value=>value<=0)) throw new TypeError("home anchor scale must be positive");
  const toleranceFraction = declared.toleranceFraction ?? defaults.tolerance ?? 0.05;
  if (!Number.isFinite(toleranceFraction) || toleranceFraction<0 || toleranceFraction>1) throw new TypeError("anchor tolerance must be between zero and one");
  const revision = declared.revision ?? declared.placementRevision ?? 0;
  if (!Number.isSafeInteger(revision) || revision<0) throw new TypeError("placement revision must be a non-negative safe integer");
  const worldId=String(record.worldId??defaults.worldId??"world:canonical");
  const worldVersion=String(record.worldVersion??defaults.worldVersion??"");
  const anchorId=declared.anchorId??record.anchorId??("home:"+worldId+":"+record.id);
  if(typeof anchorId!=="string"||!anchorId.trim())throw new TypeError("home anchor requires a stable anchorId");
  const ownerId = declared.ownerId ?? record.ownerId ?? defaults.ownerId ?? null;
  if (typeof ownerId!=="string" || !ownerId.trim()) throw new TypeError("canonical home anchor requires ownerId");
  const movePolicyRaw = declared.movePolicy ?? record.movePolicy ?? "owner";
  const movePolicy = typeof movePolicyRaw==="string" ? movePolicyRaw : movePolicyRaw?.mode;
  if (!["fixed","owner","system-recovery","delegated"].includes(movePolicy)) throw new TypeError("unsupported home-anchor move policy");
  const recoveryPolicy=declared.recoveryPolicy??"manual";
  if(!["manual","system-recovery"].includes(recoveryPolicy))throw new TypeError("unsupported home-anchor recovery policy");
  return freeze({
    schema:HOME_ANCHOR_SCHEMA,anchorId,objectId:record.id,worldId,worldVersion,
    parentObjectId:declared.parentObjectId??record.parentObjectId??null,
    coordinateFrame:"parent-local",localTransform,position:localTransform.position,rotation:localTransform.rotation,scale:localTransform.scale,
    toleranceFraction,dmax:toleranceFraction*scaleMagnitude(localTransform.scale),ownerId,movePolicy,recoveryPolicy,
    returnDestination:declared.returnDestination??{kind:"parent-home",id:declared.parentObjectId??record.parentObjectId??null},
    revision,placementRevision:revision,provenance,source:provenance,
  });
}
function normalizeObserved(value,anchor=null) {
  if (!value) return null;
  const localTransform = value.localTransform ?? (value.position ? value : {position:value,rotation:anchor?.rotation??{x:0,y:0,z:0},scale:anchor?.scale??{x:1,y:1,z:1}});
  return freeze({parentObjectId:value.parentObjectId??anchor?.parentObjectId??null,localTransform:normalizeTransform(localTransform)});
}
function differs(anchor,observed) {
  if (!observed) return true;
  if ((anchor.parentObjectId??null)!==(observed.parentObjectId??null)) return true;
  const a=anchor.localTransform,b=observed.localTransform;
  if (distance(a.position,b.position)>anchor.dmax) return true;
  if (angleDistance(a.rotation,b.rotation)>Math.max(anchor.toleranceFraction,0.001)) return true;
  return ["x","y","z"].some(key=>Math.abs(a.scale[key]-b.scale[key])/a.scale[key]>Math.max(anchor.toleranceFraction,0.001));
}

export function reconcileHomeAnchors(records=[],observed=[],options={}) {
  if (!Array.isArray(records)||!Array.isArray(observed)) throw new TypeError("records and observed poses must be arrays");
  const byId=new Map(observed.map(item=>[item?.id,item]));
  const anchors=[],missing=[],unanchored=[],drifted=[],temporaryObservedFallback=[];
  for (const record of records) {
    if (!record?.id) {unanchored.push(null);continue;}
    let anchor=null;
    try { anchor=options.resolveAnchor?.(record) ?? createHomeAnchor(record,options.defaults); }
    catch (error) {
      unanchored.push(freeze({objectId:record.id,reason:error.message==="HOME_ANCHOR_NOT_AUTHORED"?"canonical-anchor-not-authored":"canonical-anchor-invalid"}));
      const pose=normalizeObserved(byId.get(record.id));
      if (pose) temporaryObservedFallback.push(freeze({objectId:record.id,pose,provenance:ANCHOR_PROVENANCE.OBSERVED,authoritative:false}));
      continue;
    }
    anchors.push(anchor);
    const pose=normalizeObserved(byId.get(record.id),anchor);
    if (!pose) {missing.push(freeze({objectId:record.id,anchor,expectedRevision:anchor.revision,worldId:anchor.worldId,worldVersion:anchor.worldVersion,parentObjectId:anchor.parentObjectId}));continue;}
    if (differs(anchor,pose)) drifted.push(freeze({
      objectId:record.id,anchor,observed:pose,distance:distance(anchor.localTransform.position,pose.localTransform.position),
      expectedRevision:anchor.revision,worldId:anchor.worldId,worldVersion:anchor.worldVersion,parentObjectId:anchor.parentObjectId,
    }));
  }
  const known=new Set(records.map(record=>record?.id));
  const unknown=observed.filter(item=>!known.has(item?.id)).map(item=>item?.id??null);
  return freeze({schema:PLACEMENT_REPORT_SCHEMA,anchors,missing,unanchored,temporaryObservedFallback,drifted,unknown,
    clean:!missing.length&&!unanchored.length&&!drifted.length&&!unknown.length,canonicalRecordsMutated:false});
}

export function compareAndSwapHomeAnchor(current,proposed,{expectedRevision,principalId}={}) {
  if (!current || current.schema!==HOME_ANCHOR_SCHEMA) throw new TypeError("valid current home anchor required");
  if (expectedRevision!==current.revision) throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
  if (!current.ownerId || principalId!==current.ownerId) throw new Error("HOME_ANCHOR_OWNER_REQUIRED");
  const nextTransform=normalizeTransform(proposed.localTransform??proposed);
  if ([nextTransform.scale.x,nextTransform.scale.y,nextTransform.scale.z].some(value=>value<=0)) throw new TypeError("home anchor scale must be positive");
  const nextRevision=current.revision+1;
  const recoveryPolicy=proposed.recoveryPolicy??current.recoveryPolicy??"manual";
  if(!["manual","system-recovery"].includes(recoveryPolicy))throw new TypeError("unsupported home-anchor recovery policy");
  return freeze({...current,parentObjectId:proposed.parentObjectId??current.parentObjectId,recoveryPolicy,localTransform:nextTransform,
    position:nextTransform.position,rotation:nextTransform.rotation,scale:nextTransform.scale,
    dmax:current.toleranceFraction*scaleMagnitude(nextTransform.scale),revision:nextRevision,placementRevision:nextRevision,
    provenance:ANCHOR_PROVENANCE.OWNER_APPROVED,source:ANCHOR_PROVENANCE.OWNER_APPROVED});
}

/** Authenticated durable API adapter. localStorage is only a disposable cache. */
export function createAuthenticatedHomeAnchorPersistence({
  baseUrl="/api/v1/object-space",fetchImpl=globalThis.fetch,getAccessToken,cache=globalThis.localStorage,
  cachePrefix="matumbo.home-anchor.cache.v1:",
}={}) {
  if (typeof fetchImpl!=="function" || typeof getAccessToken!=="function") throw new TypeError("authenticated fetch and access-token provider required");
  const origin=globalThis.location?.origin ?? "http://localhost";
  const base=new URL(baseUrl.endsWith("/")?baseUrl:baseUrl+"/",origin);
  async function request(path,{method="GET",body,expectedRevision}={}) {
    const token=await getAccessToken();
    if (typeof token!=="string"||!token.trim()) throw new Error("HOME_ANCHOR_AUTH_REQUIRED");
    const response=await fetchImpl(new URL(path.replace(/^\/+/, ""),base),{
      method,credentials:"include",headers:{
        Authorization:"Bearer "+token,Accept:"application/json",
        ...(body?{"Content-Type":"application/json"}:{}),
        ...(expectedRevision!==undefined?{"If-Match":String(expectedRevision)}:{}),
      },...(body?{body:JSON.stringify(body)}:{}),
    });
    if (response.status===401||response.status===403) throw new Error("HOME_ANCHOR_AUTH_DENIED");
    if (response.status===409||response.status===412) throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
    if (!response.ok) throw new Error("HOME_ANCHOR_REMOTE_"+response.status);
    if (response.status===204) return null;
    return response.json();
  }
  const cacheKey=(worldId,worldVersion,objectId)=>cachePrefix+stableKey(worldId,worldVersion,objectId);
  function cacheWrite(anchor) {
    try { cache?.setItem?.(cacheKey(anchor.worldId,anchor.worldVersion,anchor.objectId),JSON.stringify(anchor)); } catch {}
  }
  return Object.freeze({
    async readAnchor({worldId,worldVersion,objectId}) {
      const path="/worlds/"+encodeURIComponent(worldId)+"/"+encodeURIComponent(worldVersion)+"/home-anchors/"+encodeURIComponent(objectId);
      const token=await getAccessToken();
      if(typeof token!=="string"||!token.trim())throw new Error("HOME_ANCHOR_AUTH_REQUIRED");
      const response=await fetchImpl(new URL(path.replace(/^\/+/, ""),base),{method:"GET",credentials:"include",
        headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
      if(response.status===401||response.status===403)throw new Error("HOME_ANCHOR_AUTH_DENIED");
      if(response.status===404){
        let body=null;try{body=await response.json();}catch{}
        if(body?.error==="HOME_ANCHOR_NOT_FOUND")return null;
        throw new Error("HOME_ANCHOR_ENDPOINT_UNAVAILABLE");
      }
      if(!response.ok)throw new Error("HOME_ANCHOR_REMOTE_"+response.status);
      const remote=await response.json();
      if (!remote?.anchor || remote.anchor.schema!==HOME_ANCHOR_SCHEMA ||
          typeof remote.anchor.anchorId!=="string" || !remote.anchor.anchorId.trim() ||
          remote.anchor.worldId!==worldId || remote.anchor.worldVersion!==worldVersion || remote.anchor.objectId!==objectId)
        throw new Error("HOME_ANCHOR_REMOTE_RECORD_INVALID");
      cacheWrite(remote.anchor);return freeze(remote.anchor);
    },
    async registerAnchor(anchor,{principalId}={}) {
      if (principalId!==anchor.ownerId) throw new Error("HOME_ANCHOR_OWNER_REQUIRED");
      const result=await request("/worlds/"+encodeURIComponent(anchor.worldId)+"/"+encodeURIComponent(anchor.worldVersion)+"/home-anchors/"+encodeURIComponent(anchor.objectId),{
        method:"PUT",body:{anchor,operation:"owner-register",principalId},expectedRevision:"absent",
      });
      if (!result?.anchor || result.anchor.worldId!==anchor.worldId || result.anchor.worldVersion!==anchor.worldVersion ||
          result.anchor.objectId!==anchor.objectId || result.anchor.anchorId!==anchor.anchorId ||
          result.anchor.ownerId!==anchor.ownerId || result.anchor.revision!==0 ||
          (result.anchor.recoveryPolicy??"manual")!==anchor.recoveryPolicy)
        throw new Error("HOME_ANCHOR_REMOTE_RECORD_INVALID");
      cacheWrite(result.anchor);return freeze(result.anchor);
    },
    async compareAndSwapAnchor(current,next,{principalId,expectedRevision}={}) {
      if (principalId!==current.ownerId) throw new Error("HOME_ANCHOR_OWNER_REQUIRED");
      const result=await request("/worlds/"+encodeURIComponent(current.worldId)+"/"+encodeURIComponent(current.worldVersion)+"/home-anchors/"+encodeURIComponent(current.objectId),{
        method:"PUT",body:{anchor:next,operation:"owner-relocate",principalId},expectedRevision,
      });
      if (!result?.anchor || result.anchor.worldId!==current.worldId || result.anchor.worldVersion!==current.worldVersion ||
          result.anchor.objectId!==current.objectId || result.anchor.anchorId!==current.anchorId ||
          result.anchor.ownerId!==current.ownerId || (result.anchor.recoveryPolicy??"manual")!==next.recoveryPolicy || result.anchor.revision!==expectedRevision+1) throw new Error("HOME_ANCHOR_REMOTE_CAS_INVALID");
      cacheWrite(result.anchor);return freeze(result.anchor);
    },
    async authorizeSystemRecovery(correction,{policy,principalId}) {
      if (policy!=="system-recovery"||!principalId) throw new Error("HOME_ANCHOR_SYSTEM_RECOVERY_FORBIDDEN");
      return request("/worlds/"+encodeURIComponent(correction.worldId)+"/"+encodeURIComponent(correction.worldVersion)+"/home-anchors/"+encodeURIComponent(correction.objectId)+"/recovery",{
        method:"POST",body:{expectedRevision:correction.expectedRevision,parentObjectId:correction.parentObjectId,policy,principalId},
        expectedRevision:correction.expectedRevision,
      });
    },
    async completeSystemRecovery(correction,permit,{principalId}) {
      if (!permit?.leaseId || !principalId) throw new Error("HOME_ANCHOR_RECOVERY_LEASE_REQUIRED");
      return request("/worlds/"+encodeURIComponent(correction.worldId)+"/"+encodeURIComponent(correction.worldVersion)+"/home-anchors/"+encodeURIComponent(correction.objectId)+"/recovery/complete",{
        method:"POST",body:{leaseId:permit.leaseId,expectedRevision:correction.expectedRevision,principalId},
        expectedRevision:correction.expectedRevision,
      });
    },
  });
}

/** Revision-bound renderer restoration; system recovery never changes home anchor. */
export async function restoreHomeAnchors(report,{persistence,applyTransform,recoveryPolicy,principalId}={}) {
  if (report?.schema!==PLACEMENT_REPORT_SCHEMA||!persistence||typeof persistence.readAnchor!=="function"||
      typeof persistence.authorizeSystemRecovery!=="function"||typeof persistence.completeSystemRecovery!=="function"||typeof applyTransform!=="function") {
    throw new TypeError("revision-bound persistence, recovery policy and renderer adapter are required");
  }
  if (recoveryPolicy!=="system-recovery") throw new Error("HOME_ANCHOR_SYSTEM_RECOVERY_POLICY_REQUIRED");
  const corrections=[...report.missing,...report.drifted];
  const restored=[],stale=[],failed=[];
  for (const correction of corrections) {
    try {
      const current=await persistence.readAnchor({worldId:correction.worldId,worldVersion:correction.worldVersion,objectId:correction.objectId});
      if (!current || current.revision!==correction.expectedRevision || current.worldId!==correction.worldId ||
          current.worldVersion!==correction.worldVersion || (current.parentObjectId??null)!==(correction.parentObjectId??null) ||
          current.ownerId!==correction.anchor.ownerId || current.recoveryPolicy!==correction.anchor.recoveryPolicy) {
        stale.push(correction.objectId);continue;
      }
      if (correction.anchor.recoveryPolicy!=="system-recovery") {
        failed.push({objectId:correction.objectId,reason:"SYSTEM_RECOVERY_NOT_AUTHORIZED_BY_ANCHOR"});continue;
      }
      const permit=await persistence.authorizeSystemRecovery(correction,{policy:recoveryPolicy,principalId});
      if (permit?.authorized!==true || permit.expectedRevision!==correction.expectedRevision ||
          typeof permit.leaseId!=="string" || !Number.isFinite(permit.expiresAt) || permit.expiresAt<=Date.now()/1000) {
        failed.push(correction.objectId);continue;
      }
      await applyTransform(correction.objectId,current);
      try {
        await persistence.completeSystemRecovery(correction,permit,{principalId});
        restored.push(correction.objectId);
      } catch (error) {
        const latest=await persistence.readAnchor({worldId:correction.worldId,worldVersion:correction.worldVersion,objectId:correction.objectId});
        if(latest.revision!==correction.expectedRevision) {
          await applyTransform(correction.objectId,latest);
          stale.push(correction.objectId);
        } else {
          // Recovery was not durably completed. Restore the renderer's observed
          // pose rather than leaving a half-committed visual correction.
          if(correction.observed?.localTransform) {
            await applyTransform(correction.objectId,{...current,localTransform:correction.observed.localTransform,
              parentObjectId:correction.observed.parentObjectId??current.parentObjectId});
          }
          failed.push({objectId:correction.objectId,reason:error.message});
        }
      }
    } catch (error) {
      if (error.message==="HOME_ANCHOR_REVISION_CONFLICT") stale.push(correction.objectId);
      else failed.push({objectId:correction.objectId,reason:error.message});
    }
  }
  return freeze({restored:restored.length,objectIds:restored,stale,failed,canonicalAnchorChanged:false});
}

/** Durable registry. Missing canonical anchors stay unanchored until owner registration. */
export function createHomeAnchorRegistry({
  worldId="world:canonical",worldVersion="",tolerance=0.05,ownerId=null,persistence=null,
}={}) {
  const anchors=new Map(),unanchored=new Set(),canonicalRecords=new Map();
  if (!persistence || typeof persistence.readAnchor!=="function" ||
      typeof persistence.registerAnchor!=="function" || typeof persistence.compareAndSwapAnchor!=="function") persistence=null;
  function seed(records) {
    if (!Array.isArray(records)) throw new TypeError("canonical records array required");
    for (const record of records) {
      if (!record?.id) continue;
      canonicalRecords.set(record.id,record);
      anchors.delete(record.id);
      unanchored.add(record.id);
      try {
        const anchor=createHomeAnchor({...record,worldId,worldVersion},{worldId,worldVersion,tolerance,ownerId});
        anchors.set(record.id,anchor);unanchored.delete(record.id);
      } catch { unanchored.add(record.id); }
    }
    return getAnchors();
  }
  async function load(objectId) {
    if (!persistence) throw new Error("HOME_ANCHOR_DURABLE_PERSISTENCE_UNAVAILABLE");
    const anchor=await persistence.readAnchor({worldId,worldVersion,objectId});
    if(!anchor){if(!anchors.has(objectId))unanchored.add(objectId);return anchors.get(objectId)??null;}
    const canonical=canonicalRecords.get(objectId);
    const expectedOwner=canonical?.homeAnchor?.ownerId??canonical?.anchor?.ownerId??canonical?.ownerId??ownerId;
    if(expectedOwner&&anchor.ownerId!==expectedOwner)throw new Error("HOME_ANCHOR_REMOTE_OWNER_MISMATCH");
    if(anchor.provenance!==ANCHOR_PROVENANCE.OWNER_APPROVED)throw new Error("HOME_ANCHOR_REMOTE_PROVENANCE_INVALID");
    if(!["manual","system-recovery"].includes(anchor.recoveryPolicy??"manual"))throw new Error("HOME_ANCHOR_REMOTE_RECOVERY_POLICY_INVALID");
    if(anchor.revision >= (anchors.get(objectId)?.revision ?? -1)) anchors.set(objectId,anchor);
    unanchored.delete(objectId);return anchors.get(objectId);
  }
  async function refresh(objectIds=[]) {
    if(!persistence)throw new Error("HOME_ANCHOR_DURABLE_PERSISTENCE_UNAVAILABLE");
    const ids=[...new Set([...anchors.keys(),...unanchored,...objectIds])];
    const results=await Promise.allSettled(ids.map(id=>load(id)));
    return freeze({refreshed:results.filter(item=>item.status==="fulfilled").length,
      unavailable:results.map((item,index)=>item.status==="rejected"?ids[index]:null).filter(Boolean),
      anchors:getAnchors(),unanchored:freeze([...unanchored])});
  }
  async function registerOwnerAnchor(record,proposedTransform,{principalId,recoveryPolicy="manual"}={}) {
    if (!persistence) throw new Error("HOME_ANCHOR_DURABLE_PERSISTENCE_UNAVAILABLE");
    const source={...record,worldId,worldVersion,homeAnchor:{
      anchorId:record.anchorId??("home:"+worldId+":"+record.id),
      localTransform:proposedTransform,parentObjectId:record.parentObjectId??null,toleranceFraction:tolerance,
      ownerId:record.ownerId??ownerId,movePolicy:"owner",recoveryPolicy,revision:0,provenance:ANCHOR_PROVENANCE.OWNER_APPROVED,
    }};
    const anchor=createHomeAnchor(source,{worldId,worldVersion,tolerance,ownerId});
    if (principalId!==anchor.ownerId) throw new Error("HOME_ANCHOR_OWNER_REQUIRED");
    const stored=await persistence.registerAnchor(anchor,{principalId});
    anchors.set(record.id,stored);unanchored.delete(record.id);return stored;
  }
  function getAnchors(){return freeze([...anchors.values()]);}
  function getCachedAnchors(){return getAnchors();}
  function reconcile(records,getObservedTransform) {
    if (typeof getObservedTransform!=="function") throw new TypeError("getObservedTransform required");
    const observed=[];
    for (const record of records) {const pose=getObservedTransform(record.id);if(pose)observed.push({id:record.id,...pose});}
    const canonical=records.map(record=>{
      const anchor=anchors.get(record?.id);
      return anchor?{...record,worldId:anchor.worldId,worldVersion:anchor.worldVersion,ownerId:anchor.ownerId,
        parentObjectId:anchor.parentObjectId,homeAnchor:{localTransform:anchor.localTransform,parentObjectId:anchor.parentObjectId,
          toleranceFraction:anchor.toleranceFraction,ownerId:anchor.ownerId,movePolicy:anchor.movePolicy,
          revision:anchor.revision,provenance:anchor.provenance}}:record;
    });
    return reconcileHomeAnchors(canonical,observed,{resolveAnchor:record=>anchors.get(record.id),defaults:{worldId,worldVersion,tolerance,ownerId}});
  }
  async function restore(report,applyTransform,{recoveryPolicy="system-recovery",principalId}={}) {
    return restoreHomeAnchors(report,{persistence,applyTransform,recoveryPolicy,principalId});
  }
  async function relocate(objectId,proposed,{expectedRevision,principalId}={}) {
    if (!persistence) throw new Error("HOME_ANCHOR_DURABLE_PERSISTENCE_UNAVAILABLE");
    const current=anchors.get(objectId)??await load(objectId);
    const next=compareAndSwapHomeAnchor(current,proposed,{expectedRevision,principalId});
    const stored=await persistence.compareAndSwapAnchor(current,next,{principalId,expectedRevision});
    anchors.set(objectId,stored);return stored;
  }
  return Object.freeze({seed,load,refresh,registerOwnerAnchor,getAnchors,getCachedAnchors,reconcile,restore,relocate,
    get size(){return anchors.size;},get unanchored(){return freeze([...unanchored]);},get persistent(){return persistence!==null;}});
}
