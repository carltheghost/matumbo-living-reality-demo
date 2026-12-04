/**
 * Stage 3 — canonical ObjectSpace information projection.
 *
 * Converts authoritative object records into the already-merged ObjectSpace
 * content contract. It creates no content and never treats missing values as
 * evidence. Every displayed item retains its canonical source reference.
 */
import {
  OBJECT_SPACE_CONTENT_SCHEMA,
  validateObjectSpaceContent,
} from "../domains/object-space.js";

const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, freeze(item)]),
  ));
  return value;
};
const isRecordValue = value => value !== null && typeof value === "object" && !Array.isArray(value);
const id = (value, label) => {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(label + " must be a canonical ID");
  return value.trim();
};

function evidenceItems(record) {
  const evidence = record.information?.evidence;
  const six = evidence?.sixLenses ?? {};
  const semantic = record.semanticSurface?.regions ?? [];
  const semanticById = new Map(semantic.map((region) => [region.regionId, region]));
  const canonicalIds = [
    ["lens:writers", "writers"],
    ["lens:h2h", "h2h"],
    ["lens:form", "form"],
    ["lens:transitive", "transitive"],
    ["lens:own-read", "ownRead"],
    ["lens:possession", "possession"],
  ];
  const result = [];
  for (const [regionId, key] of canonicalIds) {
    const hasSixLensContract = Object.keys(six).length > 0;
    const sixValue = six[key] ?? null;
    const semanticValue = semanticById.get(regionId) ?? null;
    const hasCanonicalValue = value => value !== null && value !== undefined &&
      value?.status !== "missing" && value?.present !== false &&
      !(isRecordValue(value) && value.value === null && value.summary == null && value.result == null);
    const value = hasCanonicalValue(sixValue) ? sixValue : semanticValue;
    const present = hasCanonicalValue(value);
    if (value === null && !hasSixLensContract) continue;
    const sourcePath = present && value === sixValue
      ? "information.evidence.sixLenses." + key
      : present ? "semanticSurface.regions." + regionId : "information.evidence.sixLenses." + key;
    result.push(freeze({
      kind: "evidence",
      id: regionId,
      sourceId: sourcePath,
      sourcePath,
      present,
      label: semanticById.get(regionId)?.label ?? regionId,
      summary: !present ? "Canonical source unavailable" : (typeof value === "string" ? value : JSON.stringify(value)),
    }));
  }
  for (const item of evidence?.items ?? record.evidence ?? []) {
    if (!item || typeof item !== "object") continue;
    const sourceId = item.evidenceId ?? item.id;
    if (typeof sourceId !== "string" || !sourceId.trim()) continue;
    result.push(freeze({
      kind: "evidence",
      id: "evidence:" + sourceId,
      sourceId,
      label: String(item.label ?? item.title ?? item.kind ?? sourceId),
      ...(item.summary ? { summary: String(item.summary) } : {}),
    }));
  }
  return result;
}

function historyItems(record) {
  const history = record.information?.history ?? record.information?.events
    ?? record.history ?? record.events ?? [];
  if (!Array.isArray(history)) return [];
  return history.flatMap((event, index) => {
    if (!event || typeof event !== "object") return [];
    const eventId = event.eventId ?? event.id;
    const occurredAt = event.occurredAt ?? event.at ?? event.timestamp;
    if (typeof eventId !== "string" || typeof occurredAt !== "string") return [];
    return [freeze({
      kind: "history",
      id: "history:" + eventId,
      eventId,
      occurredAt,
      label: String(event.label ?? event.kind ?? event.type ?? "History event"),
      ...(event.summary ?? event.detail ? { summary: String(event.summary ?? event.detail) } : {}),
      sequence: Number.isSafeInteger(event.sequence ?? event.seq) ? (event.sequence ?? event.seq) : index,
    })];
  });
}

function nestedItems(record, childRecords) {
  const children = Array.isArray(childRecords) ? childRecords : [];
  return children.flatMap((child) => {
    const childId = child?.identity?.objectId ?? child?.objectId ?? child?.id;
    if (typeof childId !== "string" || !childId.trim()) return [];
    return [freeze({
      kind: "object",
      id: "object:" + childId,
      objectRef: childId,
      label: String(child.label ?? child.name ?? child.title ?? childId),
    })];
  });
}

/** Build non-empty ObjectSpace content from source-backed evidence/history/children. */
export function projectObjectInformation(record, { children = [] } = {}) {
  if (!record || typeof record !== "object") throw new TypeError("Canonical object record required");
  const objectId = id(record.identity?.objectId ?? record.objectId ?? record.id, "objectId");
  const items = [
    ...evidenceItems(record),
    ...historyItems(record),
    ...nestedItems(record, children),
  ];
  const information = record.information ?? {};
  const addCanonicalText = (idValue,label,value,sourceId) => {
    if (typeof value === "string" && value.trim() && !items.some(item=>item.id===idValue)) {
      items.push(freeze({kind:"evidence",id:idValue,sourceId,label,summary:value.trim()}));
    }
  };
  addCanonicalText("information:description","Object description",record.description??information.description,"record.description");
  addCanonicalText("information:summary","Object summary",record.summary??information.summary,"record.summary");
  const metadata=record.metadata??information.metadata;
  if(metadata&&typeof metadata==="object"&&Object.keys(metadata).length&&!items.some(item=>item.id==="information:metadata")){
    items.push(freeze({kind:"evidence",id:"information:metadata",sourceId:"record.metadata",label:"Object metadata",summary:JSON.stringify(metadata)}));
  }
  for (const [index, item] of (information.content ?? []).entries()) {
    if (!item || typeof item !== "object") continue;
    const childId = item.objectId ?? item.objectRef;
    if (typeof childId === "string" && childId.trim()) {
      items.push(freeze({
        kind: "object", id: "content-object:" + childId, objectRef: childId,
        label: String(item.label ?? item.title ?? childId),
      }));
    } else if (typeof item.id === "string" && item.id.trim()) {
      // ObjectSpace v1 has no arbitrary blob kind. Keep only source-addressable
      // evidence/history/object records; unsupported content is not fabricated.
      if (item.kind === "evidence" && item.sourceId) {
        items.push(freeze({ kind: "evidence", id: "content-evidence:" + item.id, sourceId: item.sourceId, label: String(item.label ?? item.id) }));
      }
    }
  }
  if (!items.length) throw new Error("EMPTY_OBJECT_INTERIOR: no canonical evidence, history or nested objects are available");
  const content = validateObjectSpaceContent({
    schema: OBJECT_SPACE_CONTENT_SCHEMA,
    objectId,
    items,
  });
  return freeze({
    ...content,
    sourceObjectId: objectId,
    worldId: record.worldId ?? record.identity?.worldId ?? null,
    worldVersion: record.worldVersion ?? record.identity?.worldVersion ?? null,
    readOnly: true,
  });
}

/** Build the Original Seal's four region projections from Elisa's canonical contract. */
export function projectOriginalSealRegions(sealSnapshot) {
  if (!sealSnapshot || typeof sealSnapshot.objectId !== "string"
      || !Array.isArray(sealSnapshot.interiorRegions) || sealSnapshot.interiorRegions.length !== 4) {
    throw new TypeError("Canonical Original Seal snapshot with four regions required");
  }
  const expected = ["seal:ring:outer", "seal:ring:inner", "seal:chamber", "seal:core"];
  const seen = new Set();
  return freeze(expected.map((regionId) => {
    const region = sealSnapshot.interiorRegions.find((item) => item.regionId === regionId);
    if (!region || region.ownerObjectId !== sealSnapshot.objectId || region.empty !== false
        || !Array.isArray(region.content) || region.contentCount !== region.content.length
        || region.contentCount < 1) {
      throw new Error("ORIGINAL_SEAL_REGION_CONTENT_INVALID:" + regionId);
    }
    if (seen.has(regionId)) throw new Error("ORIGINAL_SEAL_REGION_DUPLICATE");
    seen.add(regionId);
    for (const item of region.content) {
      if (item.ownerObjectId !== sealSnapshot.objectId || typeof item.contentId !== "string"
          || typeof item.sourcePath !== "string" || typeof item.present !== "boolean") {
        throw new Error("ORIGINAL_SEAL_CONTENT_SOURCE_INVALID:" + regionId);
      }
    }
    return freeze({
      regionId,
      label: region.label,
      parentRegionId: region.parentRegionId,
      depth: region.depth,
      navigationTarget: region.navigationTarget,
      ownerObjectId: sealSnapshot.objectId,
      content: region.content,
      contentCount: region.contentCount,
      empty: false,
    });
  }));
}
