/**
 * ObjectSpace placement v1 — parent-relative owner-only compare-and-swap.
 *
 * This is the mutation authorization contract consumed by the canonical
 * movement/placement runtime. It does not move renderer objects itself.
 */
const rec=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const id=(v,n)=>{if(typeof v!=="string"||!v.trim()||v.length>256)throw new TypeError(n+" must be a stable bounded ID.");return v;};
const finite=(v,n)=>{if(typeof v!=="number"||!Number.isFinite(v))throw new TypeError(n+" must be finite.");return v;};
const vec=(v,n)=>{if(!rec(v))throw new TypeError(n+" must be a vector.");return Object.freeze({x:finite(v.x,n+".x"),y:finite(v.y,n+".y"),z:finite(v.z,n+".z")});};
const positiveScale=(v,n)=>{const s=vec(v,n);if(s.x<=0||s.y<=0||s.z<=0)throw new RangeError(n+" components must be positive.");return s;};
export const OBJECT_SPACE_PLACEMENT_SCHEMA="matumbo.object-space-placement/v1";
export const DEFAULT_OBJECT_SPACE_TOLERANCE=0.05;

export function createObjectSpacePlacement(record={}){
 if(!rec(record))throw new TypeError("placement record is required.");
 const parentObjectId=record.parentObjectId==null?null:id(record.parentObjectId,"parentObjectId");
 const ownerId=id(record.ownerId,"ownerId");
 const anchorId=id(record.anchorId,"anchorId");
 const position=vec(record.position,"position");\n const anchorPosition=vec(record.anchorPosition??record.position,"anchorPosition");
 const rotation=vec(record.rotation??{x:0,y:0,z:0},"rotation");
 const scale=positiveScale(record.scale??{x:1,y:1,z:1},"scale");
 const parentReferenceScale=positiveScale(record.parentReferenceScale??{x:1,y:1,z:1},"parentReferenceScale");
 const tolerance=finite(record.tolerance??DEFAULT_OBJECT_SPACE_TOLERANCE,"tolerance");
 if(tolerance<0||tolerance>1)throw new RangeError("tolerance must be between 0 and 1.");
 const placementRevision=record.placementRevision??0;
 if(!Number.isSafeInteger(placementRevision)||placementRevision<0)throw new TypeError("placementRevision must be a non-negative safe integer.");
 return Object.freeze({
  schema:OBJECT_SPACE_PLACEMENT_SCHEMA,objectId:id(record.objectId,"objectId"),parentObjectId,ownerId,anchorId,
  position,anchorPosition,rotation,scale,parentReferenceScale,tolerance,
  placementRevision,
 });
}

/** Parent-local, scale-aware drift radius: Dmax = tolerance × parent reference scale. */
export function getAllowedDriftEnvelope(placement){
 const p=createObjectSpacePlacement(placement);
 return Object.freeze({
  x:p.tolerance*p.parentReferenceScale.x,
  y:p.tolerance*p.parentReferenceScale.y,
  z:p.tolerance*p.parentReferenceScale.z,
 });
}
export function isPlacementWithinDrift(placement,proposedPosition){
 const p=createObjectSpacePlacement(placement),next=vec(proposedPosition,"proposedPosition"),limit=getAllowedDriftEnvelope(p);
 return Math.abs(next.x-p.anchorPosition.x)<=limit.x&&Math.abs(next.y-p.anchorPosition.y)<=limit.y&&Math.abs(next.z-p.anchorPosition.z)<=limit.z;
}

/**
 * Permanent relocation is owner-only and compare-and-swap. The caller persists
 * the returned immutable record atomically; stale revisions never overwrite.
 */
export function compareAndSwapObjectPlacement(current,proposal,{actorId,expectedRevision,newAnchorId}={}){
 const p=createObjectSpacePlacement(current);
 if(actorId!==p.ownerId)throw new Error("PLACEMENT_OWNER_ONLY: only the canonical owner may permanently relocate this object.");
 if(expectedRevision!==p.placementRevision)throw new Error("PLACEMENT_REVISION_CONFLICT: placement changed since the proposal was read.");
 if(!rec(proposal))throw new TypeError("placement proposal is required.");
 const position=vec(proposal.position,"proposal.position");
 const rotation=vec(proposal.rotation??p.rotation,"proposal.rotation");
 const scale=positiveScale(proposal.scale??p.scale,"proposal.scale");
 const anchorIdNext=newAnchorId??proposal.anchorId??p.anchorId;
 id(anchorIdNext,"newAnchorId");
 return Object.freeze({...p,anchorId:anchorIdNext,anchorPosition:position,position,rotation,scale,placementRevision:p.placementRevision+1});
}
