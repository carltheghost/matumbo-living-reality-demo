/**
 * Stage 5 endpoint parity contract. Camera authority remains the canonical
 * ViewContext; receivers are read-only observers with isolated sessions.
 */
import {validateObjectSpaceContent} from "../domains/object-space.js";

export const OBJECT_SPACE_PRESENTATION_SCHEMA="matumbo.object-space-presentation/2";

function validatePinnedViewContext(snapshot,objectIndex) {
  if(!snapshot||snapshot.schema!=="matumbo.view-context/v1"
    ||typeof snapshot.worldId!=="string"||!snapshot.worldId
    ||typeof snapshot.worldVersion!=="string"||!snapshot.worldVersion
    ||typeof snapshot.sessionId!=="string"||!snapshot.sessionId
    ||typeof snapshot.presenterId!=="string"||!snapshot.presenterId
    ||!Number.isSafeInteger(snapshot.viewRevision)||snapshot.viewRevision<0
    ||!snapshot.camera||typeof snapshot.camera!=="object"
    ||!snapshot.camera.position||!snapshot.camera.quaternion||!snapshot.camera.target
    ||![snapshot.camera.position.x,snapshot.camera.position.y,snapshot.camera.position.z,
      snapshot.camera.quaternion.x,snapshot.camera.quaternion.y,snapshot.camera.quaternion.z,snapshot.camera.quaternion.w,
      snapshot.camera.target.x,snapshot.camera.target.y,snapshot.camera.target.z].every(Number.isFinite)
    ||!["presenter","independent"].includes(snapshot.cameraMode)
    ||typeof snapshot.cameraAuthority!=="string"||!snapshot.cameraAuthority) throw new TypeError("VIEW_CONTEXT_V1_INVALID");
  const quaternionLength=Math.hypot(snapshot.camera.quaternion.x,snapshot.camera.quaternion.y,snapshot.camera.quaternion.z,snapshot.camera.quaternion.w);
  if(Math.abs(quaternionLength-1)>1e-3)throw new TypeError("VIEW_CONTEXT_CAMERA_QUATERNION_NOT_NORMALIZED");
  if(snapshot.cameraMode==="presenter"&&snapshot.cameraAuthority!==snapshot.presenterId)throw new Error("VIEW_CONTEXT_PRESENTER_AUTHORITY_MISMATCH");
  if(snapshot.cameraMode==="independent"&&(!snapshot.receiverId||snapshot.cameraAuthority!==snapshot.receiverId))throw new Error("VIEW_CONTEXT_RECEIVER_AUTHORITY_MISMATCH");
  if(!objectIndex||objectIndex.worldVersion!==snapshot.worldVersion)throw new Error("VIEW_CONTEXT_WORLD_VERSION_MISMATCH");
  const ids=objectIndex.objectIds instanceof Set?objectIndex.objectIds:new Set(objectIndex.objectIds??[]);
  if(snapshot.selectedObjectId!==null&&snapshot.selectedObjectId!==undefined&&!ids.has(snapshot.selectedObjectId))throw new Error("VIEW_CONTEXT_SELECTED_OBJECT_NOT_PINNED");
  return freeze(snapshot);
}
const freeze=v=>Array.isArray(v)?Object.freeze(v.map(freeze)):v&&typeof v==="object"?Object.freeze(Object.fromEntries(Object.entries(v).map(([k,x])=>[k,freeze(x)]))):v;
function canonical(value){
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
  return JSON.stringify(value);
}
async function digest(value){
  const bytes=new TextEncoder().encode(canonical(value));
  const subtle=globalThis.crypto?.subtle;
  if(!subtle?.digest)throw new Error("WEB_CRYPTO_DIGEST_UNAVAILABLE");
  const hash=await subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function assertInterior(interior,objectId){
  if(!interior||interior.objectId!==objectId||typeof interior.regionId!=="string"||!interior.regionId
    ||!Array.isArray(interior.content)||!interior.content.length)throw new Error("OBJECT_SPACE_PRESENTATION_EMPTY_OR_UNBOUND_INTERIOR");
  for(const item of interior.content){
    if(!item||typeof item.contentId!=="string"||typeof item.sourcePath!=="string"
      ||typeof item.present!=="boolean"||item.ownerObjectId!==objectId)throw new Error("OBJECT_SPACE_PRESENTATION_SOURCE_BINDING_INVALID");
  }
}
export async function createObjectSpacePresentationSnapshot({viewContext,objectSpace,interior,objectIndex,clearInterior=false,validateViewContext=validatePinnedViewContext}={}){
  const view=validateViewContext(viewContext,objectIndex);
  if(clearInterior===true) {
    if(objectSpace!=null||interior!=null)throw new Error("OBJECT_SPACE_PRESENTATION_CLEAR_CONTENT_MUST_BE_EMPTY");
    return freeze({schema:OBJECT_SPACE_PRESENTATION_SCHEMA,worldId:view.worldId,worldVersion:view.worldVersion,
      sessionId:view.sessionId,presenterId:view.presenterId,receiverId:view.receiverId,viewRevision:view.viewRevision,
      viewContext:view,objectSpace:null,interior:null,clearInterior:true,readOnly:true,canonicalMutation:false,
      contentDigest:await digest({objectSpace:null,interior:null})});
  }
  const content=validateObjectSpaceContent(objectSpace);
  if(view.selectedObjectId!==content.objectId)throw new Error("OBJECT_SPACE_PRESENTATION_SELECTION_MISMATCH");
  if(objectSpace.worldId&&objectSpace.worldId!==view.worldId)throw new Error("OBJECT_SPACE_PRESENTATION_WORLD_MISMATCH");
  if(objectSpace.worldVersion&&objectSpace.worldVersion!==view.worldVersion)throw new Error("OBJECT_SPACE_PRESENTATION_VERSION_MISMATCH");
  assertInterior(interior,content.objectId);
  const payload={schema:OBJECT_SPACE_PRESENTATION_SCHEMA,worldId:view.worldId,worldVersion:view.worldVersion,
    sessionId:view.sessionId,presenterId:view.presenterId,receiverId:view.receiverId,viewRevision:view.viewRevision,
    viewContext:view,objectSpace:content,interior:freeze({...interior,contentCount:interior.content.length}),readOnly:true,canonicalMutation:false};
  return freeze({...payload,contentDigest:await digest({objectSpace:content,interior:payload.interior})});
}
export async function validateObjectSpacePresentationSnapshot(snapshot,{objectIndex,expectedSessionId,expectedReceiverId,validateViewContext=validatePinnedViewContext}={}){
  if(!snapshot||snapshot.schema!==OBJECT_SPACE_PRESENTATION_SCHEMA)throw new TypeError("OBJECT_SPACE_PRESENTATION_SCHEMA_REQUIRED");
  const view=validateViewContext(snapshot.viewContext,objectIndex);
  if(snapshot.worldId!==view.worldId||snapshot.worldVersion!==view.worldVersion||snapshot.sessionId!==view.sessionId
    ||snapshot.presenterId!==view.presenterId||snapshot.receiverId!==view.receiverId
    ||snapshot.viewRevision!==view.viewRevision)throw new Error("OBJECT_SPACE_PRESENTATION_VIEW_BINDING_MISMATCH");
  if(snapshot.readOnly!==true||snapshot.canonicalMutation!==false)throw new Error("OBJECT_SPACE_PRESENTATION_RECEIVER_MUST_BE_READ_ONLY");
  if(expectedSessionId&&snapshot.sessionId!==expectedSessionId)throw new Error("OBJECT_SPACE_PRESENTATION_SESSION_MISMATCH");
  if(expectedReceiverId&&snapshot.receiverId!==expectedReceiverId)throw new Error("OBJECT_SPACE_PRESENTATION_RECEIVER_MISMATCH");
  if(snapshot.clearInterior===true) {
    if(snapshot.objectSpace!==null||snapshot.interior!==null)throw new Error("OBJECT_SPACE_PRESENTATION_CLEAR_CONTENT_MUST_BE_EMPTY");
    if(snapshot.contentDigest!==await digest({objectSpace:null,interior:null}))throw new Error("OBJECT_SPACE_PRESENTATION_CONTENT_DIGEST_MISMATCH");
    return freeze(snapshot);
  }
  const content=validateObjectSpaceContent(snapshot.objectSpace);
  assertInterior(snapshot.interior,content.objectId);
  if(content.objectId!==view.selectedObjectId)throw new Error("OBJECT_SPACE_PRESENTATION_CONTENT_BINDING_MISMATCH");
  const actual=await digest({objectSpace:content,interior:snapshot.interior});
  if(actual!==snapshot.contentDigest)throw new Error("OBJECT_SPACE_PRESENTATION_CONTENT_DIGEST_MISMATCH");
  return freeze(snapshot);
}

/** A canonical snapshot is authenticated independently for each read-only endpoint. */
export function createMultiEndpointObjectSpacePublisher({
  getViewContext,getObjectIndex,endpoints=[],onError=null,validateViewContext=validatePinnedViewContext,
}={}) {
  if(typeof getViewContext!=="function"||typeof getObjectIndex!=="function")
    throw new TypeError("Canonical ViewContext and pinned object index providers required");
  const active=new Map(),endpointState=new Map();
  let lastRevision=-1,lastSnapshot=null,publicationQueue=Promise.resolve();
  function addEndpoint(endpoint) {
    if(!endpoint||typeof endpoint.id!=="string"||!endpoint.id||typeof endpoint.bindSnapshot!=="function"
      ||typeof endpoint.publishSnapshot!=="function"||typeof endpoint.publishUpdate!=="function"
      ||typeof endpoint.verifyBinding!=="function")throw new TypeError("Authenticated endpoint adapter contract required");
    if(active.has(endpoint.id)) {
      if(active.get(endpoint.id)===endpoint)return false;
      throw new Error("DUPLICATE_PRESENTATION_ENDPOINT");
    }
    active.set(endpoint.id,endpoint);
    endpointState.set(endpoint.id,{connected:endpoint.requiresExplicitConnection!==true||endpoint.getSnapshot?.().connected===true,sessionId:null,receiverId:endpoint.id,lastDigest:null,epoch:0});
    return true;
  }
  function removeEndpoint(id){endpointState.delete(id);return active.delete(id);}
  for(const endpoint of endpoints)addEndpoint(endpoint);
  function status(id){const state=endpointState.get(id);return state?Object.freeze({...state}):null;}
  async function bindAndVerify(endpoint,snapshot) {
    const bound=await endpoint.bindSnapshot(snapshot);
    if(!bound||bound.receiverId!==endpoint.id||typeof bound.sessionId!=="string"||!bound.sessionId)
      throw new Error("ENDPOINT_AUTHENTICATED_BINDING_REQUIRED");
    const verified=await validateObjectSpacePresentationSnapshot(bound,{
      objectIndex:await getObjectIndex(),expectedSessionId:bound.sessionId,expectedReceiverId:endpoint.id,validateViewContext,
    });
    if(await endpoint.verifyBinding(snapshot,verified)!==true)throw new Error("ENDPOINT_AUTHENTICATED_HANDSHAKE_FAILED");
    const baseView=snapshot.viewContext,boundView=verified.viewContext;
    const sameViewIdentity=["worldId","worldVersion","presenterId","viewRevision","selectedObjectId"]
      .every(key=>boundView[key]===baseView[key]);
    const presenterViewPreserved=boundView.cameraMode==="presenter"
      &&boundView.cameraAuthority===baseView.cameraAuthority&&canonical(boundView.camera)===canonical(baseView.camera);
    const independentViewAuthorized=boundView.cameraMode==="independent"
      &&boundView.receiverId===endpoint.id&&boundView.cameraAuthority===endpoint.id;
    if(verified.worldId!==snapshot.worldId||verified.worldVersion!==snapshot.worldVersion
      ||verified.viewRevision!==snapshot.viewRevision||verified.contentDigest!==snapshot.contentDigest
      ||verified.clearInterior!==snapshot.clearInterior
      ||canonical(verified.objectSpace)!==canonical(snapshot.objectSpace)||canonical(verified.interior)!==canonical(snapshot.interior)
      ||!sameViewIdentity||(!presenterViewPreserved&&!independentViewAuthorized))
      throw new Error("ENDPOINT_CANONICAL_CONTENT_OR_VIEW_SUBSTITUTION");
    return verified;
  }
  async function deliver(snapshot,{update=false}={}) {
    const entries=[...active.entries()];
    const results=await Promise.allSettled(entries.map(async([id,endpoint])=>{
      const state=endpointState.get(id);
      if(!state?.connected)throw new Error("ENDPOINT_DISCONNECTED");
      const bound=await bindAndVerify(endpoint,snapshot);
      if(state.sessionId&&bound.sessionId!==state.sessionId)throw new Error("ENDPOINT_SESSION_CHANGED_REHANDSHAKE_REQUIRED");
      const result=await (update?endpoint.publishUpdate(bound):endpoint.publishSnapshot(bound));
      state.sessionId=bound.sessionId;state.receiverId=bound.receiverId;state.lastDigest=bound.contentDigest;
      return result;
    }));
    const deliveries=results.map((result,index)=>Object.freeze({endpointId:entries[index][0],
      delivered:result.status==="fulfilled",error:result.status==="rejected"?String(result.reason?.message??result.reason):null}));
    for(const delivery of deliveries)if(!delivery.delivered)try{onError?.(delivery);}catch{}
    return Object.freeze(deliveries);
  }
  function serial(operation) {
    const pending=publicationQueue.then(operation);
    publicationQueue=pending.catch(()=>{});
    return pending;
  }
  async function publishCurrent(interior,objectSpace,clearInterior=false,viewContext) {
    const snapshot=await createObjectSpacePresentationSnapshot({viewContext:await viewContext,objectSpace,interior,
      objectIndex:await getObjectIndex(),clearInterior,validateViewContext});
    if(snapshot.viewRevision<=lastRevision)throw new Error("OBJECT_SPACE_PRESENTATION_STALE_REVISION");
    lastRevision=snapshot.viewRevision;lastSnapshot=snapshot;
    const deliveries=await deliver(snapshot,{update:clearInterior});
    return Object.freeze({snapshot,deliveries,endpoints:deliveries});
  }
  // Pin the caller's view when the publication is requested. Reading it only
  // when the queue drains can bind older content to a later object/region.
  function publish(interior,objectSpace){
    let viewContext;try{viewContext=getViewContext();viewContext?.catch?.(()=>{});}catch(error){return Promise.reject(error);}
    return serial(()=>publishCurrent(interior,objectSpace,false,viewContext));
  }
  function clear(){
    let viewContext;try{viewContext=getViewContext();viewContext?.catch?.(()=>{});}catch(error){return Promise.reject(error);}
    return serial(()=>lastSnapshot?publishCurrent(null,null,true,viewContext):null);
  }
  function publishUpdate(update) {
    return serial(async()=>{
      if(!lastSnapshot)throw new Error("PRESENTATION_SNAPSHOT_REQUIRED_BEFORE_UPDATE");
      if(!update||!Number.isSafeInteger(update.viewRevision)||update.viewRevision<=lastRevision||!update.snapshot)
        throw new Error("FULL_CANONICAL_PRESENTATION_UPDATE_REQUIRED");
      const candidate=await validateObjectSpacePresentationSnapshot(update.snapshot,{objectIndex:await getObjectIndex(),validateViewContext});
      if(candidate.viewRevision!==update.viewRevision||candidate.worldId!==lastSnapshot.worldId
        ||candidate.worldVersion!==lastSnapshot.worldVersion)throw new Error("PRESENTATION_UPDATE_CONTEXT_MISMATCH");
      lastRevision=candidate.viewRevision;lastSnapshot=candidate;
      return deliver(candidate,{update:true});
    });
  }
  async function disconnect(id){const endpoint=active.get(id);if(!endpoint)return false;const state=endpointState.get(id);state.epoch++;state.connected=false;await endpoint.disconnect?.();return true;}
  function reconnect(id,{alreadyConnected=false}={}){
    const endpoint=active.get(id),state=endpointState.get(id);if(!endpoint||!state)return Promise.resolve(false);
    const epoch=state.epoch;
    // An explicit caller starts platform discovery synchronously. UI callers
    // that already connected never reopen a chooser from this queued work.
    let connectionReady;
    try{connectionReady=alreadyConnected?Promise.resolve():Promise.resolve(endpoint.reconnect?.()??endpoint.connect?.());}
    catch(error){return Promise.reject(error);}
    connectionReady.catch(()=>{});
    return serial(async()=>{
    await connectionReady;
    if(state.epoch!==epoch||active.get(id)!==endpoint)throw new Error("ENDPOINT_RECONNECT_CANCELED");
    if(alreadyConnected&&endpoint.requiresExplicitConnection&&endpoint.getSnapshot?.().connected!==true)throw new Error("ENDPOINT_DISCONNECTED");
    state.connected=true;state.sessionId=null;state.lastDigest=null;
    if(!lastSnapshot)return true;
    const bound=await bindAndVerify(endpoint,lastSnapshot);
    if(state.epoch!==epoch)throw new Error("ENDPOINT_RECONNECT_CANCELED");
    await endpoint.publishSnapshot(bound);
    if(state.epoch!==epoch)throw new Error("ENDPOINT_RECONNECT_CANCELED");
    state.sessionId=bound.sessionId;state.receiverId=bound.receiverId;state.lastDigest=bound.contentDigest;
    return true;
  });}
  return Object.freeze({publish,publishUpdate,clear,addEndpoint,removeEndpoint,disconnect,reconnect,status,
    getSnapshot:()=>Object.freeze({endpointIds:Object.freeze([...active.keys()]),lastRevision,lastDigest:lastSnapshot?.contentDigest??null})});
}

/**
 * Local read-only XR endpoint. It never starts WebXR; connect() only binds
 * presentation after the user-gesture-driven immersiveSession.start() succeeds.
 */
export function createXrObserverAdapter({immersiveSession,applySnapshot,id="local-xr-observer"}={}) {
  if(!immersiveSession||typeof immersiveSession.start!=="function"||typeof applySnapshot!=="function")
   throw new TypeError("XR observer requires the shared immersive session and snapshot applier");
  if(typeof id!=="string"||!id.trim()||id.length>128)throw new TypeError("XR observer ID required");
  let connected=false,lastSnapshot=null,pendingClear=false,lastAppliedRevision=null;
  async function bindSnapshot(snapshot){
   if(!snapshot||![OBJECT_SPACE_PRESENTATION_SCHEMA,"matumbo.object-space-presentation/1"].includes(snapshot.schema)||!snapshot.viewContext||!snapshot.sessionId||(!snapshot.clearInterior&&(!snapshot.interior||!snapshot.objectSpace)))
    throw new Error("XR_PRESENTATION_SNAPSHOT_REQUIRED");
   const viewContext=freeze({...snapshot.viewContext,receiverId:id});
   const bound=freeze({...snapshot,receiverId:id,viewContext});
   if(!snapshot.clearInterior){lastSnapshot=bound;pendingClear=false;}return bound;
  }
  async function bindUpdate(update){
   if(!lastSnapshot)throw new Error("XR_PRESENTATION_FULL_SNAPSHOT_REQUIRED");
   const viewContext=freeze({...lastSnapshot.viewContext,sessionId:lastSnapshot.sessionId,receiverId:id,
    viewRevision:update.viewRevision,selectedObjectId:update.objectId??null});
   return freeze({...update,sessionId:lastSnapshot.sessionId,receiverId:id,viewContext});
  }
  async function deliver(snapshot){
   if(!connected||!immersiveSession.active)return Object.freeze({queued:true,viewRevision:snapshot?.viewRevision??null});
   await applySnapshot(snapshot);lastAppliedRevision=snapshot?.viewRevision??null;
   return Object.freeze({applied:true,viewRevision:lastAppliedRevision});
  }
  return Object.freeze({
   id,bindSnapshot,bindUpdate,
   verifyBinding:async(_base,bound)=>Boolean(bound?.receiverId===id&&bound?.viewContext?.receiverId===id&&bound?.sessionId&&bound.sessionId===(_base.clearInterior?_base.sessionId:lastSnapshot?.sessionId)&&bound.viewContext?.sessionId===bound.sessionId),
   publishSnapshot:async snapshot=>{
    if(snapshot?.clearInterior===true){lastSnapshot=null;pendingClear=true;if(connected&&immersiveSession.active){await applySnapshot(null);pendingClear=false;lastAppliedRevision=null;}return Object.freeze({cleared:true,queued:pendingClear});}
    lastSnapshot=freeze(snapshot);pendingClear=false;return deliver(lastSnapshot);
   },
   publishUpdate:async update=>{
    if(update?.clearInterior===true){
     lastSnapshot=null;pendingClear=true;
     if(connected&&immersiveSession.active){await applySnapshot(null);pendingClear=false;lastAppliedRevision=null;return Object.freeze({cleared:true});}
     return Object.freeze({queued:true,cleared:true});
    }
    if(update?.schema===OBJECT_SPACE_PRESENTATION_SCHEMA&&update.interior&&update.objectSpace){lastSnapshot=freeze(update);pendingClear=false;return deliver(lastSnapshot);}
    if(!lastSnapshot||!Array.isArray(update?.content)||update.objectId!==lastSnapshot.interior.objectId||
       update.regionId!==lastSnapshot.interior.regionId)throw new Error("XR_PRESENTATION_FULL_SNAPSHOT_REQUIRED");
    lastSnapshot=freeze({...lastSnapshot,viewRevision:update.viewRevision,
     viewContext:{...lastSnapshot.viewContext,viewRevision:update.viewRevision},
     interior:{...lastSnapshot.interior,content:update.content,contentCount:update.content.length}});
    return deliver(lastSnapshot);
   },
   async connect(){
    if(!immersiveSession.active)throw new Error("XR_SESSION_START_REQUIRES_USER_GESTURE");
    connected=true;
    if(pendingClear){await applySnapshot(null);pendingClear=false;lastAppliedRevision=null;}
    else if(lastSnapshot)await deliver(lastSnapshot);
    return true;
   },
   async disconnect(){connected=false;return true;},
   getSnapshot(){return freeze({id,connected,active:Boolean(immersiveSession.active),pending:Boolean(pendingClear||(lastSnapshot&&(!connected||!immersiveSession.active||lastAppliedRevision!==lastSnapshot.viewRevision))),
    viewRevision:lastSnapshot?.viewRevision??null,lastAppliedRevision,localOnly:true,readOnly:true});},
  });
}
