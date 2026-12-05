/**
 * Canonical interior-content projection for Object-One 3.1.
 * Read-only projection: never invents evidence or mutates the source record.
 */
const freeze=value=>{
 if(Array.isArray(value))return Object.freeze(value.map(freeze));
 if(value&&typeof value==="object")return Object.freeze(Object.fromEntries(Object.entries(value).map(([k,v])=>[k,freeze(v)])));
 return value;
};
const SIX=Object.freeze([
 ["lens:writers","writers"],["lens:h2h","h2h"],["lens:form","form"],
 ["lens:transitive","transitive"],["lens:own-read","ownRead"],["lens:possession","possession"]
]);
const objectIdOf=record=>record?.identity?.objectId;
export function assertUnprotectedObjectSpaceProjection(record){
 if(record?.protected===true||record?.contentIndex?.protected===true)
  throw new Error("PROTECTED_OBJECT_SPACE_REQUIRES_AUTHENTICATED_INSPECTION");
}
export function hasInspectableSource(value,kind){
 if(value===undefined||value===null||value?.present===false)return false;
 const status=String(value?.status??"").toLowerCase();
 if(kind==="evidence"&&(["missing","unavailable","error","not-provided"].includes(status)||(typeof value==="object"&&Object.hasOwn(value,"value")&&value.value==null)))return false;
 return status!=="missing";
}
/** A lens record or region directory is not itself source content. */
export function selectInspectableEvidence(evidence,key,regions,regionId){
 const source=evidence?.[key];
 const regionIndex=Array.isArray(regions)?regions.findIndex(r=>r?.regionId===regionId):-1;
 const region=regionIndex<0?null:regions[regionIndex];
 if(source!=null){
  const actual=typeof source==="object"&&!Array.isArray(source)
   ?(Object.hasOwn(source,"value")?source.value:source.summary??source.result??null):source;
  return {value:actual!=null&&hasInspectableSource(source,"evidence")?source:null,
   sourcePath:"information.evidence.sixLenses."+key,label:region?.label??regionId};
 }
 const value=hasInspectableSource(region,"evidence")&&hasInspectableSource(region?.value,"evidence")?region.value:null;
 return {value,sourcePath:regionIndex<0?"information.evidence.sixLenses."+key:"semanticSurface.regions["+regionIndex+"].value",label:region?.label??regionId};
}
function item(contentId,kind,label,value,sourcePath,ownerObjectId){
 const present=hasInspectableSource(value,kind);
 return freeze({contentId,kind,label,value:present?value:null,sourcePath,ownerObjectId,present});
}
export const OBJECT_INTERIOR_CONTENT_SCHEMA="matumbo.object-interior-content/1";

export function buildCanonicalObjectInterior(objectRecord,{resolveChild=()=>null}={}) {
 assertUnprotectedObjectSpaceProjection(objectRecord);
 const objectId=objectIdOf(objectRecord);
 if(objectRecord?.schema!=="matumbo.living-object"||objectRecord?.version!=="3.1"||typeof objectId!=="string")throw new TypeError("canonical Object-One 3.1 record required");
 const info=objectRecord.information??{};
 const evidence=info.evidence?.sixLenses??{};
 const regions=[];
 const identity=[
  item("identity:canonical","identity","Canonical identity",objectRecord.identity,"identity",objectId),
  item("identity:transform","transform","Current transform",objectRecord.transform,"transform",objectId),
 ];
 const lenses=SIX.map(([regionId,key])=>{
  const source=selectInspectableEvidence(evidence,key,objectRecord.semanticSurface?.regions,regionId);
  return item(regionId,"evidence",source.label,source.value,source.sourcePath,objectId);
 });
 const attached=(Array.isArray(info.content)?info.content:[]).map((value,index)=>item(String(value?.id??value?.objectId??"content:"+index),value?.objectId?"nested-object":"content",String(value?.label??value?.title??value?.kind??"Attached information"),value,"information.content["+index+"]",objectId));
 const history=[
  [info.forecastHistory?.receipts,"information.forecastHistory.receipts"],
  [info.event?.history,"information.event.history"],
  [info.provenance,"information.provenance"],
 ].flatMap(([values,path])=>(Array.isArray(values)?values:[]).map((value,index)=>({value,path:path+"["+index+"]"})))
 .map(({value,path},index)=>item(String(value?.id??value?.receiptId??"history:"+index),"history",String(value?.label??value?.kind??value?.type??"History record"),value,path,objectId));
 const deeds=(Array.isArray(info.transformations)?info.transformations:[]).map((value,index)=>item(String(value?.transformationId??"deed:"+index),"deed","Transformation deed",value,"information.transformations["+index+"]",objectId));
 const resolvedChildren=resolveChild(objectId);
 const children=(Array.isArray(resolvedChildren)?resolvedChildren:[]).map(child=>{
  if(!child||(child.parentObjectId??child.identity?.parentObjectId)!==objectId)throw new Error("NESTED_OBJECT_PARENT_BINDING_INVALID");
  return item(child.identity.objectId,"nested-object",String(child.information?.event?.title??child.identity.kind),{objectId:child.identity.objectId,lineageId:child.identity.lineageId}, "child-record:"+child.identity.objectId,objectId);
 });
 const nonEmpty=(items,regionId)=>items.length?items:[item(regionId+":unavailable","unavailable","No source records available",null,"missing-source:"+regionId,objectId)];
 regions.push(
  freeze({regionId:"object:identity",label:"Identity and origin",depth:1,ownerObjectId:objectId,content:nonEmpty(identity,"object:identity")}),
  freeze({regionId:"object:evidence",label:"Six evidence lenses",depth:2,ownerObjectId:objectId,content:nonEmpty(lenses,"object:evidence")}),
  freeze({regionId:"object:history",label:"History and deeds",depth:3,ownerObjectId:objectId,content:nonEmpty([...history,...deeds],"object:history")}),
  freeze({regionId:"object:contents",label:"Nested objects and attached content",depth:4,ownerObjectId:objectId,content:nonEmpty([...attached,...children],"object:contents")}),
  freeze({regionId:"object:integrity",label:"Integrity and commitments",depth:5,ownerObjectId:objectId,content:nonEmpty([
   item("object:integrity","integrity","Integrity commitment",objectRecord.integrity,"integrity",objectId),
   item("object:settlement","settlement","Settlement commitments",objectRecord.settlementCapsule,"settlementCapsule",objectId),
   item("object:provenance","provenance","Provenance",info.provenance,"information.provenance",objectId),
  ],"object:integrity")})
 );
 return freeze({schema:OBJECT_INTERIOR_CONTENT_SCHEMA,objectId,sourceRevision:objectRecord.revision?.aggregate??null,regions:regions.map(region=>({...region,contentCount:region.content.length,empty:region.content.length===0}))});
}

export function resolveInteriorContent(content,{regionId,contentId}={}) {
 if(content?.schema!==OBJECT_INTERIOR_CONTENT_SCHEMA)throw new TypeError("canonical interior content required");
 const region=content.regions.find(x=>x.regionId===regionId);
 if(!region)throw new Error("INTERIOR_REGION_NOT_FOUND");
 const entry=region.content.find(x=>x.contentId===contentId);
 if(!entry)throw new Error("INTERIOR_CONTENT_NOT_FOUND");
 return freeze({objectId:content.objectId,regionId,content:entry,sourcePath:entry.sourcePath,present:entry.present});
}
