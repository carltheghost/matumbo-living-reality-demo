import { validateObjectSpaceContent, buildObjectSpaceRecord, OBJECT_SPACE_SCHEMA, OBJECT_SPACE_CONTENT_SCHEMA } from "../domains/object-space.js";
import { projectObjectInformation, projectOriginalSealRegions, projectObjectInformationRegion, normalizeObjectSpacePresentationContent, OBJECT_SPACE_PRESENTATION_REGION_IDS } from "./object-space-information.js";
import { buildCanonicalObjectInterior } from "../domains/object-interior-content-contract.js";
import { classifyInteriorContent } from "../domains/interior-content-status.js";
import { createObjectInteriorHierarchy } from "./object-interior-hierarchy.js";
import { assertUnprotectedObjectSpaceProjection } from "./protected-objectspace-inspection.js";
import { isProtectedObjectRecord, protectedChildReference, protectedSourceRevision, prepareProtectedObjectInterior } from "./protected-objectspace-runtime-bridge.js";

/** Scale-aware transition duration; the movement runtime remains the only camera owner. */
export function scaleAwareDiveDuration({baseMs=850,fromScale=1,toScale=1,reducedMotion=false}={}) {
 if (![baseMs,fromScale,toScale].every(Number.isFinite)||baseMs<=0||fromScale<=0||toScale<=0) throw new TypeError("dive duration and scales must be positive finite numbers");
 if(reducedMotion)return Math.min(160,baseMs);
 const ratio=Math.max(fromScale,toScale)/Math.min(fromScale,toScale);
 return Math.max(420,Math.min(1800,baseMs*(1+Math.log2(ratio)*0.22)));
}
const freeze=value=>{
 if(Array.isArray(value))return Object.freeze(value.map(freeze));
 if(value&&typeof value==="object")return Object.freeze(Object.fromEntries(Object.entries(value).map(([k,v])=>[k,freeze(v)])));
 return value;
};
const objectIdOf=record=>record?.identity?.objectId??record?.objectId??record?.id;
// Match existing canonical/receiver representations, but an explicit detach
// (null) stops fallback to an older identity or connection parent.
const parentIdOf=record=>{
 for(const source of [record,record?.identity,record?.objectSpace?.connection,record?.connection])
  if(source&&Object.hasOwn(source,"parentObjectId"))return source.parentObjectId;
 return null;
};
const revisionOf=record=>{
 const value=record?.revision?.aggregate??record?.revision??record?.contentRevision??0;
 return Number.isSafeInteger(value)&&value>=0?value:0;
};
const waitForMovement=(movement,eventType,{timeoutMs=5000,signal}={})=>new Promise((resolve,reject)=>{
 let settled=false,timer=null,unsubscribe=null;
 const finish=(error,value)=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);unsubscribe?.();signal?.removeEventListener?.("abort",onAbort);error?reject(error):resolve(value);};
 const onAbort=()=>finish(new Error("OBJECT_SPACE_TRANSITION_ABORTED"));
 if(signal?.aborted)return onAbort();
 unsubscribe=movement.subscribe(eventType,event=>finish(null,event));
 timer=setTimeout(()=>finish(new Error("OBJECT_SPACE_TRANSITION_TIMEOUT:"+eventType)),timeoutMs);
 signal?.addEventListener?.("abort",onAbort,{once:true});
});
const normalizeContentItem=item=>{
 const sourceKind=String(item.kind??"evidence");
 const kind=sourceKind==="history"||/history|ownership|transfer|event|deed/i.test(sourceKind)?"history":
   sourceKind==="object"||/nested-object|object-reference/i.test(sourceKind)?"object":"evidence";
 if(kind==="history"){
  const occurredAt=item.occurredAt??item.at??item.timestamp??item.value?.occurredAt??item.value?.at;
  if(typeof occurredAt==="string"&&occurredAt.trim())return {kind,id:item.contentId??item.id,eventId:item.eventId??item.contentId??item.id,
    occurredAt,label:String(item.label??item.contentId??item.id),summary:item.present===false?"Canonical source unavailable":String(item.summary??item.value?.summary??"")};
  return {kind:"evidence",id:item.contentId??item.id,sourceId:item.sourcePath??item.sourceId??item.contentId??item.id,
    label:String(item.label??item.contentId??item.id),summary:item.present===false?"Canonical source unavailable":String(item.summary??"")};
 }
 if(kind==="object"){
  const objectRef=item.objectRef??item.value?.objectId??item.value?.objectRef;
  if(typeof objectRef==="string"&&objectRef)return {kind:"object",id:item.contentId??item.id,objectRef,label:String(item.label??objectRef)};
  return null;
 }
 return {kind:"evidence",id:item.contentId??item.id,sourceId:item.sourcePath??item.sourceId??item.contentId??item.id,
   label:String(item.label??item.contentId??item.id),...(item.present===false?{summary:"Canonical source unavailable"}:
   item.value!==undefined&&item.value!==null?{summary:typeof item.value==="string"?item.value:JSON.stringify(item.value)}:{})};
};
function buildSealManifest(record,sealSnapshot,{worldId,worldVersion,objectRevision,sessionId}) {
 if(!Number.isSafeInteger(sealSnapshot?.revision)||sealSnapshot.revision<0)throw new Error("ORIGINAL_SEAL_REVISION_REQUIRED");
 if(sealSnapshot.worldId!=null&&sealSnapshot.worldId!==worldId)throw new Error("ORIGINAL_SEAL_WORLD_BINDING_MISMATCH");
 if(sealSnapshot.worldVersion!=null&&String(sealSnapshot.worldVersion)!==String(worldVersion))throw new Error("ORIGINAL_SEAL_WORLD_VERSION_MISMATCH");
 if(sealSnapshot.objectRevision!=null&&sealSnapshot.objectRevision!==objectRevision)throw new Error("ORIGINAL_SEAL_OBJECT_REVISION_MISMATCH");
 const sealRevision=sealSnapshot.revision;
 const regions=projectOriginalSealRegions(sealSnapshot);
 const nodes=regions.map(region=>({
  id:region.regionId,parentId:region.parentRegionId,label:region.label,regionId:region.regionId,
  depth:region.depth,navigationTarget:region.navigationTarget,content:region.content.map(item=>{
   const sourceId=item.sourceId??item.contentId;
   const contentValue=item.present===false?null:(item.value??item.summary??item.detail??null);
   const status=classifyInteriorContent({value:contentValue,sourceId,sourcePath:item.sourcePath,
    verificationStatus:item.verificationStatus??item.status??"unverified"});
   return {...item,id:item.contentId,kind:item.kind,value:item.value,sourcePath:item.sourcePath,present:status.present,
    contentStatus:status.status,acceptanceEligible:status.acceptanceEligible,sourceId,
    objectId:sealSnapshot.objectId,objectRevision,sourceRevision:sealRevision,worldId,worldVersion,sessionId};
  }),contentCount:region.contentCount,empty:false,
 }));
 const items=nodes.flatMap(region=>region.content.map(normalizeContentItem).filter(Boolean));
 const objectSpace=validateObjectSpaceContent({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:sealSnapshot.objectId,items});
 return freeze({schema:"matumbo.object-interior/v1",objectId:sealSnapshot.objectId,worldId,worldVersion,objectRevision,sessionId,
  source:"canonical-original-seal-snapshot",sourceRevision:sealRevision,sealRevision,nodes,objectSpace});
}
function buildGenericManifest(record,{children,worldId,worldVersion,objectRevision,sessionId}) {
 const projection=projectObjectInformation(record,{children});
 const objectSpace=validateObjectSpaceContent(projection.objectSpace??projection);
 const projected=[...projection.evidenceStates,...projection.history,...projection.nestedObjects,
   ...projection.resources.map(item=>({...item,id:item.resourceId}))];
 const projectedIds=new Set(projected.map(item=>item.id));
 for(const item of objectSpace.items)if(!projectedIds.has(item.id))projected.push(item);
 const content=projected.map(item=>({...item,contentId:item.id,ownerObjectId:objectSpace.objectId,
   present:item.present??true,value:item.present===false?null:(item.value??item.summary??null),
   sourcePath:item.sourcePath??item.sourceId??("ObjectSpace.items."+item.id),
   sourceRevision:item.sourceRevision??objectRevision}));
 const nodes=[
  {id:"information",parentId:null,label:record.name??record.title??"Object information",regionId:"information",depth:1,
   content,contentCount:content.length,presentation:projectObjectInformationRegion(projection)},
  ...content.map(item=>({id:item.id,parentId:"information",label:item.label,regionId:item.id,depth:2,
    objectRef:item.kind==="object"?item.objectRef:null,content:[item],contentCount:1,
    presentation:projectObjectInformationRegion(projection,item.id)})),
 ];
 // Aggregate navigation regions reference the same canonical items. Their
 // per-item geometry stays mounted once; presentation may select a whole lens
 // group without inventing a second content store or changing existing IDs.
 for(const regionId of OBJECT_SPACE_PRESENTATION_REGION_IDS){
  const presentation=projectObjectInformationRegion(projection,regionId);
  const members=presentation.items.map(item=>content.find(entry=>entry.contentId===item.id)).filter(Boolean);
  if(!members.length)continue;
  if(nodes.some(node=>node.id===regionId))throw new Error("OBJECT_INTERIOR_REGION_ALIAS_COLLISION:"+regionId);
  nodes.push({id:regionId,parentId:"information",label:presentation.region.label,regionId,depth:2,
   content:members,contentCount:members.length,navigationOnly:true,presentation});
 }
 return freeze({schema:"matumbo.object-interior/v1",objectId:objectSpace.objectId,worldId,worldVersion,objectRevision,sessionId,
  source:"canonical-objectspace-projection",sourceRevision:objectRevision,nodes,objectSpace});
}
function countArtifacts(manifest){return new Set(manifest.nodes.flatMap(node=>(node.content??[]).map(item=>item.contentId??item.id))).size;}

export function createObjectSpaceRuntime({
 movement,resolveRecord,resolveChildren=()=>[],mountInterior,worldId="world:canonical",worldVersion="unversioned",
 reducedMotion=false,resolveSealSnapshot=null,gateRegistry=null,onEnterGate=null,getSessionContext=()=>null,
 resolveConnection=record=>record.objectSpace?.connection??record.connection??null,
 resolveContentItem=null,getDeviceCapabilities=()=>({}),getPresentationPublisher=()=>null,onSnapshot=null,
 maxCacheEntries=24,transitionTimeoutMs=5000,protectedInspectionHost=null,
}={}) {
 if(!movement||typeof movement.enterInterior!=="function"||typeof movement.enterNestedInterior!=="function"||
    typeof movement.exitInterior!=="function"||typeof movement.exitNestedInterior!=="function"||
    typeof movement.moveInside!=="function"||typeof movement.subscribe!=="function"||
    typeof movement.getSnapshot!=="function"||typeof movement.rollbackInteriorEntry!=="function") {
  throw new TypeError("ObjectSpace requires the canonical #205 movement runtime with rollback support");
 }
 if(typeof resolveRecord!=="function"||typeof mountInterior!=="function")throw new TypeError("canonical record resolver and staged interior resource factory required");
 const stack=[],aborters=new Set(),contentAborters=new Set(),manifestCache=new Map(),resourceLru=new Map();
 const gateEntryAuthority=Symbol("prepared-gate-entry"),restoreGateAuthority=Symbol("committed-gate-restore");
 let destroyed=false,generation=0,mountedArtifacts=0,transitionBusy=false,resourceClock=0;
 let gatePresentationSuppressed=false, pendingProtected=null, protectedEpoch=0;
 if(protectedInspectionHost!==null&&(!protectedInspectionHost||typeof protectedInspectionHost.fetchImpl!=="function"||typeof protectedInspectionHost.subscribeInvalidation!=="function"))throw new TypeError("AUTHENTICATED_PROTECTED_INTERIOR_HOST_REQUIRED");
 function invalidateProtectedInspection(){protectedEpoch++;pendingProtected?.dispose();pendingProtected=null;for(const item of stack)item.protectedInspection?.dispose();}
 const unsubscribeProtected=protectedInspectionHost?.subscribeInvalidation(invalidateProtectedInspection);
 const capabilities=getDeviceCapabilities?.()??{};
 const maxDepth=Math.max(1,Math.min(32,capabilities.maxObjectSpaceDepth??8));
 const maxMountedArtifacts=Math.max(8,Math.min(2048,capabilities.maxMountedArtifacts??256));
 const cacheLimit=Math.max(1,Math.min(128,maxCacheEntries));
 const publishPresentation=async()=>{
  const publisher=getPresentationPublisher?.();
  if(publisher&&stack.length){
   const current=stack.at(-1);
   if(current.manifest.protected===true)return publisher.clear?.()??null;
   const region=current.manifest.nodes.find(node=>node.id===current.regionId);
   const regionId=region?.presentation?.region.regionId??current.regionId??"root";
   const content=region?.presentation?.content??normalizeObjectSpacePresentationContent(region?.content??[],{
    objectId:current.objectId,sourceRevision:current.manifest.sourceRevision??current.objectRevision});
   return publisher.publish({objectId:current.objectId,regionId,
    depth:stack.length,navigationTarget:regionId,content},current.manifest.objectSpace);
  }
  if(publisher&&typeof publisher.clear==="function")return publisher.clear();
  return null;
 };
 const publish=(reason,detail={})=>{
  const snapshot=getInsideSnapshot();
  try{onSnapshot?.(freeze({reason,detail,snapshot}));}catch{}
  if(!gatePresentationSuppressed)Promise.resolve(publishPresentation()).catch(error=>{
   try{onSnapshot?.(freeze({reason:"presentation-error",error:String(error?.message??error)}));}catch{}
  });
  return snapshot;
 };
 const publishCommitted=async(reason,detail={})=>{
  const snapshot=getInsideSnapshot();
  try{onSnapshot?.(freeze({reason,detail,snapshot}));}catch{}
  try{
   const delivery=await publishPresentation();
   if(delivery)try{onSnapshot?.(freeze({reason:"presentation-delivery",detail,delivery}));}catch{}
  }catch(error){try{onSnapshot?.(freeze({reason:"presentation-error",detail,error:String(error?.message??error)}));}catch{}}
  return snapshot;
 };
 function cacheGet(key){if(!manifestCache.has(key))return null;const value=manifestCache.get(key);manifestCache.delete(key);manifestCache.set(key,value);return value;}
 function cachePut(key,value){manifestCache.delete(key);manifestCache.set(key,value);while(manifestCache.size>cacheLimit)manifestCache.delete(manifestCache.keys().next().value);}
 function resourceKey(item){return [item.objectId,item.objectRevision,item.sourceRevision??item.objectRevision,item.regionId,item.sessionId].join("|");}
 function touchResource(item){resourceLru.delete(resourceKey(item));resourceLru.set(resourceKey(item),++resourceClock);}
 async function evictResourcesFor(requiredCount){
  if(requiredCount>maxMountedArtifacts)throw new Error("OBJECT_SPACE_SINGLE_INTERIOR_EXCEEDS_DEVICE_BUDGET");
  const evicted=[];
  while(mountedArtifacts+requiredCount>maxMountedArtifacts){
   const candidate=[...resourceLru.keys()].map(key=>stack.find(item=>resourceKey(item)===key))
    .find(item=>item&&item.geometry);
   if(!candidate)break;
   candidate.geometry.dispose?.();candidate.geometry=null;
   mountedArtifacts=Math.max(0,mountedArtifacts-candidate.artifactCount);
   resourceLru.delete(resourceKey(candidate));evicted.push(candidate);
  }
  // Caller owns rollback of this eviction list if the requested mount still
  // cannot fit. This keeps eviction and navigation entry in one transaction.
  return evicted;
 }
 async function remountEntry(item){
  if(item.geometry)return;
  const controller=makeController();
  let staged=null;
  try {
   staged=await mountInterior(item.record,item.manifest,{signal:controller.signal,regionId:item.regionId,staged:true,
    sessionId:item.sessionId,objectRevision:item.objectRevision});
   if(controller.signal.aborted||destroyed)throw new Error("OBJECT_SPACE_RESOURCE_RESTORE_CANCELLED");
   if(!staged||typeof staged.commit!=="function"||typeof staged.dispose!=="function")throw new Error("OBJECT_INTERIOR_RESTORE_STAGING_INVALID");
   await staged.commit();
   if(controller.signal.aborted||destroyed)throw new Error("OBJECT_SPACE_RESOURCE_RESTORE_CANCELLED");
   item.geometry=staged;
   item.artifactCount=staged.artifactCount??item.artifactCount;
   mountedArtifacts+=item.artifactCount;
   touchResource(item);
  } catch(error) {
   try{await staged?.dispose?.();}catch{}
   throw error;
  } finally {releaseController(controller);}
 }
 function recordFor(objectId,record){
  if(!record)throw new Error("CANONICAL_OBJECT_NOT_FOUND");
  const identityId=record.identity?.objectId;
  if(record.identity!==undefined||record.schema==="matumbo.living-object"){
   if(typeof identityId!=="string"||!identityId.trim()||identityId!==objectId)throw new Error("CANONICAL_OBJECT_ONE_IDENTITY_MISMATCH");
   if(record.worldVersion!=null&&String(record.worldVersion)!==String(worldVersion))throw new Error("CANONICAL_OBJECT_WORLD_VERSION_MISMATCH");
   return record.id===identityId?record:{...record,id:identityId,objectId:identityId};
  }
  if(objectIdOf(record)!==objectId)throw new Error("CANONICAL_OBJECT_NOT_FOUND");
  if(record.worldVersion!=null&&String(record.worldVersion)!==String(worldVersion))throw new Error("CANONICAL_OBJECT_WORLD_VERSION_MISMATCH");
  return record;
 }
 async function manifestFor(record,{signal,sessionId,objectRevision}={}) {
  assertUnprotectedObjectSpaceProjection(record);
  const key=[worldId,worldVersion,objectIdOf(record),objectRevision,sessionId].join("|");
  const seal=record.originalSeal===true||record.originalSeal?.enabled===true||record.seal?.enabled===true||record.type==="original-seal";
  const cached=seal?null:cacheGet(key);if(cached)return cached;
  let manifest;
  if(seal){
   if(typeof resolveSealSnapshot!=="function")throw new Error("ORIGINAL_SEAL_AUTHENTICATED_SNAPSHOT_PROVIDER_REQUIRED");
   const snapshot=await resolveSealSnapshot(record,{signal,worldId,worldVersion,sessionId,objectRevision});
   if(signal?.aborted)throw new Error("OBJECT_SPACE_CONTENT_REQUEST_STALE");
   if(!snapshot||snapshot.objectId!==objectIdOf(record))throw new Error("ORIGINAL_SEAL_OBJECT_BINDING_MISMATCH");
   manifest=buildSealManifest(record,snapshot,{worldId,worldVersion,objectRevision,sessionId});
  }else{
   const resolvedChildren=await resolveChildren(objectIdOf(record),{signal,worldVersion});
   const children=Array.isArray(resolvedChildren)?resolvedChildren.map(child=>protectedChildReference(child,parentIdOf(child))):resolvedChildren;
   if(signal?.aborted)throw new Error("OBJECT_SPACE_CONTENT_REQUEST_STALE");
   if(record.schema==="matumbo.living-object"&&record.version==="3.1"){
    const canonical=buildCanonicalObjectInterior(record,{resolveChild:()=>children});
    const nodes=canonical.regions.map((region,index)=>({
      id:region.regionId,parentId:index===0?null:canonical.regions[index-1].regionId,label:region.label,
      regionId:region.regionId,depth:region.depth,content:region.content.map(item=>({
       ...item,id:item.contentId,contentId:item.contentId,sourcePath:item.sourcePath,present:item.present,
      })),contentCount:region.content.length,
    }));
    const items=canonical.regions.flatMap(region=>region.content.map(normalizeContentItem).filter(Boolean));
    const objectSpace=validateObjectSpaceContent({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId:canonical.objectId,items});
    manifest=freeze({schema:"matumbo.object-interior/v1",objectId:canonical.objectId,worldId,worldVersion,
      objectRevision,sessionId,source:"canonical-object-one-3.1",sourceRevision:canonical.sourceRevision,nodes,objectSpace});
   }else manifest=buildGenericManifest(record,{children,worldId,worldVersion,objectRevision,sessionId});
  }
  if(manifest.sourceRevision===undefined)manifest=freeze({...manifest,sourceRevision:objectRevision});
  if(!Number.isSafeInteger(manifest.sourceRevision)||manifest.sourceRevision<0)throw new Error("OBJECT_INTERIOR_SOURCE_REVISION_INVALID");
  if(manifest.objectId!==objectIdOf(record)||manifest.worldVersion!==worldVersion||manifest.objectRevision!==objectRevision||manifest.sessionId!==sessionId)
   throw new Error("OBJECT_INTERIOR_CONTEXT_BINDING_MISMATCH");
  if(!seal)cachePut(key,manifest);return manifest;
 }
 function assertParent(record,expectedParentId){
  if(expectedParentId!==undefined&&parentIdOf(record)!==expectedParentId)
   throw new Error("NESTED_OBJECT_PARENT_CHANGED");
 }
 async function resolveContext(objectId,controller,expectedParentId) {
  const index=movement.getSnapshot();
  if(index?.worldVersion&&String(index.worldVersion)!==String(worldVersion))throw new Error("MOVEMENT_WORLD_VERSION_MISMATCH");
  const session=await getSessionContext?.()??{};
  const sessionId=session.sessionId??movement.getSessionContext?.().sessionId??movement.getSnapshot()?.sessionId;
  const principalId=session.principalId??null;
  if(typeof sessionId!=="string"||!sessionId)throw new Error("OBJECT_SPACE_SESSION_REQUIRED");
  const raw=await resolveRecord(objectId,{signal:controller.signal,worldId,worldVersion,sessionId});
  if(controller.signal.aborted)throw new Error("OBJECT_SPACE_CONTENT_REQUEST_STALE");
  const record=recordFor(objectId,raw),objectRevision=revisionOf(record);
  assertParent(record,expectedParentId);
  let manifest,protectedInspection=null,presentationRecord=record;
  if(isProtectedObjectRecord(record)&&protectedInspectionHost){
   if(!principalId)throw new Error("AUTHENTICATED_PROTECTED_SESSION_REQUIRED");
   const epoch=protectedEpoch,parentObjectId=parentIdOf(record),sourceRevision=protectedSourceRevision(record,objectRevision);
   const binding=Object.freeze({worldId,worldVersion,objectId,objectRevision,sourceRevision,regionId:"object:contents",sessionId});
   const validate=async()=>{
    const sessionNow=await getSessionContext?.();
    if(protectedEpoch!==epoch||sessionNow?.sessionId!==sessionId||sessionNow?.principalId!==principalId)
     throw new Error("STALE_PROTECTED_SESSION");
    const latest=recordFor(objectId,await resolveRecord(objectId,{worldId,worldVersion,sessionId}));
    if(protectedEpoch!==epoch||!isProtectedObjectRecord(latest)||parentIdOf(latest)!==parentObjectId||
     revisionOf(latest)!==objectRevision||protectedSourceRevision(latest,objectRevision)!==sourceRevision)
     throw new Error("STALE_PROTECTED_CANONICAL_OBJECT");
   };
   const privateGeometry=()=>stack.at(-1)?.objectId===objectId?stack.at(-1).geometry:null;
   protectedInspection=await prepareProtectedObjectInterior({binding,fetchImpl:protectedInspectionHost.fetchImpl,
    validate,stagingCurrent:()=>protectedEpoch===epoch&&!controller.signal.aborted,signal:controller.signal,
    mountDetail:detail=>{const g=privateGeometry();if(typeof g?.mountProtectedDetail!=="function")throw new Error("PROTECTED_PRIVATE_SURFACE_REQUIRED");g.mountProtectedDetail(detail);},
    clearDetail:()=>privateGeometry()?.clearProtectedDetail?.()});
   pendingProtected=protectedInspection;
   manifest=protectedInspection.manifest;
   // Never mount the raw protected record, even if its local projection is populated.
   presentationRecord={id:objectId,objectId,name:"Protected object",worldVersion,revision:objectRevision,protected:true,type:"object"};
  }else manifest=await manifestFor(record,{signal:controller.signal,sessionId,objectRevision});
  if(controller.signal.aborted)throw new Error("OBJECT_SPACE_CONTENT_REQUEST_STALE");
  // Elias's #218 adapter contract is absorbed here: when a canonical v1
  // connection exists, validate it against the same object/content record.
  // Missing anchors remain unanchored and do not invent a connection.
  const connection=resolveConnection?.(record);
  if(connection?.schema===OBJECT_SPACE_SCHEMA){
   buildObjectSpaceRecord({objectId:objectIdOf(record),connection,content:manifest.objectSpace});
  }
  const latestRaw=await resolveRecord(objectId,{signal:controller.signal,worldId,worldVersion,sessionId});
  if(controller.signal.aborted)throw new Error("OBJECT_SPACE_CONTENT_REQUEST_STALE");
  const latest=recordFor(objectId,latestRaw);assertParent(latest,expectedParentId);
  if(revisionOf(latest)!==objectRevision)throw new Error("OBJECT_SPACE_OBJECT_REVISION_CHANGED_DURING_RESOLUTION");
  await protectedInspection?.validate();
  return {record:presentationRecord,objectRevision,manifest,sessionId,principalId,parentObjectId:parentIdOf(latest),protectedInspection};
 }
 function makeController(){const controller=new AbortController();aborters.add(controller);return controller;}
 function cancelContentRequests(){for(const controller of contentAborters)controller.abort();contentAborters.clear();invalidateProtectedInspection();}
 function releaseController(controller){aborters.delete(controller);}
 function current(){if(!stack.length)throw new Error("OBJECT_SPACE_NOT_INSIDE");return stack.at(-1);}
 function findRegion(manifest,regionId){return manifest.nodes.find(node=>node.id===regionId||node.regionId===regionId)||null;}
 async function waitFor(type,signal){return waitForMovement(movement,type,{timeoutMs:transitionTimeoutMs,signal});}
 async function enterInside(objectId,regionId=null,{signal:externalSignal=null,viaGate=null,gateTransaction=null}={},routeAuthority=null) {
  if(destroyed)throw new Error("OBJECT_SPACE_CLOSED");
  if(transitionBusy)throw new Error("OBJECT_SPACE_TRANSITION_BUSY");
  if(gateTransaction&&routeAuthority!==gateEntryAuthority)throw new Error("AUTHENTICATED_INTERIOR_GATE_TRANSACTION_REQUIRED");
  const entryParent=stack.at(-1)??null;
  const restoring=routeAuthority?.authority===restoreGateAuthority?routeAuthority.binding:null;
  const expectedParentId=restoring?restoring.parentObjectId:
   entryParent&&routeAuthority!==gateEntryAuthority?entryParent.objectId:undefined;
  transitionBusy=true;cancelContentRequests();
  const controller=makeController(),requestId=++generation;
  const evictedResources=[];
  const onAbort=()=>controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener?.("abort",onAbort,{once:true});
  let staged=null,hierarchy=null,movementStarted=false,committed=false,gateCommitted=false,previousSelectedObjectId=null,selectionChanged=false;
  let stackEntry=null,stackPushed=false;
  try {
   if(stack.length>=maxDepth)throw new Error("OBJECT_SPACE_MAX_DEPTH");
   const targetId=String(objectId);
   if(stack.some(item=>item.objectId===targetId))throw new Error("OBJECT_SPACE_NESTED_CYCLE");
   const context=await resolveContext(targetId,controller,expectedParentId);
   if(restoring&&(context.objectRevision!==restoring.objectRevision||
      context.manifest.sourceRevision!==restoring.sourceRevision||context.sessionId!==restoring.sessionId))
    throw new Error("OBJECT_SPACE_GATE_RESTORE_BINDING_CHANGED");
   const confirmNestedContext=async()=>{
    // Prepared gates may cross parents; they still require a current target
    // revision and the same active navigation frame at every async boundary.
    await context.protectedInspection?.validate();
    if(!entryParent&&!restoring)return;
    const latest=recordFor(targetId,await resolveRecord(targetId,{signal:controller.signal,worldId,worldVersion,sessionId:context.sessionId}));
    if(controller.signal.aborted||requestId!==generation||stack.at(-1)!==entryParent)
     throw new Error("OBJECT_SPACE_ENTRY_CANCELLED");
    assertParent(latest,expectedParentId);
    if(revisionOf(latest)!==context.objectRevision)throw new Error("OBJECT_SPACE_OBJECT_REVISION_CHANGED_DURING_ENTRY");
   };
   const selectedRegion=regionId?findRegion(context.manifest,regionId):context.manifest.nodes[0];
   if(!selectedRegion)throw new Error("OBJECT_INTERIOR_REGION_NOT_FOUND");
   if(!Array.isArray(selectedRegion.content)||selectedRegion.content.length===0)throw new Error("EMPTY_OBJECT_INTERIOR_REGION");
   const predictedArtifacts=countArtifacts(context.manifest);
   evictedResources.push(...await evictResourcesFor(predictedArtifacts));
   if(mountedArtifacts+predictedArtifacts>maxMountedArtifacts)throw new Error("OBJECT_SPACE_MOUNTED_ARTIFACT_LIMIT");
   staged=await mountInterior(context.record,context.manifest,{signal:controller.signal,regionId:selectedRegion.id,staged:true,
    sessionId:context.sessionId,objectRevision:context.objectRevision,sourceRevision:context.manifest.sourceRevision??context.objectRevision});
   if(controller.signal.aborted||requestId!==generation)throw new Error("OBJECT_SPACE_CONTENT_REQUEST_STALE");
   if(!staged||!staged.entry||!staged.inside||typeof staged.dispose!=="function"||typeof staged.commit!=="function")throw new Error("OBJECT_INTERIOR_STAGING_INVALID");
   if(context.protectedInspection&&(typeof staged.mountProtectedDetail!=="function"||typeof staged.clearProtectedDetail!=="function"))throw new Error("PROTECTED_PRIVATE_SURFACE_REQUIRED");
   const artifactCount=staged.artifactCount??predictedArtifacts;
   if(artifactCount>predictedArtifacts||mountedArtifacts+artifactCount>maxMountedArtifacts)throw new Error("OBJECT_SPACE_MOUNTED_ARTIFACT_LIMIT");
   await confirmNestedContext();
   if(gateTransaction){
    if(typeof gateTransaction.commit!=="function"||typeof gateTransaction.abort!=="function"||!gateTransaction.geometry)
     throw new Error("INTERIOR_GATE_TRANSACTION_CONTRACT_REQUIRED");
    const preparedGeometry=gateTransaction.geometry,target=preparedGeometry.target,actualTarget=staged.target??staged.inside;
    if(preparedGeometry.objectId!==targetId||preparedGeometry.regionId!==selectedRegion.id||
       String(preparedGeometry.worldVersion)!==String(worldVersion)||!target||!actualTarget||
       ![target.x,target.y,target.z,actualTarget.x,actualTarget.y,actualTarget.z].every(Number.isFinite)||
       Math.hypot(target.x-actualTarget.x,target.y-actualTarget.y,target.z-actualTarget.z)>0.01)
     throw new Error("INTERIOR_GATE_PREPARED_GEOMETRY_STALE");
   }
   const parent=stack.at(-1)??null;
   const durationMs=scaleAwareDiveDuration({baseMs:staged.durationMs??850,fromScale:parent?.scale??1,toScale:staged.scale??1,reducedMotion});
   const eventType=parent?"nested-interior-entered":"interior-entered";
   const transition=waitFor(eventType,controller.signal);transition.catch(()=>{});
   const started=parent?movement.enterNestedInterior({objectId:targetId,entry:staged.entry,inside:staged.inside,target:staged.target??staged.inside,
      solids:staged.solids??[],occluders:staged.occluders??[],clearanceRadius:staged.clearanceRadius??.18,durationMs,reducedMotion}):
    movement.enterInterior({objectId:targetId,entry:staged.entry,inside:staged.inside,target:staged.target??staged.inside,
      solids:staged.solids??[],occluders:staged.occluders??[],clearanceRadius:staged.clearanceRadius??.18,durationMs,reducedMotion});
   if(!started){controller.abort();throw new Error("WORLD_MOVEMENT_REJECTED_INTERIOR_ENTRY");}
   movementStarted=true;
   await transition;
   if(controller.signal.aborted||requestId!==generation)throw new Error("OBJECT_SPACE_ENTRY_CANCELLED");
   await confirmNestedContext();
   await staged.commit?.();
   await confirmNestedContext();
   hierarchy=createObjectInteriorHierarchy({
    movement,objectId:targetId,worldId,worldVersion,objectRevision:context.objectRevision,
    sourceRevision:context.manifest.sourceRevision??context.objectRevision,sessionId:context.sessionId,
    manifest:context.manifest,gateRegistry,onChange:()=>publish("hierarchy-change"),
    onEnterGate:args=>enterGate(args.gateId,args),
    onEnterNested:({targetObjectId,targetRegionId})=>enterInside(targetObjectId,targetRegionId??null),
   });
   if(regionId)hierarchy.selectRegion(selectedRegion.id);
   const previousMovement=movement.getSnapshot();
   previousSelectedObjectId=previousMovement?.viewContext?.selectedObjectId??previousMovement?.view?.selectedObjectId??previousMovement?.selectedObjectId??null;
   movement.setSelectedObjectId?.(targetId,{publishChange:false});selectionChanged=true;
   // Stage local navigation before the durable history append. If that append
   // rejects, the catch path removes this frame and restores the previous camera.
   stackEntry={objectId:targetId,record:context.record,objectRevision:context.objectRevision,
    parentObjectId:context.parentObjectId,enteredViaAuthorizedGate:routeAuthority===gateEntryAuthority||!!restoring,
    sourceRevision:context.manifest.sourceRevision??context.objectRevision,sessionId:context.sessionId,
    previousSelectedObjectId,manifest:context.manifest,geometry:staged,hierarchy,scale:staged.scale??1,
    regionId:selectedRegion.id,artifactCount,viaGate,protectedInspection:context.protectedInspection};
   stack.push(stackEntry);stackPushed=true;mountedArtifacts+=artifactCount;touchResource(stackEntry);
   if(context.protectedInspection){context.protectedInspection.activate(()=>!destroyed&&!transitionBusy&&stack.at(-1)===stackEntry);pendingProtected=null;}
   if(gateTransaction){await gateTransaction.commit();gateCommitted=true;}
   committed=true;
   const detail={objectId:targetId,regionId:selectedRegion.id,objectRevision:context.objectRevision};
   return gateTransaction?await publishCommitted(parent?"nested-enter":"enter",detail):publish(parent?"nested-enter":"enter",detail);
  } catch(error) {
   controller.abort();
   pendingProtected?.dispose();pendingProtected=null;stackEntry?.protectedInspection?.dispose();
   if(gateTransaction&&!gateCommitted){try{await gateTransaction.abort?.();}catch{}}
   if(stackPushed&&!committed){
    const index=stack.lastIndexOf(stackEntry);
    if(index>=0)stack.splice(index,1);
    mountedArtifacts=Math.max(0,mountedArtifacts-(stackEntry?.artifactCount??0));
    if(stackEntry)resourceLru.delete(resourceKey(stackEntry));
   }
   if(movementStarted&&!committed){try{movement.rollbackInteriorEntry?.();}catch(rollbackError){
    try{onSnapshot?.(freeze({reason:"movement-rollback-error",error:String(rollbackError?.message??rollbackError)}));}catch{}
   }}
   if(selectionChanged&&!committed)movement.setSelectedObjectId?.(previousSelectedObjectId,{publishChange:false});
   try{await staged?.dispose?.();}catch{}
   if(!committed){
    hierarchy?.destroy?.();
    for(const item of evictedResources.reverse()){
     try{await remountEntry(item);}catch(restoreError){onSnapshot?.(freeze({reason:"resource-remount-error",objectId:item.objectId,error:String(restoreError?.message??restoreError)}));}
    }
   }
   throw error;
  } finally {
   releaseController(controller);externalSignal?.removeEventListener?.("abort",onAbort);transitionBusy=false;
  }
 }
 function moveInside(delta){const item=current();const moved=movement.moveInside(delta);if(moved){touchResource(item);publish("move",{objectId:item.objectId});}return moved;}
 function selectRegion(regionId){
  const item=current(),region=findRegion(item.manifest,regionId);
  if(!region)throw new Error("OBJECT_INTERIOR_REGION_NOT_FOUND");
  if(item.manifest.protected===true){if(region.id!==item.regionId)throw new Error("PROTECTED_REGION_REENTRY_REQUIRED");return getInsideSnapshot();}
  cancelContentRequests();
  item.hierarchy.selectRegion(region.id);item.regionId=region.id;touchResource(item);
  return publish("select-region",{objectId:item.objectId,regionId:region.id,objectRevision:item.objectRevision});
 }
 function openContent(contentId,{regionId=current().regionId,objectRevision=current().objectRevision,sourceRevision=current().sourceRevision??current().manifest.sourceRevision??current().objectRevision,worldVersion:requestedWorldVersion=worldVersion,sessionId:requestedSessionId=current().sessionId}={}) {
  const item=current();
  if(item.manifest.protected===true)throw new Error("PROTECTED_OBJECT_SPACE_REQUIRES_AUTHENTICATED_INSPECTION");
  const manifestSourceRevision=item.manifest.sourceRevision??item.objectRevision;
  if(objectRevision!==item.objectRevision||sourceRevision!==manifestSourceRevision||requestedWorldVersion!==worldVersion||requestedSessionId!==item.sessionId)
   throw new Error("STALE_INTERIOR_CONTENT_CONTEXT");
  const region=findRegion(item.manifest,regionId);
  if(!region||region.id!==item.regionId)throw new Error("STALE_INTERIOR_REGION");
  const content=region.content?.find(entry=>(entry.contentId??entry.id)===contentId);
  if(!content)throw new Error("OBJECT_INTERIOR_CONTENT_NOT_FOUND");
  if(content.sourceRevision!==undefined&&content.sourceRevision!==manifestSourceRevision)throw new Error("STALE_INTERIOR_CONTENT_REVISION");
  const result=freeze({objectId:item.objectId,objectRevision:item.objectRevision,sourceRevision:manifestSourceRevision,worldId,worldVersion,sessionId:item.sessionId,
   regionId:region.id,contentId,content,sourcePath:content.sourcePath??content.sourceId??null,readOnly:true});
  publish("open-content",{objectId:item.objectId,regionId:region.id,contentId,objectRevision:item.objectRevision});
  return result;
 }
 async function loadContent(contentId,{regionId=current().regionId,objectRevision=current().objectRevision,sourceRevision=current().manifest.sourceRevision??current().objectRevision,worldVersion:requestedWorldVersion=worldVersion,sessionId:requestedSessionId=current().sessionId}={}) {
  const item=current();
  if(item.manifest.protected===true)throw new Error("PROTECTED_OBJECT_SPACE_REQUIRES_AUTHENTICATED_INSPECTION");
  if(typeof resolveContentItem!=="function")return openContent(contentId,{regionId,objectRevision,worldVersion:requestedWorldVersion,sessionId:requestedSessionId});
  for(const pending of contentAborters)pending.abort();
  contentAborters.clear();
  const controller=new AbortController();contentAborters.add(controller);
  const expected={objectId:item.objectId,objectRevision:item.objectRevision,sourceRevision:item.manifest.sourceRevision??item.objectRevision,
   regionId:item.regionId,worldVersion,sessionId:item.sessionId};
  try{
   if(objectRevision!==expected.objectRevision||sourceRevision!==expected.sourceRevision||regionId!==expected.regionId||requestedWorldVersion!==expected.worldVersion||requestedSessionId!==expected.sessionId)
    throw new Error("STALE_INTERIOR_CONTENT_CONTEXT");
   const resolved=await resolveContentItem({objectId:expected.objectId,objectRevision:expected.objectRevision,sourceRevision:expected.sourceRevision,
    regionId:expected.regionId,contentId,worldVersion:expected.worldVersion,sessionId:expected.sessionId,signal:controller.signal});
   const active=stack.at(-1);
   if(controller.signal.aborted||active!==item||active.objectRevision!==expected.objectRevision||active.regionId!==expected.regionId||
      active.sessionId!==expected.sessionId||worldVersion!==expected.worldVersion)throw new Error("STALE_INTERIOR_CONTENT_REQUEST");
   if(!resolved||resolved.objectId!==expected.objectId||resolved.objectRevision!==expected.objectRevision||
      resolved.regionId!==expected.regionId||resolved.worldVersion!==expected.worldVersion||resolved.sessionId!==expected.sessionId||
      (resolved.sourceRevision!==undefined&&resolved.sourceRevision!==expected.sourceRevision)||
      (item.manifest.source==="canonical-original-seal-snapshot"&&resolved.sourceRevision!==expected.sourceRevision))
    throw new Error("STALE_INTERIOR_CONTENT_RESPONSE_BINDING");
   const resolvedContent=resolved.content??resolved;
   if((resolved.contentId??resolved.id)!==contentId && (resolvedContent.contentId??resolvedContent.id)!==contentId)
    throw new Error("OBJECT_INTERIOR_CONTENT_NOT_FOUND");
   const result=freeze({objectId:expected.objectId,objectRevision:expected.objectRevision,sourceRevision:expected.sourceRevision,
    worldId,worldVersion,sessionId:expected.sessionId,regionId:expected.regionId,contentId,content:resolvedContent,readOnly:true});
   publish("open-content",{objectId:expected.objectId,regionId:expected.regionId,contentId,objectRevision:expected.objectRevision});
   return result;
  } finally {contentAborters.delete(controller);}
 }
 async function inspectProtectedContent(contentId,{objectId,regionId,objectRevision,sourceRevision,sessionId}={}) {
  const item=current();
  if(!item.protectedInspection||transitionBusy||item.objectId!==objectId||item.regionId!==regionId||item.objectRevision!==objectRevision||item.sourceRevision!==sourceRevision||item.sessionId!==sessionId)
   throw new Error("STALE_PROTECTED_INTERIOR_SELECTION");
  return item.protectedInspection.inspect(contentId);
 }
 async function enterNested(objectId) {
  if(stack.at(-1)?.objectId===objectId)throw new Error("OBJECT_SPACE_NESTED_CYCLE");
  const existing=stack.findIndex(item=>item.objectId===objectId);
  if(existing>=0){
   while(stack.length-1>existing){const ok=await exitInside();if(!ok)throw new Error("OBJECT_SPACE_ANCESTOR_RETURN_REJECTED");}
   return getInsideSnapshot();
  }
  const parent=current(),node=parent.manifest.nodes.find(item=>item.objectRef===objectId||item.content?.objectRef===objectId||
   (Array.isArray(item.content)&&item.content.some(c=>(c.kind==="object"||c.kind==="nested-object")&&(c.objectRef??c.value?.objectId??c.value?.objectRef)===objectId)));
  if(!node)throw new Error("NESTED_OBJECT_NOT_IN_CANONICAL_INTERIOR");
  return enterInside(objectId);
 }
 async function enterGate(gateId,sourceContext={}) {
  const item=current(),session=await getSessionContext?.()??{};
  if(typeof onEnterGate!=="function")throw new Error(gateRegistry?"AUTHENTICATED_INTERIOR_GATE_HANDLER_REQUIRED":"AUTHENTICATED_INTERIOR_GATE_REGISTRY_REQUIRED");
  const sourceObjectId=sourceContext.sourceObjectId??item.objectId;
  const sourceRegionId=sourceContext.sourceRegionId??item.regionId;
  if(sourceObjectId!==item.objectId||sourceRegionId!==item.regionId)throw new Error("INTERIOR_GATE_SOURCE_CONTEXT_MISMATCH");
  const route=await onEnterGate({gateId,sourceObjectId:item.objectId,sourceRegionId:item.regionId,
   sessionId:session.sessionId??item.sessionId,principalId:session.principalId,worldId,worldVersion},{
   enterDestination:async({transition,geometry,commit,abort})=>{
    if(stack.at(-1)!==item||item.regionId!==sourceRegionId)throw new Error("STALE_INTERIOR_GATE_CONTEXT");
    if(!transition?.destination?.objectId||!transition.destination.regionId)throw new Error("INTERIOR_GATE_ROUTE_INVALID");
    const destination=transition.destination,target=geometry?.target;
    if(geometry?.objectId!==destination.objectId||geometry?.regionId!==destination.regionId||
       String(geometry?.worldVersion)!==String(worldVersion)||!target||![target.x,target.y,target.z].every(Number.isFinite)||
       typeof commit!=="function"||typeof abort!=="function")throw new Error("INTERIOR_GATE_DESTINATION_GEOMETRY_MISMATCH");
    const previousSuppression=gatePresentationSuppressed;gatePresentationSuppressed=true;
    try{
     if(destination.objectId===item.objectId&&destination.regionId!==item.regionId)
      throw new Error("INTERIOR_GATE_REGION_MOVEMENT_ADAPTER_REQUIRED");
     const ancestorIndex=stack.findIndex(entry=>entry.objectId===destination.objectId);
     if(ancestorIndex>=0){
      const savedPath=stack.slice(ancestorIndex+1).map(entry=>({objectId:entry.objectId,regionId:entry.regionId,viaGate:entry.viaGate,
       enteredViaAuthorizedGate:entry.enteredViaAuthorizedGate,objectRevision:entry.objectRevision,
       sourceRevision:entry.sourceRevision,sessionId:entry.sessionId,parentObjectId:entry.parentObjectId}));
      while(stack.length-1>ancestorIndex){const returned=await exitInside();if(!returned)throw new Error("INTERIOR_GATE_ANCESTOR_RETURN_REJECTED");}
      const ancestor=current(),previousRegion=ancestor.regionId;
      ancestor.hierarchy.selectRegion(destination.regionId);ancestor.regionId=destination.regionId;
      try{await commit();ancestor.viaGate=transition;return await publishCommitted("gate-ancestor-return",{gateId,route:transition});}
      catch(error){
       ancestor.hierarchy.selectRegion(previousRegion);ancestor.regionId=previousRegion;
       try{
        for(const saved of savedPath)await enterInside(saved.objectId,saved.regionId,{viaGate:saved.viaGate},
         saved.enteredViaAuthorizedGate?{authority:restoreGateAuthority,binding:saved}:null);
       }finally{await abort();}
       throw error;
      }
     }
     if(destination.objectId===item.objectId){
      const previousRegion=item.regionId;item.hierarchy.selectRegion(destination.regionId);item.regionId=destination.regionId;
      try{await commit();item.viaGate=transition;return await publishCommitted("gate-region-travel",{gateId,route:transition});}
      catch(error){item.hierarchy.selectRegion(previousRegion);item.regionId=previousRegion;await abort();throw error;}
     }
     return await enterInside(destination.objectId,destination.regionId,{viaGate:transition,gateTransaction:{commit,abort,geometry}},gateEntryAuthority);
    }catch(error){
     await publishCommitted("gate-rollback",{gateId,error:String(error?.message??error)});throw error;
    }finally{gatePresentationSuppressed=previousSuppression;}
   }
  });
  return route?.result??getInsideSnapshot();
 }
 async function exitInside() {
  if(transitionBusy)throw new Error("OBJECT_SPACE_TRANSITION_BUSY");
  transitionBusy=true;cancelContentRequests();
  const item=current(),nested=stack.length>1;
  const controller=makeController(),requestId=++generation;
  try{
   const type=nested?"nested-interior-exited":"interior-exited";
   const transition=waitFor(type,controller.signal);transition.catch(()=>{});
   const started=nested?movement.exitNestedInterior({reducedMotion}):movement.exitInterior({solids:item.geometry.solids??[],clearanceRadius:item.geometry.clearanceRadius??.18,reducedMotion});
   if(!started){controller.abort();return false;}
   await transition;
   if(requestId!==generation||destroyed)throw new Error("OBJECT_SPACE_EXIT_INTERRUPTED");
   stack.pop();
   if(item.geometry){mountedArtifacts=Math.max(0,mountedArtifacts-item.artifactCount);resourceLru.delete(resourceKey(item));await item.geometry.dispose?.();}
   item.hierarchy.destroy();
   movement.setSelectedObjectId?.(stack.at(-1)?.objectId??item.previousSelectedObjectId??null,{publishChange:false});
   if(nested&&stack.length&& !stack.at(-1).geometry)await remountEntry(stack.at(-1));
   return publish(nested?"nested-exit":"exit",{objectId:item.objectId});
  } catch(error) {
   movement.cancelInteriorTransition();
   throw error;
  } finally {releaseController(controller);transitionBusy=false;}
 }
 function getInsideSnapshot(){
  return freeze({schema:"matumbo.object-space-snapshot/1",inside:stack.length>0,depth:stack.length,
   objectPath:stack.map(item=>({objectId:item.objectId,regionId:item.regionId,objectRevision:item.objectRevision,
    sourceRevision:item.sourceRevision??item.objectRevision})),
   breadcrumbs:stack.map(item=>({objectId:item.objectId,label:item.record.label??item.record.name??item.objectId,regionId:item.regionId,viaGateId:item.viaGate?.destination?.viaGateId??null})),
   protected:stack.at(-1)?.manifest.protected===true,current:stack.at(-1)?.hierarchy.getSnapshot()??null,movementOwner:"world-movement",readOnlyContentProjection:true,
   mountedArtifactCount:mountedArtifacts,maxMountedArtifacts,maxDepth,manifestCacheEntries:manifestCache.size});
 }
 function destroy(){
  if(destroyed)return;generation++;invalidateProtectedInspection();if(typeof unsubscribeProtected==="function")unsubscribeProtected();
  for(const controller of aborters)controller.abort();
  for(const controller of contentAborters)controller.abort();
  aborters.clear();contentAborters.clear();transitionBusy=false;
  movement.cancelInteriorTransition?.();
  while(stack.length){
   movement.rollbackInteriorEntry?.();
   const item=stack.pop();item.hierarchy.destroy();item.geometry?.dispose?.();
  }
  mountedArtifacts=0;manifestCache.clear();resourceLru.clear();destroyed=true;
 }
 return Object.freeze({enterInside,moveInside,selectRegion,openContent,loadContent,inspectProtectedContent,invalidateProtectedInspection,enterNested,enterGate,exitInside,getInsideSnapshot,destroy,
  get depth(){return stack.length;},get mountedArtifactCount(){return mountedArtifacts;}});
}
