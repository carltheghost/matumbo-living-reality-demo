/**
 * Canonical durable ObjectSpace placement policy.
 *
 * Drift is measured in the recorded anchor's parent-relative frame:
 * Dmax = 0.05 * S, where S is the largest positive component of the
 * canonical anchor's recorded local scale. Callers cannot supply S.
 *
 * Permanent relocation is persisted through an injected authoritative
 * repository using owner identity + placementRevision compare-and-swap.
 */
export const OBJECT_SPACE_PLACEMENT_SCHEMA = "matumbo.object-space-placement/1";
export const DEFAULT_OBJECT_SPACE_TOLERANCE = 0.05;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const vec = (value,label) => {
  if (!record(value) || !["x","y","z"].every(k=>Number.isFinite(value[k]))) {
    throw new TypeError(label+" must contain finite x/y/z");
  }
  return Object.freeze({x:Number(value.x),y:Number(value.y),z:Number(value.z)});
};
const positiveScale = (value,label) => {
  const result=vec(value,label);
  if([result.x,result.y,result.z].some(v=>v<=0)) throw new RangeError(label+" components must be positive");
  return result;
};
const quaternion = (value,label) => {
  if(!record(value)||!["x","y","z","w"].every(k=>Number.isFinite(value[k]))) throw new TypeError(label+" must be a finite quaternion");
  const length=Math.hypot(value.x,value.y,value.z,value.w);
  if(length<1e-12) throw new RangeError(label+" cannot be zero");
  return Object.freeze({x:value.x/length,y:value.y/length,z:value.z/length,w:value.w/length});
};
const freeze = value => {
  if(Array.isArray(value)) return Object.freeze(value.map(freeze));
  if(record(value)) return Object.freeze(Object.fromEntries(Object.entries(value).map(([k,v])=>[k,freeze(v)])));
  return value;
};
const distance = (a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const rotationDistance = (a,b)=>{
  const dot=Math.min(1,Math.abs(a.x*b.x+a.y*b.y+a.z*b.z+a.w*b.w));
  return 2*Math.acos(dot);
};
const requiredId=(value,label)=>{
  if(typeof value!=="string"||!value.trim()||value.length>256)throw new TypeError(label+" must be a bounded ID");
  return value;
};

export function createObjectSpacePlacement(input={}) {
  if(!record(input))throw new TypeError("placement record required");
  const objectId=requiredId(input.objectId,"objectId");
  const parentObjectId=input.parentObjectId==null?null:requiredId(input.parentObjectId,"parentObjectId");
  const ownerId=requiredId(input.ownerId,"ownerId");
  const anchorId=requiredId(input.anchorId,"anchorId");
  const coordinateFrame=input.coordinateFrame??"parent-relative";
  if(coordinateFrame!=="parent-relative")throw new TypeError("canonical placement must use parent-relative coordinates");
  const localTransform=freeze({
    position:vec(input.localTransform?.position??input.position,"localTransform.position"),
    rotation:quaternion(input.localTransform?.rotation??input.rotation,"localTransform.rotation"),
    scale:positiveScale(input.localTransform?.scale??input.scale,"localTransform.scale"),
  });
  const placementRevision=input.placementRevision??0;
  if(!Number.isSafeInteger(placementRevision)||placementRevision<0)throw new RangeError("placementRevision must be a non-negative safe integer");
  const tolerance=input.tolerance??DEFAULT_OBJECT_SPACE_TOLERANCE;
  if(tolerance!==DEFAULT_OBJECT_SPACE_TOLERANCE)throw new RangeError("canonical tolerance is fixed at 0.05");
  return freeze({
    schema:OBJECT_SPACE_PLACEMENT_SCHEMA,objectId,parentObjectId,ownerId,anchorId,
    coordinateFrame,localTransform,placementRevision,tolerance,
  });
}

export function scaleAwareDriftLimit(placementOrScale) {
  // Measurement always passes the canonical placement record. Scalar/vector
  // forms are retained for deterministic unit tests and compatibility helpers.
  let scale;
  if(record(placementOrScale)&&placementOrScale.schema===OBJECT_SPACE_PLACEMENT_SCHEMA) {
    scale=positiveScale(placementOrScale.localTransform?.scale,"canonical anchor scale");
  } else if(typeof placementOrScale==="number") {
    if(!Number.isFinite(placementOrScale)||placementOrScale<=0)throw new RangeError("scale must be positive and finite");
    scale={x:placementOrScale,y:placementOrScale,z:placementOrScale};
  } else if(Array.isArray(placementOrScale)) {
    if(placementOrScale.length!==3)throw new TypeError("scale vector must contain three components");
    scale=positiveScale({x:placementOrScale[0],y:placementOrScale[1],z:placementOrScale[2]},"scale vector");
  } else if(record(placementOrScale)&&["x","y","z"].every(k=>Number.isFinite(placementOrScale[k]))) {
    scale=positiveScale(placementOrScale,"scale vector");
  } else {
    throw new TypeError("canonical placement record or positive scale required");
  }
  const S=Math.max(scale.x,scale.y,scale.z);
  return DEFAULT_OBJECT_SPACE_TOLERANCE*S;
}

export function measureHomeAnchorDrift(placement, observed) {
  if(!record(placement)||placement.schema!==OBJECT_SPACE_PLACEMENT_SCHEMA)throw new TypeError("canonical placement record required");
  if(!record(observed))throw new TypeError("observed pose required");
  if((observed.parentObjectId??null)!==(placement.parentObjectId??null)) {
    return freeze({objectId:placement.objectId,status:"wrong-parent-frame",distance:null,Dmax:scaleAwareDriftLimit(placement),correction:null});
  }
  const position=vec(observed.localTransform?.position??observed.position,"observed.position");
  const rotation=quaternion(observed.localTransform?.rotation??observed.rotation,"observed.rotation");
  const scale=positiveScale(observed.localTransform?.scale??observed.scale,"observed.scale");
  const anchor=placement.localTransform;
  const d=distance(position,anchor.position);
  const Dmax=scaleAwareDriftLimit(placement);
  const angle=rotationDistance(rotation,anchor.rotation);
  const scaleDelta=Math.max(
    Math.abs(scale.x-anchor.scale.x)/anchor.scale.x,
    Math.abs(scale.y-anchor.scale.y)/anchor.scale.y,
    Math.abs(scale.z-anchor.scale.z)/anchor.scale.z,
  );
  const status=d<=Dmax && angle<=1e-3 && scaleDelta<=1e-3 ? "at-home" : "misplaced";
  return freeze({
    objectId:placement.objectId,status,distance:d,Dmax,rotationDeltaRadians:angle,
    relativeScaleDelta:scaleDelta,parentObjectId:placement.parentObjectId,
    coordinateFrame:placement.coordinateFrame,
    correction:status==="at-home"?null:freeze({
      parentObjectId:placement.parentObjectId,localTransform:placement.localTransform,
      expectedPlacementRevision:placement.placementRevision,
      policy:"owner-authorized-durable-compare-and-swap",
    }),
  });
}

/**
 * Persist a permanent relocation. The repository is the authority: it must
 * atomically verify ownerId + expected placementRevision and commit the next
 * transform/revision. A local authorization boolean is never sufficient.
 *
 * Repository contract:
 *   get(objectId) -> canonical placement record
 *   compareAndSwap({objectId,ownerId,expectedPlacementRevision,nextPlacement})
 *     -> committed canonical placement record OR throws conflict/denial.
 */
export async function authorizeAnchorRelocation({
  repository,objectId,principalId,expectedPlacementRevision,nextLocalTransform,
}={}) {
  if(!repository||typeof repository.get!=="function"||typeof repository.compareAndSwap!=="function") {
    throw new TypeError("durable authoritative placement repository is required");
  }
  requiredId(objectId,"objectId");
  const current=createObjectSpacePlacement(await repository.get(objectId));
  if(current.objectId!==objectId)throw new Error("PLACEMENT_OBJECT_ID_MISMATCH");
  if(principalId!==current.ownerId)throw new Error("PLACEMENT_OWNER_REQUIRED");
  if(expectedPlacementRevision!==current.placementRevision)throw new Error("PLACEMENT_REVISION_CONFLICT");
  const next=createObjectSpacePlacement({
    ...current,localTransform:nextLocalTransform,placementRevision:current.placementRevision+1,
  });
  const committed=await repository.compareAndSwap({
    objectId,ownerId:current.ownerId,expectedPlacementRevision:current.placementRevision,nextPlacement:next,
  });
  const persisted=createObjectSpacePlacement(committed);
  if(persisted.placementRevision!==current.placementRevision+1 ||
     persisted.objectId!==current.objectId || persisted.ownerId!==current.ownerId) {
    throw new Error("PLACEMENT_COMMIT_NOT_CONFIRMED");
  }
  return persisted;
}

/**
 * Explicit compatibility adapter for legacy ObjectSpace v1 allowedDrift.
 * Legacy axis envelopes are converted to the strict Euclidean canonical
 * policy; they never participate directly in canonical placement checks.
 */
export function adaptLegacyAllowedDrift({objectId,parentObjectId=null,ownerId,anchorId,anchorPosition,rotation={x:0,y:0,z:0,w:1},scale,allowedDrift,placementRevision=0}={}) {
  if(!record(allowedDrift)||![allowedDrift.x,allowedDrift.y,allowedDrift.z].every(v=>Number.isFinite(v)&&v>=0)) {
    throw new TypeError("legacy allowedDrift must contain finite non-negative x/y/z");
  }
  const S=Math.max(...Object.values(positiveScale(scale,"scale")));
  const Dmax=DEFAULT_OBJECT_SPACE_TOLERANCE*S;
  if(Math.hypot(allowedDrift.x,allowedDrift.y,allowedDrift.z)>Dmax+1e-12) {
    throw new RangeError("legacy per-axis drift envelope exceeds canonical Euclidean Dmax");
  }
  return createObjectSpacePlacement({
    objectId,parentObjectId,ownerId,anchorId,placementRevision,
    localTransform:{position:anchorPosition,rotation,scale},
  });
}
