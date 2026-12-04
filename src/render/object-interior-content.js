/**
 * Object information interiors — build interior contents from actual object
 * records, evidence, append-only history and nested child records.
 *
 * No synthetic placeholder room is generated. Missing source information is
 * represented as an explicit empty section with its source marked unavailable.
 */
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, freeze(entry)]),
  ));
  return value;
};

function text(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function safeId(value, fallback) {
  const candidate = text(value, fallback);
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(candidate) ? candidate : fallback;
}

function normalizeEvidence(evidence = []) {
  if (!Array.isArray(evidence) && evidence && typeof evidence === "object") {
    const source = evidence.sixLenses && typeof evidence.sixLenses === "object" ? evidence.sixLenses : evidence;
    evidence = Object.entries(source).map(([id,value]) => ({ id, label:id, value, source:"canonical-six-lens-record" }));
  }
  if (!Array.isArray(evidence)) return [];
  return evidence.slice(0, 128).map((item, index) => {
    const record = item && typeof item === "object" ? item : { value: item };
    return freeze({
      id: safeId(record.id ?? record.evidenceId, "evidence-" + index),
      label: text(record.label ?? record.title ?? record.kind, "Evidence " + (index + 1)).slice(0, 120),
      value: text(record.value ?? record.summary ?? record.detail ?? record.uri ?? record.hash, "Evidence value unavailable").slice(0, 2000),
      source: text(record.source ?? record.provider ?? record.origin, "source-not-specified").slice(0, 160),
      recordedAt: text(record.recordedAt ?? record.at ?? record.timestamp, "timestamp-not-recorded"),
      verification: text(record.verification ?? record.status, "not-verified"),
      contentType: "evidence",
    });
  });
}

function normalizeHistory(history = []) {
  if (!Array.isArray(history)) return [];
  return history.slice(0, 256).map((event, index) => {
    const record = event && typeof event === "object" ? event : { detail: event };
    return freeze({
      id: safeId(record.id ?? record.eventId, "history-" + index),
      label: text(record.kind ?? record.type, "History event").slice(0, 120),
      value: text(record.detail ?? record.summary ?? record.description, "No event detail recorded").slice(0, 2000),
      source: text(record.source, "object-history"),
      recordedAt: text(record.at ?? record.timestamp, "timestamp-not-recorded"),
      sequence: Number.isSafeInteger(record.seq) ? record.seq : index + 1,
      contentType: "history",
    });
  });
}

export function buildObjectInformationInterior(objectRecord, {
  children = [],
  evidence = objectRecord?.evidence ?? objectRecord?.information?.evidence ?? [],
  history = objectRecord?.history ?? objectRecord?.life?.history ?? objectRecord?.information?.history ?? [],
  provenance = objectRecord?.provenance ?? objectRecord?.information?.provenance ?? null,
} = {}) {
  if (!objectRecord || typeof objectRecord !== "object") throw new TypeError("Canonical object record required");
  const identity = objectRecord.identity?.objectId ?? objectRecord.objectId ?? objectRecord.id;
  const objectId = safeId(identity, "object-unknown");
  const label = text(objectRecord.label ?? objectRecord.name ?? objectRecord.title, objectId).slice(0, 160);
  const evidenceItems = normalizeEvidence(evidence);
  const historyItems = normalizeHistory(history);
  const childRecords = Array.isArray(children) ? children.slice(0, 128) : [];
  const childItems = childRecords.map((child, index) => freeze({
    id: safeId(child?.identity?.objectId ?? child?.objectId ?? child?.id, objectId + "-child-" + index),
    label: text(child?.label ?? child?.name ?? child?.title, "Nested object " + (index + 1)).slice(0, 160),
    kind: text(child?.kind ?? child?.type, "object"),
    relation: text(child?.identity?.lineageRole ?? child?.relation, "contained-by"),
    contentType: "nested-object",
    childObjectId: safeId(child?.identity?.objectId ?? child?.objectId ?? child?.id, objectId + "-child-" + index),
  }));
  const coreFields = Object.entries({
    identity: objectId,
    label,
    kind: objectRecord.kind ?? objectRecord.type ?? "object",
    origin: objectRecord.origin ?? objectRecord.frozenCore?.origin,
    creator: objectRecord.creator ?? objectRecord.frozenCore?.creator,
    createdAt: objectRecord.createdAt ?? objectRecord.mintedAt ?? objectRecord.frozenCore?.mintedAt,
    worldVersion: objectRecord.worldVersion,
    status: objectRecord.status ?? objectRecord.life?.stage,
  }).filter(([, value]) => value !== undefined && value !== null && value !== "");
  const sections = [
    freeze({ id: "identity", label: "Identity & origin", contentType: "information", items: coreFields.map(([key, value]) => freeze({ id: "identity-" + key, label: key, value: text(value), source: "canonical-object-record", contentType: "field" })) }),
    freeze({ id: "evidence", label: "Evidence", contentType: "evidence", items: evidenceItems, emptyReason: evidenceItems.length ? null : "No evidence is attached to this object record." }),
    freeze({ id: "history", label: "History", contentType: "history", items: historyItems, emptyReason: historyItems.length ? null : "No history events are recorded for this object." }),
    freeze({ id: "nested-objects", label: "Objects inside", contentType: "nested-objects", items: childItems, emptyReason: childItems.length ? null : "No nested object records are attached." }),
    freeze({ id: "provenance", label: "Provenance", contentType: "provenance", items: provenance ? [freeze({ id: "provenance-record", label: "Source record", value: text(provenance), source: "canonical-object-record" })] : [], emptyReason: provenance ? null : "No provenance record is attached." }),
    freeze({ id: "operations", label: "Operations", contentType: "operations", items: (Array.isArray(objectRecord.operations) ? objectRecord.operations : Array.isArray(objectRecord.actions) ? objectRecord.actions : []).map((item,index) => freeze({ id:safeId(item?.id, "operation-" + index), label:text(item?.label ?? item?.name, "Operation " + (index+1)), value:item, source:"canonical-object-record", contentType:"operation" })), emptyReason: (objectRecord.operations ?? objectRecord.actions ?? []).length ? null : "No canonical operations are attached to this object." }),
  ];
  const nodes = [{ id: "root", parentId: null, label, content: freeze({ contentType: "object-summary", items: sections }) }];
  for (const section of sections) {
    nodes.push({ id: section.id, parentId: "root", label: section.label, content: section });
    section.items.forEach((item) => {
      nodes.push({
        id: section.id + ":" + item.id,
        parentId: section.id,
        label: item.label,
        content: item,
        objectRef: item.childObjectId ?? null,
      });
    });
  }
  return freeze({
    schema: "matumbo.object-interior/v1",
    objectId,
    worldId: text(objectRecord.worldId, "world-unspecified"),
    worldVersion: text(objectRecord.worldVersion, "version-unspecified"),
    label,
    nodes,
    summary: freeze({
      evidenceCount: evidenceItems.length,
      historyCount: historyItems.length,
      nestedObjectCount: childItems.length,
      sections: sections.map((section) => ({ id: section.id, label: section.label, itemCount: section.items.length })),
    }),
    sourceAvailability: freeze({
      evidence: evidenceItems.length ? "present" : "empty",
      history: historyItems.length ? "present" : "empty",
      nestedObjects: childItems.length ? "present" : "empty",
      provenance: provenance ? "present" : "empty",
    }),
    readOnly: true,
    canonicalDataUnchanged: true,
  });
}

/** Four real Original Seal regions, populated from the actual Frozen Relic record. */
export function buildOriginalSealInterior(relic) {
  if (!relic || typeof relic !== "object" || !relic.frozenCore || !relic.life) {
    throw new TypeError("Actual Frozen Relic public view required; no synthetic seal data is accepted");
  }
  const core = relic.frozenCore;
  const life = relic.life;
  const terms = Object.entries(core.terms ?? {}).map(([key, value], index) => freeze({
    id: "term-" + index, label: key, value: text(value), source: "frozen-core", contentType: "frozen-term",
  }));
  const history = normalizeHistory(life.history);
  const annotations = (life.annotations ?? []).map((entry, index) => freeze({
    id: "annotation-" + index, label: "Annotation " + (entry.seq ?? index + 1),
    value: text(entry.note), source: "append-only-annotation", recordedAt: text(entry.at), contentType: "annotation",
  }));
  const regions = [
    freeze({
      id: "outer-ring", label: "Outer ring", contentType: "seal-region",
      items: [
        freeze({ id: "seal-name", label: "Seal name", value: text(relic.name), source: "frozen-relic-record" }),
        freeze({ id: "collection", label: "Collection", value: text(relic.collection), source: "frozen-relic-record" }),
        freeze({ id: "form", label: "Form", value: text(relic.form), source: "frozen-relic-record" }),
        freeze({ id: "edition", label: "Edition", value: "One original", source: "owner-presentation-label" }),
      ],
    }),
    freeze({
      id: "inner-ring", label: "Inner ring", contentType: "frozen-core",
      items: [
        freeze({ id: "origin", label: "Origin", value: text(core.origin), source: "frozen-core" }),
        freeze({ id: "creator", label: "Creator", value: text(core.creator), source: "frozen-core" }),
        freeze({ id: "minted-at", label: "Sealed at", value: text(core.mintedAt), source: "frozen-core" }),
        ...terms,
      ],
    }),
    freeze({
      id: "chamber", label: "Chamber", contentType: "life-history",
      items: [
        ...history,
        ...annotations,
        freeze({ id: "holder", label: "Current holder", value: text(life.holder), source: "evolving-envelope" }),
        freeze({ id: "stage", label: "Life stage", value: text(life.stage), source: "derived-life-state" }),
        freeze({ id: "patina", label: "Patina", value: text(life.patina), source: "derived-life-state" }),
        freeze({ id: "claim-status", label: "Claim status", value: life.claimed ? "claimed" : "unclaimed", source: "evolving-envelope" }),
      ],
    }),
    freeze({
      id: "core", label: "Core", contentType: "integrity-evidence",
      items: [
        freeze({ id: "genesis-hash", label: "Genesis hash", value: text(core.genesisHash), source: "frozen-core" }),
        freeze({ id: "integrity-verification", label: "Core verification", value: "Call verifyFrozenCore(relicId) against the source vault; no verification result is fabricated.", source: "verification-operation", status: "not-run" }),
        freeze({ id: "boundary", label: "Collectible boundary", value: text(relic.boundary), source: "frozen-relic-domain" }),
      ],
    }),
  ];
  const nodes = [{ id: "root", parentId: null, label: text(relic.name, "Original Seal"), content: freeze({ contentType: "seal-overview", items: [] }) }];
  for (const region of regions) {
    nodes.push({ id: region.id, parentId: "root", label: region.label, content: region });
  }
  return freeze({
    schema: "matumbo.object-interior/v1",
    objectId: safeId(relic.id, "original-seal"),
    label: text(relic.name, "Original Seal"),
    nodes,
    regions,
    summary: freeze({ regionCount: regions.length, itemCount: regions.reduce((sum, region) => sum + region.items.length, 0) }),
    readOnly: true,
    canonicalDataUnchanged: true,
  });
}
