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
export async function createObjectSpacePresentationSnapshot({viewContext,objectSpace,interior,objectIndex,validateViewContext=validatePinnedViewContext}={}){
  const view=validateViewContext(viewContext,objectIndex);
  const content=validateObjectSpaceContent(objectSpace);
  if(view.selectedObjectId!==content.objectId)throw new Error("OBJECT_SPACE_PRESENTATION_SELECTION_MISMATCH");
  if(objectSpace.worldId&&objectSpace.worldId!==view.worldId)throw new Error("OBJECT_SPACE_PRESENTATION_WORLD_MISMATCH");
  if(objectSpace.worldVersion&&objectSpace.worldVersion!==view.worldVersion)throw new Error("OBJECT_SPACE_PRESENTATION_VERSION_MISMATCH");
  assertInterior(interior,content.objectId);
  const payload={schema:OBJECT_SPACE_PRESENTATION_SCHEMA,worldId:view.worldId,worldVersion:view.worldVersion,
    sessionId:view.sessionId,presenterId:view.presenterId,receiverId:view.receiverId,viewRevision:view.viewRevision,
    viewContext:view,objectSpace:content,interior:freeze(interior),readOnly:true,canonicalMutation:false};
  return freeze({...payload,contentDigest:await digest({objectSpace:content,interior})});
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
  const content=validateObjectSpaceContent(snapshot.objectSpace);
  assertInterior(snapshot.interior,content.objectId);
  if(content.objectId!==view.selectedObjectId)throw new Error("OBJECT_SPACE_PRESENTATION_CONTENT_BINDING_MISMATCH");
  const actual=await digest({objectSpace:content,interior:snapshot.interior});
  if(actual!==snapshot.contentDigest)throw new Error("OBJECT_SPACE_PRESENTATION_CONTENT_DIGEST_MISMATCH");
  return freeze(snapshot);
}

/**
 * Endpoints implement an authenticated bindSnapshot() handshake and transport
 * methods. This publisher verifies exact content equality after binding and
 * refuses partial/unbound updates. Transport adapters report real delivery.
 */
export function createMultiEndpointObjectSpacePublisher({getViewContext,getObjectIndex,endpoints=[],onError=null}={}){
  if(typeof getViewContext!=="function"||typeof getObjectIndex!=="function")throw new TypeError("Canonical ViewContext and pinned object index providers required");
  const active=new Map(),endpointState=new Map();let lastRevision=-1,lastSnapshot=null;
  for(const endpoint of endpoints){
    if(!endpoint||typeof endpoint.id!=="string"||!endpoint.id||typeof endpoint.bindSnapshot!=="function"
      ||typeof endpoint.publishSnapshot!=="function"||typeof endpoint.publishUpdate!=="function"
      ||typeof endpoint.verifyBinding!=="function")throw new TypeError("Authenticated endpoint adapter contract required");
    if(active.has(endpoint.id))throw new Error("DUPLICATE_PRESENTATION_ENDPOINT");
    active.set(endpoint.id,endpoint);endpointState.set(endpoint.id,{connected:true,sessionId:null,receiverId:endpoint.id,lastDigest:null});
  }
  function status(id){const state=endpointState.get(id);return Object.freeze({...state});}
  async function bindAndVerify(endpoint,snapshot){
    const bound=await endpoint.bindSnapshot(snapshot);
    if(!bound||bound.receiverId!==endpoint.id||typeof bound.sessionId!=="string"||!bound.sessionId)throw new Error("ENDPOINT_AUTHENTICATED_BINDING_REQUIRED");
    const verified=await validateObjectSpacePresentationSnapshot(bound,{objectIndex:await getObjectIndex(),expectedSessionId:bound.sessionId,expectedReceiverId:endpoint.id,validateViewContext});
    const authenticated=await endpoint.verifyBinding(snapshot,verified);
    if(authenticated!==true)throw new Error("ENDPOINT_AUTHENTICATED_HANDSHAKE_FAILED");
    const baseView=snapshot.viewContext,boundView=verified.viewContext;
    const sameViewIdentity=["worldId","worldVersion","presenterId","viewRevision","selectedObjectId"]
      .every(key=>boundView[key]===baseView[key]);
    const presenterViewPreserved=boundView.cameraMode==="presenter"
      &&boundView.cameraAuthority===baseView.cameraAuthority
      &&canonical(boundView.camera)===canonical(baseView.camera);
    const independentViewAuthorized=boundView.cameraMode==="independent"
      &&boundView.receiverId===endpoint.id&&boundView.cameraAuthority===endpoint.id;
    if(verified.worldId!==snapshot.worldId||verified.worldVersion!==snapshot.worldVersion
      ||verified.viewRevision!==snapshot.viewRevision||verified.objectSpace.objectId!==snapshot.objectSpace.objectId
      ||verified.interior.regionId!==snapshot.interior.regionId||verified.contentDigest!==snapshot.contentDigest
      ||canonical(verified.objectSpace)!==canonical(snapshot.objectSpace)
      ||canonical(verified.interior)!==canonical(snapshot.interior)
      ||!sameViewIdentity||(!presenterViewPreserved&&!independentViewAuthorized))throw new Error("ENDPOINT_CANONICAL_CONTENT_OR_VIEW_SUBSTITUTION");
    return verified;
  }
  async function publish(interior,objectSpace){
    const snapshot=await createObjectSpacePresentationSnapshot({viewContext:await getViewContext(),objectSpace,interior,objectIndex:await getObjectIndex(),validateViewContext});
    if(snapshot.viewRevision<=lastRevision)throw new Error("OBJECT_SPACE_PRESENTATION_STALE_REVISION");
    lastRevision=snapshot.viewRevision;lastSnapshot=snapshot;
    const entries=[...active.entries()];
    const results=await Promise.allSettled(entries.map(async([id,endpoint])=>{
      const state=endpointState.get(id);if(!state.connected)throw new Error("ENDPOINT_DISCONNECTED");
      const bound=await bindAndVerify(endpoint,snapshot);
      const delivered=await endpoint.publishSnapshot(bound);
      state.sessionId=bound.sessionId;state.receiverId=bound.receiverId;state.lastDigest=bound.contentDigest;
      return delivered;
    }));
    const deliveries=results.map((r,i)=>Object.freeze({endpointId:entries[i][0],delivered:r.status==="fulfilled",error:r.status==="rejected"?String(r.reason?.message??r.reason):null}));
    deliveries.forEach(d=>{if(!d.delivered)try{onError?.(d)}catch{}});
    return Object.freeze({snapshot,deliveries});
  }
  async function publishUpdate(update){
    if(!lastSnapshot)throw new Error("PRESENTATION_SNAPSHOT_REQUIRED_BEFORE_UPDATE");
    if(!update||!Number.isSafeInteger(update.viewRevision)||update.viewRevision!==lastRevision+1
      ||!update.snapshot)throw new Error("FULL_CANONICAL_PRESENTATION_UPDATE_REQUIRED");
    const candidate=await validateObjectSpacePresentationSnapshot(update.snapshot,{objectIndex:await getObjectIndex(),validateViewContext});
    if(candidate.viewRevision!==update.viewRevision||candidate.worldId!==lastSnapshot.worldId
      ||candidate.worldVersion!==lastSnapshot.worldVersion||candidate.objectSpace.objectId!==lastSnapshot.objectSpace.objectId)throw new Error("PRESENTATION_UPDATE_CONTEXT_MISMATCH");
    lastRevision=candidate.viewRevision;lastSnapshot=candidate;
    const entries=[...active.entries()];
    const results=await Promise.allSettled(entries.map(async([id,endpoint])=>{
      const state=endpointState.get(id);if(!state.connected)throw new Error("ENDPOINT_DISCONNECTED");
      const bound=await bindAndVerify(endpoint,candidate);
      if(state.sessionId&&bound.sessionId!==state.sessionId)throw new Error("ENDPOINT_SESSION_CHANGED_REHANDSHAKE_REQUIRED");
      if(bound.contentDigest!==candidate.contentDigest)throw new Error("ENDPOINT_UPDATE_CONTENT_SUBSTITUTION");
      await endpoint.publishUpdate(bound);
      state.lastDigest=bound.contentDigest;return true;
    }));
    return Object.freeze(results.map((r,i)=>Object.freeze({endpointId:entries[i][0],delivered:r.status==="fulfilled",error:r.status==="rejected"?String(r.reason?.message??r.reason):null})));
  }
  async function disconnect(id){const endpoint=active.get(id);if(!endpoint)return false;endpointState.get(id).connected=false;await endpoint.disconnect?.();return true;}
  async function reconnect(id){
    const endpoint=active.get(id);if(!endpoint||!lastSnapshot)return false;
    const state=endpointState.get(id);await endpoint.connect?.();
    state.connected=true;state.sessionId=null;state.lastDigest=null;
    const bound=await bindAndVerify(endpoint,lastSnapshot);
    await endpoint.publishSnapshot(bound);state.sessionId=bound.sessionId;state.receiverId=bound.receiverId;state.lastDigest=bound.contentDigest;
    return true;
  }
  return Object.freeze({publish,publishUpdate,disconnect,reconnect,status,getSnapshot:()=>Object.freeze({endpointIds:Object.freeze([...active.keys()]),lastRevision,lastDigest:lastSnapshot?.contentDigest??null})});
}
