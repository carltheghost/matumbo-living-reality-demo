/**
 * Build information-bearing interiors and verify canonical home placement.
 *
 * This module never fabricates evidence, nested children, history, or anchors.
 * It projects existing canonical object data into navigable interior regions.
 */
export const OBJECT_INTERIOR_CONTENT_SOURCE = "object-interior-content";
export const HOME_ANCHOR_SOURCE = "object-home-anchor";

const REGION_KEYS = Object.freeze([
  ["lens:writers","writers"],["lens:h2h","h2h"],["lens:form","form"],
  ["lens:transitive","transitive"],["lens:own-read","ownRead"],["lens:possession","possession"],
]);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finiteVector = value => isRecord(value) && ["x","y","z"].every(key => Number.isFinite(value[key]));
const copy = value => value == null ? null : structuredClone(value);

function evidenceRegions(record) {
  const identity = record.identity;
  const byId = new Map((record.semanticSurface?.regions ?? []).map(region => [region.regionId,region]));
  return REGION_KEYS.map(([regionId,key]) => {
    const region = byId.get(regionId);
    if (!region || region.ownerObjectId !== identity.objectId || region.sectionId !== regionId) {
      return Object.freeze({id:regionId,key,status:"missing-binding",value:null,source:"canonical-semantic-surface"});
    }
    const evidence = record.information?.evidence?.sixLenses?.[key] ?? null;
    const value = region.value ?? evidence;
    return Object.freeze({
      id:regionId,key,label:String(region.label ?? regionId),
      status:value == null ? "empty" : "present",
      value:copy(value),
      kind:region.kind ?? "evidence",
      contentKey:region.contentKey,
      source:"canonical-semantic-surface+information.evidence.sixLenses",
    });
  });
}

export function buildObjectInteriorContents(record, relatedRecords = []) {
  if (!isRecord(record) || typeof record.identity?.objectId !== "string") {
    throw new TypeError("A canonical object with identity.objectId is required");
  }
  const objectId = record.identity.objectId;
  const info = isRecord(record.information) ? record.information : {};
  const provenance = Array.isArray(info.provenance) ? info.provenance : [];
  const transformations = Array.isArray(info.transformations) ? info.transformations : [];
  const receipts = Array.isArray(info.forecastHistory?.receipts) ? info.forecastHistory.receipts : [];
  const content = Array.isArray(info.content) ? info.content : [];
  const children = relatedRecords.filter(child =>
    child?.identity?.parentObjectId === objectId && child.identity.objectId !== objectId
  );
  const regions = evidenceRegions(record);
  const sections = [
    Object.freeze({id:"identity",kind:"identity",title:record.semanticSurface?.layout?.status==="unresolved"?"Object identity · surface unresolved":"Object identity",value:Object.freeze({
      objectId, lineageId:record.identity.lineageId ?? null, kind:record.identity.kind ?? null,
      lineageRole:record.identity.lineageRole ?? null, parentObjectId:record.identity.parentObjectId ?? null,
      revision:record.revision ?? null, transform:copy(record.transform ?? null),
    })}),
    Object.freeze({id:"evidence",kind:"evidence",title:"Evidence regions",value:Object.freeze(regions)}),
    Object.freeze({id:"content",kind:"content",title:"Attached information",value:Object.freeze(content.map(copy))}),
    Object.freeze({id:"history",kind:"history",title:"History and receipts",value:Object.freeze({
      transformations:Object.freeze(transformations.map(copy)),
      receipts:Object.freeze(receipts.map(copy)),
      headReceiptId:info.forecastHistory?.headReceiptId ?? null,
    })}),
    Object.freeze({id:"provenance",kind:"provenance",title:"Provenance",value:Object.freeze(provenance.map(copy))}),
    Object.freeze({id:"nested-objects",kind:"nested-objects",title:"Nested objects",value:Object.freeze(children.map(child=>Object.freeze({
      objectId:child.identity.objectId,lineageId:child.identity.lineageId ?? null,
      kind:child.identity.kind ?? null,revision:child.revision ?? null,
      title:child.information?.content?.find?.(item=>item?.key==="title")?.value ?? child.identity.kind ?? "Nested object",
    }))) }),
  ];
  const counts = Object.freeze({
    evidencePresent:regions.filter(region=>region.status==="present").length,
    evidenceMissing:regions.filter(region=>region.status!=="present").length,
    contentItems:content.length,transformations:transformations.length,
    receipts:receipts.length,provenance:provenance.length,nestedObjects:children.length,
  });
  return Object.freeze({
    source:OBJECT_INTERIOR_CONTENT_SOURCE,objectId,sections:Object.freeze(sections),counts,
    hasInformation:counts.evidencePresent+counts.contentItems+counts.transformations+counts.receipts+counts.provenance+counts.nestedObjects>0,
    completeness:counts.evidencePresent===6?"six-regions-present":"incomplete-evidence",
  });
}

export function verifyObjectHomeAnchor(record, anchors, tolerance = 0.001) {
  if (!isRecord(record) || typeof record.identity?.objectId !== "string" || !finiteVector(record.transform?.position)) {
    throw new TypeError("Object identity and finite transform.position are required");
  }
  if (!Array.isArray(anchors) || !Number.isFinite(tolerance) || tolerance < 0) {
    throw new TypeError("Anchors must be an array and tolerance must be non-negative");
  }
  const anchor = anchors.find(item => item?.objectId === record.identity.objectId);
  if (!anchor) return Object.freeze({
    source:HOME_ANCHOR_SOURCE,objectId:record.identity.objectId,status:"missing-anchor",
    actual:copy(record.transform.position),expected:null,distance:null,correction:null,
  });
  if (!finiteVector(anchor.position)) throw new TypeError("Home anchor position must be finite");
  const actual=record.transform.position,expected=anchor.position;
  const delta={x:expected.x-actual.x,y:expected.y-actual.y,z:expected.z-actual.z};
  const distance=Math.hypot(delta.x,delta.y,delta.z);
  return Object.freeze({
    source:HOME_ANCHOR_SOURCE,objectId:record.identity.objectId,
    anchorId:anchor.anchorId ?? null,status:distance<=tolerance?"at-home":"misplaced",
    actual:copy(actual),expected:copy(expected),distance,
    correction:distance<=tolerance?null:Object.freeze({
      position:copy(expected),
      rotation:copy(record.transform.rotation),
      scale:copy(record.transform.scale),
      expectedRevision:record.transform.revision,
      policy:"owner-authorized-cas-required",
    }),
  });
}
