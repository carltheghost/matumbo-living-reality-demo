/** Pure ObjectSpace hierarchy/content adapter. No camera, zoom, float or navigation state machine. */
export const OBJECT_INTERIOR_SCHEMA="matumbo.object-interior/v1";
const isRecord=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const freeze=value=>{
 if(Array.isArray(value))return Object.freeze(value.map(freeze));
 if(isRecord(value))return Object.freeze(Object.fromEntries(Object.entries(value).map(([key,item])=>[key,freeze(item)])));
 return value;
};
const boundedId=(value,label)=>{
 if(typeof value!=="string"||!value.trim()||value.length>256)throw new TypeError(label+" must be a canonical bounded ID");
 return value;
};

/** Canonical children may be node references or Object-One content entries.
 * An arbitrary evidence payload containing an objectId is not a doorway. */
export function findNestedObjectReference(nodes,targetObjectId){
 return nodes.find(node=>node.objectRef===targetObjectId||
  (Array.isArray(node.content)?node.content.some(item=>item&&item.present!==false&&
   ["object","nested-object"].includes(item.kind)&&
   (item.objectRef===targetObjectId||item.childObjectId===targetObjectId||
    (item.kind==="nested-object"&&item.value?.objectId===targetObjectId))):
   node.content?.objectRef===targetObjectId||node.content?.childObjectId===targetObjectId));
}

export function validateObjectInteriorManifest(manifest,{objectId,worldId,worldVersion,maxNodes=256}={}) {
 if(!isRecord(manifest)||manifest.schema!==OBJECT_INTERIOR_SCHEMA||manifest.objectId!==objectId||
    manifest.worldId!==worldId||manifest.worldVersion!==worldVersion||!Array.isArray(manifest.nodes)||
    manifest.nodes.length<1||manifest.nodes.length>maxNodes)throw new Error("OBJECT_INTERIOR_MANIFEST_INVALID");
 const seen=new Set();
 const nodes=manifest.nodes.map((node,index)=>{
  if(!isRecord(node))throw new Error("OBJECT_INTERIOR_NODE_INVALID");
  const id=boundedId(node.id,"regionId");
  if(seen.has(id))throw new Error("OBJECT_INTERIOR_DUPLICATE_REGION");
  seen.add(id);
  return freeze({...node,id,parentId:node.parentId??null,index,content:node.content??null,
   objectRef:node.objectRef??null,contentRef:node.contentRef??null});
 });
 const roots=nodes.filter(node=>node.parentId===null);
 if(roots.length!==1)throw new Error("OBJECT_INTERIOR_ONE_ROOT_REQUIRED");
 const byId=new Map(nodes.map(node=>[node.id,node]));
 for(const node of nodes){
  if(node.parentId!==null&&!byId.has(node.parentId))throw new Error("OBJECT_INTERIOR_PARENT_MISSING");
  const visited=new Set([node.id]);let parent=node.parentId;
  while(parent!==null){if(visited.has(parent))throw new Error("OBJECT_INTERIOR_CYCLE");visited.add(parent);parent=byId.get(parent)?.parentId??null;}
 }
 return freeze({...manifest,nodes});
}

export function createObjectInteriorHierarchy({
 movement,objectId,worldId,worldVersion,objectRevision=0,sourceRevision=objectRevision,sessionId,manifest,
 onChange=null,onEnterNested=null,onEnterGate=null,gateRegistry=null,
}={}) {
 if(!movement||typeof movement.moveInside!=="function"||typeof movement.enterInterior!=="function"||
    typeof movement.exitInterior!=="function")throw new TypeError("Canonical #205 movement runtime is required");
 const normalized=validateObjectInteriorManifest(manifest,{objectId,worldId,worldVersion});
 const nodes=normalized.nodes,byId=new Map(nodes.map(node=>[node.id,node]));
 const children=new Map(nodes.map(node=>[node.id,nodes.filter(child=>child.parentId===node.id)]));
 const root=nodes.find(node=>node.parentId===null);
 const breadcrumbs=[freeze({objectId,regionId:root.id,label:root.label??"Object"})];
 let currentRegionId=root.id,closed=false;
 const notify=(action,detail={})=>{const snapshot=getSnapshot();try{onChange?.(freeze({action,detail,snapshot}));}catch{}return snapshot;};
 function current(){if(closed)throw new Error("OBJECT_INTERIOR_HIERARCHY_CLOSED");return byId.get(currentRegionId);}
 function selectRegion(regionId){
  boundedId(regionId,"regionId");
  const region=byId.get(regionId);if(!region)throw new Error("OBJECT_INTERIOR_REGION_NOT_FOUND");
  currentRegionId=regionId;
  breadcrumbs[breadcrumbs.length-1]=freeze({objectId,regionId,label:region.label??regionId});
  return notify("select-region",{regionId});
 }
 function openContent(contentId,{expectedObjectRevision=objectRevision,expectedSourceRevision=sourceRevision,expectedWorldVersion=worldVersion,expectedSessionId=sessionId}={}){
  if(expectedObjectRevision!==objectRevision||expectedSourceRevision!==sourceRevision||expectedWorldVersion!==worldVersion||expectedSessionId!==sessionId)
    throw new Error("STALE_INTERIOR_CONTENT_CONTEXT");
  const region=current();
  const content=Array.isArray(region.content)?region.content:[];
  const item=content.find(entry=>(entry.contentId??entry.id)===contentId);
  if(!item)throw new Error("OBJECT_INTERIOR_CONTENT_NOT_FOUND");
  if(item.sourceRevision!==undefined&&item.sourceRevision!==sourceRevision)throw new Error("STALE_INTERIOR_CONTENT_REVISION");
  return freeze({objectId,objectRevision,sourceRevision,worldId,worldVersion,sessionId,regionId:region.id,contentId,
    content:item,sourcePath:item.sourcePath??item.sourceId??null,readOnly:true});
 }
 function moveInside(delta){return movement.moveInside(delta);}
 function enterNested(targetObjectId){
  const region=current();
  const ref=findNestedObjectReference(nodes,targetObjectId);
  if(!ref)throw new Error("NESTED_OBJECT_NOT_IN_CANONICAL_INTERIOR");
  if(typeof onEnterNested!=="function")throw new Error("NESTED_OBJECT_HOST_UNAVAILABLE");
  return onEnterNested({sourceObjectId:objectId,targetObjectId,sourceRegionId:region.id,
    breadcrumbs:freeze([...breadcrumbs,freeze({objectId:targetObjectId,regionId:"root",label:targetObjectId})])});
 }
 function getGates(){
  if(!gateRegistry||typeof gateRegistry.listFor!=="function")return Object.freeze([]);
  const result=gateRegistry.listFor(objectId);
  return Array.isArray(result)?freeze(result):Object.freeze([]);
 }
 async function getGatesAsync(){
  if(!gateRegistry||typeof gateRegistry.listFor!=="function")return Object.freeze([]);
  return freeze(await gateRegistry.listFor(objectId));
 }
 async function enterGate(gateId,{principalId,sessionId:requestedSessionId=sessionId}={}){
  if(typeof onEnterGate!=="function")throw new Error("AUTHENTICATED_INTERIOR_GATE_HANDLER_REQUIRED");
  if(!principalId||!requestedSessionId)throw new Error("INTERIOR_GATE_SESSION_REQUIRED");
  return onEnterGate({gateId,sourceObjectId:objectId,sourceRegionId:current().id,principalId,sessionId:requestedSessionId,
   worldId,worldVersion});
 }
 function getSnapshot(){
  const region=current();
  return freeze({schema:OBJECT_INTERIOR_SCHEMA,objectId,objectRevision,sourceRevision,worldId,worldVersion,sessionId,
   currentRegionId,region,regionIds:nodes.map(node=>node.id),children:children.get(currentRegionId)??[],breadcrumbs:[...breadcrumbs],
   gates:getGates(),movementOwner:"world-movement"});
 }
 function destroy(){closed=true;breadcrumbs.length=0;}
 return Object.freeze({selectRegion,openContent,moveInside,enterNested,enterGate,getGates,getGatesAsync,getBreadcrumbs:()=>freeze([...breadcrumbs]),getSnapshot,destroy});
}
