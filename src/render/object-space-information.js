/**
 * Canonical information projection for ObjectSpace v1.
 *
 * The ObjectSpace validator remains the public directory contract. Typed
 * resources and explicit missing-state metadata travel alongside it as a
 * source-addressed extension; no source record is rewritten or flattened.
 */
import { OBJECT_SPACE_CONTENT_SCHEMA, validateObjectSpaceContent } from "../domains/object-space.js";

const freeze = value => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") return Object.freeze(Object.fromEntries(Object.entries(value).map(([k,v])=>[k,freeze(v)])));
  return value;
};
const id = (v,n) => { if(typeof v!=="string"||!v.trim()) throw new TypeError(n+" must be a stable source ID"); return v; };
const SIX = Object.freeze([
  ["lens:writers","writers"],["lens:h2h","h2h"],["lens:form","form"],
  ["lens:transitive","transitive"],["lens:own-read","ownRead"],["lens:possession","possession"],
]);

function typedResource(item, index, ownerObjectId, sourcePath) {
  const rawKind = String(item.kind ?? item.type ?? "document").toLowerCase();
  const kind = ({
    doc:"document", file:"document", image:"media", video:"media", audio:"media",
    deed:"deed", provenance:"provenance", settlement:"settlement-commitment",
    integrity:"integrity-commitment", nested:"nested-object",
  })[rawKind] ?? rawKind;
  const allowed = new Set(["document","media","deed","provenance","settlement-commitment","integrity-commitment","nested-object","link","record"]);
  if (!allowed.has(kind)) throw new TypeError("UNSUPPORTED_CANONICAL_RESOURCE_KIND:"+kind);
  const sourceId = id(item.sourceId ?? item.id ?? item.contentId ?? item.objectId, "resource sourceId");
  return freeze({
    resourceId: id(item.resourceId ?? item.id ?? sourceId, "resourceId"),
    kind,
    ownerObjectId,
    sourceId,
    sourcePath,
    sourceRevision: item.sourceRevision ?? item.revision ?? null,
    label: String(item.label ?? item.title ?? kind),
    mediaType: item.mediaType ?? item.mimeType ?? null,
    uri: item.uri ?? item.url ?? null,
    objectRef: item.objectId ?? item.objectRef ?? null,
    present: item.present ?? ((item.value ?? item.body ?? item.summary ?? item.uri ?? item.url ?? item.objectId ?? item.objectRef) != null),
    value: item.value ?? item.body ?? item.summary ?? null,
    metadata: item.metadata ?? null,
  });
}

export function projectObjectInformation(record,{children=[]}={}) {
  if(!record||typeof record!=="object") throw new TypeError("Canonical object record required");
  const objectId=id(record.identity?.objectId??record.objectId??record.id,"objectId");
  const sourceRevision=record.revision?.aggregate??record.revision??record.worldVersion??null;
  const evidenceRoot=record.information?.evidence?.sixLenses??{};
  const semanticRegions=record.semanticSurface?.regions??[];
  const semanticById=new Map(semanticRegions.map(r=>[r.regionId,r]));
  const evidenceStates=SIX.map(([regionId,key])=>{
    const sourcePath=evidenceRoot[key]!=null?"information.evidence.sixLenses."+key
      :semanticById.has(regionId)?"semanticSurface.regions."+regionId:"information.evidence.sixLenses."+key;
    const semantic=semanticById.get(regionId);
    const value=evidenceRoot[key]??semantic?.value??semantic??null;
    const status=value?.status??semantic?.status??"present";
    const present=value!==null&&value!==undefined&&value?.present!==false
      &&!(typeof value==="object"&&value.value===null&&value.summary==null&&value.result==null)
      &&!["missing","unavailable","not-provided"].includes(String(status).toLowerCase());
    return freeze({
      id:regionId,kind:"evidence",ownerObjectId:objectId,sourceId:regionId,
      sourcePath,sourceRevision:value?.sourceRevision??value?.revision??sourceRevision,label:semantic?.label??regionId,
      present,value:present?value:null,
      status:present?status:"missing",
    });
  });
  const items=[];
  for(const [key,value] of [
    ["description",record.description??record.information?.description],
    ["summary",record.summary??record.information?.summary],
    ["metadata",record.metadata??record.information?.metadata],
  ]) {
    if(value===null||value===undefined||value==="")continue;
    if(typeof value==="object"&&!Object.keys(value).length)continue;
    items.push({kind:"evidence",id:"information:"+key,sourceId:"record."+key,label:"Object "+key,
      summary:typeof value==="string"?value:JSON.stringify(value)});
  }
  for(const item of record.information?.evidence?.items??record.evidence??[]) {
    const sourceId=item?.evidenceId??item?.id;
    if(typeof sourceId!=="string"||!sourceId.trim())continue;
    items.push({kind:"evidence",id:"evidence:"+sourceId,sourceId,
      label:String(item.label??item.title??item.kind??sourceId),...(item.summary?{summary:String(item.summary)}:{})});
  }
  for(const state of evidenceStates) {
    // The canonical ObjectSpace directory still receives a resolvable item for
    // every lens; missing state remains explicit in evidenceStates and summary.
    items.push({
      kind:"evidence",id:state.id,sourceId:state.sourceId,label:state.label,
      summary:state.present?JSON.stringify(state.value):"MISSING_SOURCE_VALUE",
    });
  }
  const historySource=record.information?.history??record.information?.event?.history??record.history??record.events??[];
  const history=[];
  for(const [index,event] of (Array.isArray(historySource)?historySource:[]).entries()) {
    if(!event||typeof event!=="object") continue;
    const eventId=event.eventId??event.id??event.receiptId;
    if(typeof eventId!=="string"||!eventId) continue;
    const occurredAt=event.occurredAt??event.at??event.timestamp;
    if(typeof occurredAt!=="string"&&typeof occurredAt!=="number") continue;
    const entry=freeze({
      kind:"history",id:"history:"+eventId,eventId,occurredAt:String(occurredAt),
      label:String(event.label??event.kind??event.type??"History event"),
      summary:event.summary??event.detail??null,
      sourcePath:"information.history["+index+"]",
      sourceRevision:event.sourceRevision??sourceRevision,
      value:event,
    });
    history.push(entry);items.push(entry);
  }
  const childRecords=Array.isArray(children)?children:[];
  const nested=childRecords.flatMap(child=>{
    const childId=child?.identity?.objectId??child?.objectId??child?.id;
    if(typeof childId!=="string"||!childId) return [];
    if(child.identity?.parentObjectId && child.identity.parentObjectId!==objectId) throw new Error("NESTED_OBJECT_PARENT_BINDING_INVALID");
    const entry=freeze({kind:"object",id:"object:"+childId,objectRef:childId,label:String(child.label??child.name??child.title??childId),
      sourcePath:"child-record:"+childId,sourceRevision:child.revision?.aggregate??null});
    items.push(entry);return [entry];
  });
  const resources=[];
  const identityValue=record.identity??{
    objectId,label:record.label??record.name??record.title??objectId,
    kind:record.kind??record.type??null,origin:record.origin??null,
    creator:record.creator??null,createdAt:record.createdAt??record.mintedAt??null,
  };
  resources.push(typedResource({id:"canonical-identity",kind:"record",label:"Canonical identity",value:identityValue,sourceRevision},0,objectId,"identity"));
  // Block World already owns typed local contents. Project those exact records
  // in place; their simulation/source labels are part of the retained value.
  // Do not infer remote evidence, child identities or executable capabilities.
  if(record.kind === "semantic-block") {
    for(const [index,item] of (Array.isArray(record.contents)?record.contents:[]).entries()) {
      if(!item || item.kind !== "semantic-block-content" || item.ownerBlockId !== objectId)
        throw new Error("SEMANTIC_BLOCK_CONTENT_OWNER_MISMATCH");
      const sourceId=id(item.id,"semantic block content ID");
      const sourcePath="contents["+index+"]";
      const resource=typedResource({id:sourceId,sourceId,kind:"record",label:item.label,
        value:item,sourceRevision},index,objectId,sourcePath);
      resources.push(resource);
      items.push({kind:"evidence",id:sourceId,sourceId,label:resource.label,
        sourcePath,present:true,summary:JSON.stringify(item)});
    }
  }
  const attached=record.information?.content??record.content??[];
  for(const [index,item] of (Array.isArray(attached)?attached:[]).entries()) {
    if(!item||typeof item!=="object") continue;
    const resource=typedResource(item,index,objectId,item.sourcePath??"information.content["+index+"]");
    resources.push(resource);
    if(resource.kind==="nested-object"&&resource.objectRef) {
      items.push({kind:"object",id:"resource-object:"+resource.resourceId,objectRef:resource.objectRef,label:resource.label});
    }
  }
  const provenance=record.information?.provenance??record.provenance??[];
  for(const [index,item] of (Array.isArray(provenance)?provenance:[provenance]).entries()) {
    const value=typeof item==="object"&&item!==null?item:{id:"provenance:"+index,value:item};
    const resource=typedResource({ ...value,kind:"provenance",id:value.id??value.deedId??"provenance:"+index,value },index,objectId,value.sourcePath??"information.provenance["+index+"]");
    resources.push(resource);
  }
  const genesisHash=record.frozenCore?.genesisHash??record.genesisHash??record.information?.genesisHash;
  if(genesisHash!==undefined&&genesisHash!==null)resources.push(typedResource({
    id:record.frozenCore?.genesisId??record.genesisId??"genesis-hash",
    kind:"integrity-commitment",label:"Genesis hash",value:genesisHash,
    sourceRevision:record.frozenCore?.sourceRevision??sourceRevision,
  },0,objectId,record.frozenCore?.genesisSourcePath??record.genesisSourcePath??"frozenCore.genesisHash"));
  for(const [path,kind,value] of [
    ["integrity","integrity-commitment",record.integrity],
    ["settlementCapsule","settlement-commitment",record.settlementCapsule],
    ["information.transformations","deed",record.information?.transformations],
  ]) {
    if(value===undefined||value===null) {
      resources.push(freeze({resourceId:"missing:"+path,kind,ownerObjectId:objectId,sourceId:"missing:"+path,sourcePath:path,sourceRevision,present:false,value:null,label:"Unavailable: "+path}));
      continue;
    }
    const values=Array.isArray(value)?value:[value];
    values.forEach((entry,index)=>resources.push(typedResource({
      id:entry?.id??entry?.deedId??entry?.commitmentId??(Array.isArray(value)?path+":"+index:path),kind,value:entry,label:entry?.label??kind,
      sourceRevision:entry?.revision??entry?.sourceRevision??sourceRevision,
    },index,objectId,entry?.sourcePath??(Array.isArray(value)?path+"["+index+"]":path))));
  }
  if(items.length===0) throw new Error("EMPTY_OBJECT_INTERIOR");
  const objectSpace=validateObjectSpaceContent({schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId,items});
  return freeze({
    schema:"matumbo.object-information-projection/2",
    objectId,sourceRevision,
    items:objectSpace.items,
    objectSpace,
    evidenceStates,
    history,
    nestedObjects:nested,
    resources,
    informationDirectory:[
      ...evidenceStates.map(x=>({id:x.id,kind:"evidence",sourcePath:x.sourcePath,present:x.present,sourceRevision:x.sourceRevision})),
      ...history.map(x=>({id:x.id,kind:"history",sourcePath:x.sourcePath,present:true,sourceRevision:x.sourceRevision})),
      ...resources.map(x=>({id:x.resourceId,kind:x.kind,sourcePath:x.sourcePath,present:x.present,sourceRevision:x.sourceRevision})),
      ...nested.map(x=>({id:x.id,kind:"nested-object",sourcePath:x.sourcePath,present:true,sourceRevision:x.sourceRevision})),
    ],
    readOnly:true,
  });
}

/** The runtime, host and receiver use one source-addressed presentation shape. */
export function objectSpacePresentationKind(kind) {
  if(["evidence","history","object"].includes(kind))return kind;
  if(kind==="nested-object"||kind==="nested-object-reference")return "object";
  if(["integrity","settlement","integrity-commitment","settlement-commitment","deed-commitments"].includes(kind))return "integrity-commitment";
  if(["collectible-title","canonical-identity","immutable-genesis","lifecycle","nested-object-index","interior-index"].includes(kind))return "record";
  if(kind==="ownership-history")return "history";
  if(["deed-index","transformation-deeds","provenance-deeds","deed","transformation-deed"].includes(kind))return "deed";
  if(kind==="provenance"||kind==="provenance-deed")return "provenance";
  if(kind==="document"||kind==="embedded-content")return "document";
  if(["media","audio","video","image"].includes(kind))return "media";
  if(kind==="link"||kind==="record")return kind;
  throw new Error("UNSUPPORTED_CANONICAL_RESOURCE_KIND:"+kind);
}

export function normalizeObjectSpacePresentationContent(items,{objectId,sourceRevision=null}={}) {
  return freeze(items.map(item=>({
    contentId:item.contentId??item.id,
    kind:item.metadata?.canonicalKind??item.kind,
    label:item.label??item.contentId??item.id,
    value:item.present===false?null:item.value??item.summary??null,
    sourcePath:item.sourcePath??item.metadata?.sourcePath??item.sourceId??("ObjectSpace.items."+(item.contentId??item.id)),
    sourceRevision:item.sourceRevision??sourceRevision,
    ownerObjectId:objectId,
    present:item.present??true,
  })));
}

export const OBJECT_SPACE_PRESENTATION_REGION_IDS=Object.freeze([
  "object:identity","object:evidence","object:history","object:nested-objects","object:provenance","object:operations",
]);

export function projectObjectInformationRegion(projection,regionId=null) {
  const resources=projection.resources.map(item=>({...item,id:item.resourceId,kind:objectSpacePresentationKind(item.kind)}));
  const evidence=projection.evidenceStates.map(item=>({...item,kind:"evidence"}));
  const history=projection.history.map(item=>({...item,kind:"history"}));
  const nested=projection.nestedObjects.map(item=>({...item,kind:"object"}));
  const all=[...evidence,...history,...nested,...resources];
  const known=new Set(all.map(item=>item.id));
  // Descriptions and ordinary evidence already belong to the ObjectSpace
  // directory. Retain those actual records alongside typed resources.
  for(const item of projection.objectSpace.items)if(!known.has(item.id))all.push(item);
  const groups={
    information:resources.filter(item=>item.kind==="record"),evidence,history,nested,
    provenance:resources.filter(item=>item.kind==="provenance"),
    operations:resources.filter(item=>["deed","integrity-commitment","document","media","link"].includes(item.kind)),
  };
  const key=({identity:"information","nested-objects":"nested","object:identity":"information",
    "object:evidence":"evidence","object:history":"history","object:nested-objects":"nested",
    "object:provenance":"provenance","object:operations":"operations"})[regionId]??regionId;
  const exact=all.find(item=>item.id===regionId);
  const items=regionId&&groups[key]?groups[key]:exact?[exact]:all;
  return freeze({
    region:{regionId:regionId??"object:information",label:regionId??"Object information",depth:1,content:items},
    items,
    content:normalizeObjectSpacePresentationContent(items,{objectId:projection.objectId,sourceRevision:projection.sourceRevision}),
  });
}

/** Preserve Elisa's typed Object-One Seal region payloads without flattening. */
export function projectOriginalSealRegions(sealSnapshot) {
  if(!sealSnapshot||typeof sealSnapshot.objectId!=="string"||!Array.isArray(sealSnapshot.interiorRegions)||sealSnapshot.interiorRegions.length!==4) {
    throw new TypeError("Canonical Original Seal snapshot with four regions required");
  }
  const expected=["seal:ring:outer","seal:ring:inner","seal:chamber","seal:core"];
  return freeze(expected.map(regionId=>{
    const region=sealSnapshot.interiorRegions.find(x=>x.regionId===regionId);
    if(!region||region.ownerObjectId!==sealSnapshot.objectId||!Array.isArray(region.content)||region.content.length===0||region.empty!==false) {
      throw new Error("ORIGINAL_SEAL_REGION_CONTENT_INVALID:"+regionId);
    }
    return {
      regionId,label:region.label,parentRegionId:region.parentRegionId,depth:region.depth,
      navigationTarget:region.navigationTarget,ownerObjectId:sealSnapshot.objectId,
      sourceRevision:sealSnapshot.revision??null,contentCount:region.content.length,empty:false,
      content:region.content.map(item=>{
        if(item.ownerObjectId!==sealSnapshot.objectId||typeof item.contentId!=="string"||typeof item.sourcePath!=="string"||typeof item.present!=="boolean") {
          throw new Error("ORIGINAL_SEAL_CONTENT_SOURCE_INVALID:"+regionId);
        }
        return freeze({
          ...item,kind:item.kind,contentId:item.contentId,sourceId:item.contentId,
          sourcePath:item.sourcePath,sourceRevision:item.sourceRevision??sealSnapshot.revision??null,
          present:item.present,value:item.present?item.value:null,
        });
      }),
    };
  }));
}
