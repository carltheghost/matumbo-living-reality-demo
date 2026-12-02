/**
 * Canonical identity adapter for matumbo.living-object/3.1.
 *
 * New objects use UUIDv7-shaped random identifiers. Legacy records use a
 * deterministic 128-bit namespaced migration key. Coordinates are never an
 * identity input. All imports and renderer registries must reject collisions.
 */
const OBJECT_RE = /^obj_[0-9a-f]{32}$/;
const LINEAGE_RE = /^lin_[0-9a-f]{32}$/;
const COORDINATE_ID_RE = /^block:-?\\d+:-?\\d+:-?\\d+$/;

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

function fnv128(text) {
  const prime = 0x0000000001000000000000000000013bn;
  const mask = (1n << 128n) - 1n;
  let hash = 0x6c62272e07bb014262b821756295c58dn;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(32, "0");
}

/**
 * Deterministic migration generator. stableKey must be an immutable source
 * slot or legacy identity, never a position or coordinate.
 */
export function createStableObjectId(namespace, stableKey) {
  if (typeof namespace !== "string" || !namespace.trim()
      || typeof stableKey !== "string" || !stableKey.trim()) {
    throw new TypeError("namespace and immutable stableKey are required");
  }
  if (COORDINATE_ID_RE.test(stableKey)) {
    throw new TypeError("coordinate-derived identity keys are forbidden");
  }
  return "obj_" + fnv128("matumbo.living-object/3.1|" + namespace + "|" + stableKey);
}

export function createLineageId(namespace, stableKey) {
  return "lin_" + fnv128("matumbo.lineage/3.1|" + namespace + "|" + stableKey);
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
