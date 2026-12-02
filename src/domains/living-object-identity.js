/**
 * Canonical identity adapter for matumbo.living-object/3.1.
 *
 * New objects and coordinate-keyed legacy migrations use UUIDv7-shaped random
 * identifiers. Stable non-coordinate legacy IDs use a deterministic 128-bit
 * namespaced migration key. Coordinates are never an identity input. Imports
 * and renderer registries reject collisions.
 */
import { attachGeometryArtifact } from "./geometry-artifact-store.js";

const OBJECT_RE = /^obj_[0-9a-f]{32}$/;
const LINEAGE_RE = /^lin_[0-9a-f]{32}$/;
const COORDINATE_ID_RE = /^block:-?\d+:-?\d+:-?\d+$/;

function bytesToHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

export function createObjectId({ cryptoProvider = globalThis.crypto, now = Date.now() } = {}) {
  if (!cryptoProvider?.getRandomValues) {
    throw new Error("A cryptographically secure random source is required for new object IDs");
  }
  const bytes = new Uint8Array(16);
  cryptoProvider.getRandomValues(bytes);
  const timestamp = BigInt(Math.max(0, Math.trunc(now)));
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number((timestamp >> BigInt((5 - index) * 8)) & 0xffn);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return "obj_" + bytesToHex(bytes);
}

const migratedObjectIds = new Map();
const migratedLineageIds = new Map();

/**
 * Migration generator. The first claim for an immutable source alias creates
 * a cryptographically random UUIDv7-form ID; the alias map preserves that ID
 * for repeat reads in this process. Durable adapters must persist the mapping.
 * stableKey is never used as ID material and coordinate aliases are rejected.
 */
export function createStableObjectId(namespace, stableKey) {
  if (typeof namespace !== "string" || !namespace.trim()
      || typeof stableKey !== "string" || !stableKey.trim()) {
    throw new TypeError("namespace and immutable stableKey are required");
  }
  if (COORDINATE_ID_RE.test(stableKey)) {
    throw new TypeError("coordinate-derived identity keys are forbidden");
  }
  const key = namespace + "|" + stableKey;
  if (!migratedObjectIds.has(key)) migratedObjectIds.set(key, createObjectId());
  return migratedObjectIds.get(key);
}

export function createLineageId(namespace, stableKey) {
  if (typeof namespace !== "string" || !namespace.trim()
      || typeof stableKey !== "string" || !stableKey.trim()) {
    throw new TypeError("namespace and immutable lineage key are required");
  }
  const key = namespace + "|" + stableKey;
  if (!migratedLineageIds.has(key)) migratedLineageIds.set(key, "lin_" + createObjectId().slice(4));
  return migratedLineageIds.get(key);
}

export function isCoordinateDerivedLegacyId(value) {
  return typeof value === "string" && COORDINATE_ID_RE.test(value);
}

export function adaptLegacyIdentity(input = {}, { namespace = "legacy-entity", stableKey = null } = {}) {
  const legacyId = String(input.legacyId ?? input.id ?? "");
  if (input.identity?.objectId && OBJECT_RE.test(input.identity.objectId)) {
    return Object.freeze({
      ...input.identity,
      legacyId: input.identity.legacyId ?? (legacyId || null),
    });
  }
  const key = stableKey ?? legacyId;
  if (!key || isCoordinateDerivedLegacyId(key)) {
    throw new TypeError("Legacy identity needs a non-coordinate immutable migration key");
  }
  return Object.freeze({
    objectId: createStableObjectId(namespace, key),
    lineageId: input.identity?.lineageId && LINEAGE_RE.test(input.identity.lineageId)
      ? input.identity.lineageId
      : createLineageId(namespace, key),
    parentObjectId: input.identity?.parentObjectId ?? null,
    lineageRole: input.identity?.lineageRole ?? "root",
    legacyId: legacyId || null,
  });
}

export class ObjectIdentityRegistry {
  constructor() {
    this.byObjectId = new Map();
    this.byLegacyId = new Map();
  }

  claim(identity, legacyId = identity?.legacyId ?? null) {
    if (!identity || !OBJECT_RE.test(identity.objectId) || !LINEAGE_RE.test(identity.lineageId)) {
      throw new TypeError("A valid Object-One identity is required");
    }
    const existing = this.byObjectId.get(identity.objectId);
    if (existing && existing.lineageId !== identity.lineageId) {
      throw new Error("OBJECT_ID_COLLISION: " + identity.objectId);
    }
    if (legacyId) {
      const prior = this.byLegacyId.get(legacyId);
      if (prior && prior !== identity.objectId) {
        throw new Error("LEGACY_ID_COLLISION: " + legacyId);
      }
      this.byLegacyId.set(legacyId, identity.objectId);
    }
    this.byObjectId.set(identity.objectId, identity);
    return identity.objectId;
  }

  resolve(value) {
    const key = String(value);
    return this.byObjectId.has(key) ? key : this.byLegacyId.get(key) ?? null;
  }

  assertUnique(records) {
    const candidate = new ObjectIdentityRegistry();
    for (const record of records) candidate.claim(record.identity, record.legacyId ?? record.id);
    return true;
  }
}

export function moveObjectRecord(record, position) {
  if (!record?.identity?.objectId || !record?.transform) {
    throw new TypeError("A canonical object record is required");
  }
  if (!position || !["x", "y", "z"].every(axis => Number.isFinite(position[axis]))) {
    throw new TypeError("position must contain finite named x, y, z coordinates");
  }
  return Object.freeze({
    ...record,
    transform: Object.freeze({
      ...record.transform,
      position: Object.freeze({ x: position.x, y: position.y, z: position.z }),
      revision: record.transform.revision + 1,
    }),
  });
}

export const OBJECT_ONE_ID_PATTERNS = Object.freeze({
  objectId: OBJECT_RE.source,
  lineageId: LINEAGE_RE.source,
});


/**
 * Build one atomic parent/child data transaction when a semantic region cannot
 * be mapped to a changed surface. The caller supplies the SHA-256 digest from
 * the canonical integrity service and persists both returned records together
 * with compare-and-swap on the parent's aggregate revision.
 */
export function transferSemanticRegion(parentRecord, childRecord, regionId, informationHash, createdAt) {
  if (!parentRecord?.identity?.objectId || !childRecord?.identity?.objectId) {
    throw new TypeError("Parent and child canonical records are required");
  }
  const parentId = parentRecord.identity.objectId;
  const childId = childRecord.identity.objectId;
  if (parentId === childId) throw new Error("TRANSFORM_IDENTITY_COLLISION: child must have a new objectId");
  if (childRecord.identity.parentObjectId !== parentId
      || childRecord.identity.lineageId !== parentRecord.identity.lineageId
      || childRecord.identity.lineageRole !== "transformed-information") {
    throw new Error("TRANSFORM_LINEAGE_INVALID: child must reference parent and preserve lineage");
  }
  if (!/^sha256:[a-f0-9]{64}$/.test(informationHash ?? "")) {
    throw new TypeError("A canonical SHA-256 informationHash is required");
  }
  if (typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt))) {
    throw new TypeError("createdAt must be an ISO date-time");
  }
  const sourceIndex = parentRecord.semanticSurface?.regions?.findIndex(region => region.regionId === regionId) ?? -1;
  if (sourceIndex < 0) throw new Error("TRANSFORM_REGION_NOT_FOUND: " + regionId);
  const sourceRegion = parentRecord.semanticSurface.regions[sourceIndex];
  if (sourceRegion.status !== "active" || sourceRegion.ownerObjectId !== parentId) {
    throw new Error("TRANSFORM_REGION_NOT_ACTIVE: " + regionId);
  }
  const parent = structuredClone(parentRecord);
  const child = structuredClone(childRecord);
  child.semanticSurface ??= { ownerObjectId: childId, revision: 0, evidenceSectionOrder: parent.semanticSurface.evidenceSectionOrder, layout: parent.semanticSurface.layout, regions: [] };
  if (child.semanticSurface.ownerObjectId !== childId) throw new Error("CHILD_SURFACE_OWNER_MISMATCH");
  child.semanticSurface.regions ??= [];
  const existingChildRegion = child.semanticSurface.regions.find(region => region.regionId === regionId);
  if (existingChildRegion && (existingChildRegion.contentKey !== sourceRegion.contentKey
      || JSON.stringify(existingChildRegion.value) !== JSON.stringify(sourceRegion.value))) {
    throw new Error("TRANSFORM_REGION_CONFLICT: child already has different content for this regionId");
  }
  const activeChildRegion = {
    ...sourceRegion,
    ownerObjectId: childId,
    status: "active",
    transformedToObjectId: null,
    anchorStatus: "pending",
    topologyAnchor: null,
  };
  if (existingChildRegion) {
    Object.assign(existingChildRegion, activeChildRegion);
  } else {
    child.semanticSurface.regions.push(activeChildRegion);
  }
  const historicalParentRegion = parent.semanticSurface.regions[sourceIndex];
  Object.assign(historicalParentRegion, {
    ownerObjectId: childId,
    status: "transformed",
    transformedToObjectId: childId,
    anchorStatus: "transformed",
    topologyAnchor: null,
  });
  const transformation = {
    transformationId: "tx_" + createObjectId().slice(4),
    kind: "surface-region-to-object",
    sourceObjectId: parentId,
    sourceRegionId: regionId,
    targetObjectId: childId,
    targetRegionId: regionId,
    lineageId: parentRecord.identity.lineageId,
    informationHash,
    createdAt,
    status: "committed",
  };
  parent.information ??= {};
  parent.information.transformations ??= [];
  parent.information.transformations.push(transformation);
  parent.semanticSurface.revision += 1;
  parent.revision.aggregate += 1;
  parent.revision.information += 1;
  parent.revision.surface += 1;
  child.semanticSurface.revision += 1;
  child.revision.aggregate += 1;
  child.revision.information += 1;
  child.revision.surface += 1;
  return Object.freeze({ parent, child, transformation, requiresAtomicCommit: true });
}

/** Asynchronously prepare a canonical Object-One record before any synchronous renderer create. */
export async function prepareCanonicalGeometryRecord(objectRecord, artifactStore, geometryRequest) {
  if (!artifactStore || typeof artifactStore.createGeometryArtifact !== "function") {
    throw new TypeError("A GeometryArtifactStore-compatible store is required");
  }
  const artifactRecord = await artifactStore.createGeometryArtifact(geometryRequest);
  const record = attachGeometryArtifact(objectRecord, artifactRecord);
  const bytes = await artifactStore.get(artifactRecord.artifact.uri);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== artifactRecord.artifact.byteLength) {
    throw new Error("GEOMETRY_ARTIFACT_READBACK_FAILED");
  }
  return Object.freeze({ record, artifact: artifactRecord.artifact, topologyHash: artifactRecord.topologyHash, bytes });
}

/** Backwards-compatible name for the canonical async preparation operation. */
export async function createObjectWithGeometry(objectRecord, artifactStore, geometryRequest) {
  return prepareCanonicalGeometryRecord(objectRecord, artifactStore, geometryRequest);
}
