/**
 * Canonical object interior descriptors and collision-safe navigation helpers.
 * Descriptors are presentation geometry derived from canonical object records;
 * they never create or mutate canonical records.
 */
export const OBJECT_INTERIOR_SCHEMA = "matumbo.object-interior/v1";
export const SEAL_INTERIOR_SPEC = Object.freeze({
  schema: OBJECT_INTERIOR_SCHEMA,
  archetype: "seal-coin",
  geometry: Object.freeze({
    outerRadius: 2.4,
    outerTubeRadius: 0.24,
    innerRadius: 1.62,
    innerTubeRadius: 0.18,
    chamberRadius: 1.38,
    chamberDepth: 1.15,
    entryRadius: 0.46,
    entryAngleRadians: Math.PI / 2,
    ringCount: 2,
    innerDetailCount: 12,
  }),
  navigation: Object.freeze({
    entryOffset: Object.freeze({ x: 0, y: 0, z: 2.05 }),
    chamberTarget: Object.freeze({ x: 0, y: 0, z: 0 }),
    clearanceRadius: 0.18,
    transitionMs: 900,
    exitTransitionMs: 760,
    cameraMode: "interior-orbit",
  }),
  materials: Object.freeze({
    outer: "brushed-metal",
    inner: "engraved-metal",
    chamber: "translucent-enamel",
    detail: "inset-relief",
  }),
});

const ARCHETYPE_DEFAULTS = Object.freeze({
  room: Object.freeze({ radius: 4.2, height: 3.2, entryRadius: 1.0, clearanceRadius: 0.3 }),
  relic: Object.freeze({ radius: 2.8, height: 2.4, entryRadius: 0.72, clearanceRadius: 0.2 }),
  arena: Object.freeze({ radius: 8.0, height: 5.0, entryRadius: 1.8, clearanceRadius: 0.45 }),
  seal: SEAL_INTERIOR_SPEC.geometry,
  "seal-coin": SEAL_INTERIOR_SPEC.geometry,
  object: Object.freeze({ radius: 2.5, height: 2.5, entryRadius: 0.65, clearanceRadius: 0.2 }),
});

export function createObjectInteriorDescriptor(record = {}) {
  if (!record || typeof record !== "object" || typeof record.id !== "string" || !record.id.trim()) {
    throw new TypeError("canonical object record with a stable id is required");
  }
  const declared = record.interior && typeof record.interior === "object" ? record.interior : {};
  const archetype = String(declared.archetype ?? record.interiorType ?? record.type ?? "object").toLowerCase();
  const defaults = ARCHETYPE_DEFAULTS[archetype] ?? ARCHETYPE_DEFAULTS.object;
  const geometry = { ...defaults, ...(declared.geometry ?? {}) };
  const navigation = {
    ...SEAL_INTERIOR_SPEC.navigation,
    ...(declared.navigation ?? {}),
  };
  for (const [key, value] of Object.entries(geometry)) {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      throw new TypeError(`interior geometry ${key} must be a positive finite number`);
    }
  }
  return Object.freeze({
    schema: OBJECT_INTERIOR_SCHEMA,
    objectId: record.id,
    worldVersion: String(record.worldVersion ?? ""),
    archetype,
    geometry: Object.freeze(geometry),
    navigation: Object.freeze(navigation),
    canonicalRecordUnchanged: true,
    simulation: true,
    externalNetwork: false,
    worldMutation: false,
  });
}

/**
 * Segment-vs-sphere sweep used for navigation clearance checks.
 * Solids are world-space spheres supplied by the canonical geometry adapter.
 */
export function isInteriorPathClear(from, to, solids = [], clearanceRadius = 0.18) {
  const values = [from?.x, from?.y, from?.z, to?.x, to?.y, to?.z, clearanceRadius];
  if (!values.every(Number.isFinite) || clearanceRadius < 0) {
    throw new TypeError("path endpoints and clearance radius must be finite");
  }
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const lengthSq = dx * dx + dy * dy + dz * dz;
  for (const solid of solids) {
    if (!solid || ![solid.x, solid.y, solid.z, solid.radius].every(Number.isFinite) || solid.radius < 0) {
      throw new TypeError("solid collision spheres require finite coordinates and non-negative radius");
    }
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1,
      ((solid.x - from.x) * dx + (solid.y - from.y) * dy + (solid.z - from.z) * dz) / lengthSq));
    const px = from.x + t * dx, py = from.y + t * dy, pz = from.z + t * dz;
    const distance = Math.hypot(solid.x - px, solid.y - py, solid.z - pz);
    if (distance < solid.radius + clearanceRadius) return false;
  }
  return true;
}

export function createInteriorTransition({ from, to, durationMs = 900, reducedMotion = false } = {}) {
  if (!from || !to || ![from.x, from.y, from.z, to.x, to.y, to.z].every(Number.isFinite)) {
    throw new TypeError("transition endpoints must be finite 3D points");
  }
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new TypeError("durationMs must be positive");
  const duration = reducedMotion ? Math.min(160, durationMs) : durationMs;
  return Object.freeze({
    from: Object.freeze({ x: from.x, y: from.y, z: from.z }),
    to: Object.freeze({ x: to.x, y: to.y, z: to.z }),
    durationMs: duration,
    sample(elapsedMs) {
      const t = Math.max(0, Math.min(1, elapsedMs / duration));
      const eased = t * t * (3 - 2 * t);
      return Object.freeze({
        x: from.x + (to.x - from.x) * eased,
        y: from.y + (to.y - from.y) * eased,
        z: from.z + (to.z - from.z) * eased,
        complete: t >= 1,
      });
    },
  });
}

export default Object.freeze({
  OBJECT_INTERIOR_SCHEMA,
  SEAL_INTERIOR_SPEC,
  createObjectInteriorDescriptor,
  isInteriorPathClear,
  createInteriorTransition,
});

export const INTERIOR_CONTENT_SCHEMA = "matumbo.interior-content/v1";

/**
 * Normalize an object's own information into navigable interior regions.
 * Source data remains attached to the canonical record; this is a read-only
 * presentation index, not a second content store.
 */
export function createInteriorContentIndex(record = {}) {
  if (!record || typeof record.id !== "string" || !record.id.trim()) {
    throw new TypeError("canonical object record with a stable id is required");
  }
  const asArray = (value) => Array.isArray(value) ? value : [];
  const sixLenses = record.information?.evidence?.sixLenses ?? record.semanticSurface?.regions ?? null;
  const lensEvidence = sixLenses && typeof sixLenses === "object" && !Array.isArray(sixLenses)
    ? Object.entries(sixLenses).map(([id,value]) => ({ id, label:id, value, sourcePath:`information.evidence.sixLenses.${id}` }))
    : asArray(sixLenses);
  const evidence = asArray(record.evidence ?? record.evidenceRecords).length
    ? asArray(record.evidence ?? record.evidenceRecords) : lensEvidence;
  const history = asArray(record.history ?? record.events ?? record.revisions ?? record.life?.history ?? record.information?.history);
  const nested = asArray(record.contents ?? record.children ?? record.nestedObjects);
  const identity = {
    objectId: record.identity?.objectId ?? record.id,
    label: record.name ?? record.title ?? record.label ?? null,
    type: record.type ?? record.kind ?? null,
    lineageId: record.identity?.lineageId ?? record.lineageId ?? null,
    origin: record.origin ?? record.frozenCore?.origin ?? null,
    creator: record.creator ?? record.frozenCore?.creator ?? null,
  };
  const information = { ...identity, ...(record.information && typeof record.information === "object" ? record.information : {}),
    ...(record.description ? { description:record.description } : {}),
    ...(record.metadata ? { metadata:record.metadata } : {}) };
  const hasValue = value => {
    if (value === null || value === undefined || value === "") return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.values(value).some(hasValue);
    return true;
  };
  const hasInformation = Object.entries(information).some(([key,value]) => key !== "objectId" && hasValue(value));
  const provenance = record.provenance ?? record.information?.provenance ?? null;
  const operations = asArray(record.operations ?? record.actions);
  const regions = [
    { id: "information", label: "Identity & information", kind: "information", entries: hasInformation ? [information] : [] },
    { id: "evidence", label: "Evidence", kind: "evidence", entries: evidence },
    { id: "history", label: "History", kind: "history", entries: history },
    { id: "nested", label: "Nested objects", kind: "nested", entries: nested },
    { id: "provenance", label: "Provenance", kind: "provenance", entries: provenance ? [provenance] : [] },
    { id: "operations", label: "Operations", kind: "operations", entries: operations },
  ].map((region) => {
    const entries = region.entries.filter((entry) => entry !== null && entry !== undefined).map((entry,index) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry) && (entry.id || entry.evidenceId || entry.eventId)) {
        return Object.freeze({ ...entry, id:String(entry.id ?? entry.evidenceId ?? entry.eventId) });
      }
      if (region.id === "nested" && entry && typeof entry === "object" && entry.id) return Object.freeze({ ...entry, id:String(entry.id) });
      return Object.freeze({ id:`${region.id}:${index}`, value:entry });
    });
    return Object.freeze({ ...region, entries:Object.freeze(entries), count:entries.length });
  });
  return Object.freeze({
    schema: INTERIOR_CONTENT_SCHEMA,
    objectId: record.id,
    worldVersion: String(record.worldVersion ?? ""),
    regions: Object.freeze(regions),
    totalEntries: regions.reduce((sum, region) => sum + region.count, 0),
    empty: regions.every((region) => region.count === 0),
    source: "canonical-record",
    readOnly: true,
  });
}
