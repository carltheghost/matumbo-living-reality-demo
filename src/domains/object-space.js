/**
 * ObjectSpace v1 — binds canonical objects to stable places and non-empty interiors.
 * Pure validation only; world owners enforce the returned placement policy.
 */
const rec=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const id=(v,n)=>{if(typeof v!=="string"||!v.trim()||v.length>256)throw new TypeError(n+" must be a non-empty bounded ID.");return v;};
const vec=(v,n)=>{if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw new TypeError(n+" must be three finite coordinates.");return Object.freeze(v.map(Number));};
export const OBJECT_SPACE_SCHEMA="matumbo.object-space/1";
export const OBJECT_SPACE_CONTENT_SCHEMA="matumbo.object-space-content/1";
export function validateObjectConnection(c){
 if(!rec(c)||c.schema!==OBJECT_SPACE_SCHEMA)throw new TypeError("ObjectSpace connection schema is required.");
 const anchorPosition=vec(c.anchorPosition??c.position,"anchorPosition"),position=vec(c.position,"position"),allowedDrift=vec(c.allowedDrift,"allowedDrift");
 if(allowedDrift.some(v=>v<0))throw new RangeError("allowedDrift cannot be negative.");
 if(!rec(c.movePolicy)||!["fixed","owner","delegated","system"].includes(c.movePolicy.mode))throw new TypeError("Invalid movePolicy.");
 if(c.movePolicy.mode==="delegated"&&(!Array.isArray(c.movePolicy.mayMove)||!c.movePolicy.mayMove.length||c.movePolicy.mayMove.some(v=>typeof v!=="string"||!v.trim())))throw new TypeError("Delegated movement requires explicit mayMove principals.");
 if(c.movePolicy.mode!=="delegated"&&c.movePolicy.mayMove!==undefined)throw new TypeError("mayMove is only valid for delegated movement.");
 if(!rec(c.returnDestination)||!["object","anchor","world"].includes(c.returnDestination.kind))throw new TypeError("A valid returnDestination is required.");
 const destination={kind:c.returnDestination.kind};if(destination.kind!=="world")destination.id=id(c.returnDestination.id,"returnDestination.id");
 if(!["world","object-local"].includes(c.coordinateFrame??"world"))throw new TypeError("Invalid coordinateFrame.");
 return Object.freeze({schema:OBJECT_SPACE_SCHEMA,anchorId:id(c.anchorId,"anchorId"),anchorPosition,position,allowedDrift,movePolicy:Object.freeze({mode:c.movePolicy.mode,...(c.movePolicy.mode==="delegated"?{mayMove:Object.freeze([...new Set(c.movePolicy.mayMove)])}:{})}),returnDestination:Object.freeze(destination),coordinateFrame:c.coordinateFrame??"world"});
}
export function isWithinAllowedDrift(c,proposed){const v=validateObjectConnection(c),p=vec(proposed,"proposedPosition");return p.every((n,i)=>Math.abs(n-v.anchorPosition[i])<=v.allowedDrift[i]);}
export function canMoveObject(c,principal){const v=validateObjectConnection(c);return v.movePolicy.mode==="owner"?principal==="owner":v.movePolicy.mode==="system"?principal==="system":v.movePolicy.mode==="delegated"?v.movePolicy.mayMove.includes(principal):false;}
export function validateObjectSpaceContent(c){
 if(!rec(c)||c.schema!==OBJECT_SPACE_CONTENT_SCHEMA)throw new TypeError("ObjectSpace content schema is required.");
 const objectId=id(c.objectId,"objectId");if(!Array.isArray(c.items)||!c.items.length)throw new Error("EMPTY_OBJECT_INTERIOR: canonical evidence, history or nested objects are required.");
 const seen=new Set();const items=c.items.map((v,i)=>{
  if(!rec(v)||!["evidence","history","object"].includes(v.kind))throw new TypeError("Unsupported interior content item.");
  const itemId=id(v.id,"items["+i+"].id");if(seen.has(itemId))throw new Error("Duplicate interior item ID: "+itemId);seen.add(itemId);
  if(v.kind==="evidence")return Object.freeze({kind:v.kind,id:itemId,sourceId:id(v.sourceId,"sourceId"),label:id(v.label,"label"),...(v.summary?{summary:String(v.summary)}:{})});
  if(v.kind==="history")return Object.freeze({kind:v.kind,id:itemId,eventId:id(v.eventId,"eventId"),occurredAt:id(v.occurredAt,"occurredAt"),label:id(v.label,"label"),...(v.summary?{summary:String(v.summary)}:{})});
  return Object.freeze({kind:v.kind,id:itemId,objectRef:id(v.objectRef,"objectRef"),label:id(v.label,"label")});
 });
 return Object.freeze({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId,items:Object.freeze(items)});
}
export function buildObjectSpaceRecord({objectId,connection,content}={}){const c=validateObjectConnection(connection),v=validateObjectSpaceContent(content);if(v.objectId!==objectId)throw new Error("ObjectSpace content must belong to the same canonical object ID.");return Object.freeze({objectId:id(objectId,"objectId"),connection:c,content:v});}
