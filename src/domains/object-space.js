/**
 * ObjectSpace v1 — canonical object/place binding and interior-content contract.
 * This module is pure validation/normalization; placement enforcement belongs
 * to the world owner. It never moves an object or invents evidence.
 */
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const id = (v, label) => { if (typeof v !== "string" || !v.trim() || v.length > 256) throw new TypeError(`${label} must be a non-empty bounded ID.`); return v; };
const vector3 = (v, label) => { if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw new TypeError(`${label} must be three finite coordinates.`); return Object.freeze(v.map(Number)); };
const nonnegative3 = (v, label) => { const out=vector3(v,label); if(out.some(n=>n<0))throw new RangeError(`${label} cannot be negative.`);return out; };

export const OBJECT_SPACE_SCHEMA = "matumbo.object-space/1";
export const OBJECT_SPACE_CONTENT_SCHEMA = "matumbo.object-space-content/1";

/**
 * Connection contract binds an object to an authored anchor/place.
 * allowedDrift is a per-axis maximum absolute displacement from anchorPosition.
 * movePolicy is explicit; callers cannot infer authority from proximity.
 */
export function validateObjectConnection(connection) {
  if (!isRecord(connection) || connection.schema !== OBJECT_SPACE_SCHEMA) throw new TypeError("ObjectSpace connection schema is required.");
  const anchorId = id(connection.anchorId, "anchorId");
  const position = vector3(connection.position, "position");
  const allowedDrift = nonnegative3(connection.allowedDrift, "allowedDrift");
  const anchorPosition = vector3(connection.anchorPosition ?? connection.position, "anchorPosition");
  const movePolicy = connection.movePolicy;
  if (!isRecord(movePolicy) || !["fixed", "owner", "delegated", "system"].includes(movePolicy.mode)) throw new TypeError("movePolicy.mode must be fixed, owner, delegated or system.");
  if (movePolicy.mode === "delegated" && (!Array.isArray(movePolicy.mayMove) || !movePolicy.mayMove.length || movePolicy.mayMove.some(x=>typeof x!=="string"||!x.trim()))) throw new TypeError("Delegated movement requires explicit mayMove principals.");
  if (movePolicy.mode !== "delegated" && movePolicy.mayMove !== undefined) throw new TypeError("mayMove is valid only for delegated movement.");
  const returnDestination = connection.returnDestination;
  if (!isRecord(returnDestination)) throw new TypeError("returnDestination is required.");
  const returnKind = returnDestination.kind;
  if (!["object", "anchor", "world"].includes(returnKind)) throw new TypeError("returnDestination.kind must be object, anchor or world.");
  const returnId = returnKind === "world" ? null : id(returnDestination.id, "returnDestination.id");
  const frame = connection.coordinateFrame ?? "world";
  if (!["world", "object-local", "parent-local"].includes(frame)) throw new TypeError("coordinateFrame must be world, object-local or parent-local.");
  const scale = connection.scale === undefined ? Object.freeze([1,1,1]) : nonnegative3(connection.scale, "scale");
  if (scale.some(value => value <= 0)) throw new RangeError("scale components must be positive.");
  const toleranceFraction = connection.toleranceFraction ?? 0.05;
  if (!Number.isFinite(toleranceFraction) || toleranceFraction < 0) throw new RangeError("toleranceFraction must be non-negative.");
  const ownerId = connection.ownerId == null ? null : id(connection.ownerId, "ownerId");
  const parentObjectId = connection.parentObjectId == null ? null : id(connection.parentObjectId, "parentObjectId");
  const placementRevision = connection.placementRevision ?? 0;
  if (!Number.isSafeInteger(placementRevision) || placementRevision < 0) throw new RangeError("placementRevision must be a non-negative safe integer.");
  return Object.freeze({
    schema: OBJECT_SPACE_SCHEMA, anchorId, anchorPosition, position, allowedDrift, scale, toleranceFraction,
    parentObjectId, ownerId, placementRevision,
    movePolicy: Object.freeze({ mode: movePolicy.mode, ...(movePolicy.mode==="delegated"?{mayMove:Object.freeze([...new Set(movePolicy.mayMove)])}:{}) }),
    returnDestination: Object.freeze({ kind:returnKind, ...(returnId?{id:returnId}:{}) }),
    coordinateFrame: frame,
  });
}

/** Return true only when a proposed position stays inside the anchor drift envelope. */
export function isWithinAllowedDrift(connection, proposedPosition) {
  const c = validateObjectConnection(connection);
  const proposed = vector3(proposedPosition, "proposedPosition");
  return proposed.every((value, axis) => Math.abs(value - c.anchorPosition[axis]) <= c.allowedDrift[axis]);
}

/** Determine whether a principal may move the object; placement enforcement consumes this. */
export function canMoveObject(connection, principalId) {
  const c = validateObjectConnection(connection);
  switch (c.movePolicy.mode) {
    case "fixed": return false;
    case "owner": return principalId === (c.ownerId ?? "owner");
    case "system": return principalId === "system";
    case "delegated": return c.movePolicy.mayMove.includes(principalId);
    default: return false;
  }
}

/**
 * Canonical interior contents. Each item must resolve to an actual evidence,
 * history event or nested object reference. Empty/unknown-only interiors fail.
 */
export function validateObjectSpaceContent(content) {
  if (!isRecord(content) || content.schema !== OBJECT_SPACE_CONTENT_SCHEMA) throw new TypeError("ObjectSpace content schema is required.");
  const objectId = id(content.objectId, "objectId");
  if (!Array.isArray(content.items) || content.items.length === 0) throw new Error("EMPTY_OBJECT_INTERIOR: every navigable object must contain canonical information.");
  const seen = new Set();
  const items = content.items.map((item, index) => {
    if (!isRecord(item)) throw new TypeError(`Interior item ${index} must be an object.`);
    if (!["evidence", "history", "object"].includes(item.kind)) throw new TypeError(`Interior item ${index} has unsupported kind.`);
    const itemId = id(item.id, `items[${index}].id`);
    if (seen.has(itemId)) throw new Error(`Duplicate interior item ID: ${itemId}`);
    seen.add(itemId);
    if (item.kind === "evidence") {
      const sourceId = id(item.sourceId, `items[${index}].sourceId`);
      const label = id(item.label, `items[${index}].label`);
      if (item.present !== undefined && typeof item.present !== "boolean") throw new TypeError(`items[${index}].present must be boolean.`);
      if (item.sourcePath !== undefined && (typeof item.sourcePath !== "string" || !item.sourcePath.trim())) throw new TypeError(`items[${index}].sourcePath must be a non-empty source path.`);
      return Object.freeze({ kind:item.kind, id:itemId, sourceId, label,
        ...(item.summary?{summary:String(item.summary)}:{}),
        ...(item.present!==undefined?{present:item.present}:{}),
        ...(item.sourcePath?{sourcePath:item.sourcePath}:{}) });
    }
    if (item.kind === "history") {
      const eventId = id(item.eventId, `items[${index}].eventId`);
      const occurredAt = id(item.occurredAt, `items[${index}].occurredAt`);
      const label = id(item.label, `items[${index}].label`);
      return Object.freeze({ kind:item.kind, id:itemId, eventId, occurredAt, label, ...(item.summary?{summary:String(item.summary)}:{}) });
    }
    const objectRef = id(item.objectRef, `items[${index}].objectRef`);
    const label = id(item.label, `items[${index}].label`);
    return Object.freeze({ kind:item.kind, id:itemId, objectRef, label });
  });
  return Object.freeze({ schema:OBJECT_SPACE_CONTENT_SCHEMA, objectId, items:Object.freeze(items) });
}

export function buildObjectSpaceRecord({ objectId, connection, content } = {}) {
  const normalizedConnection = validateObjectConnection(connection);
  const normalizedContent = validateObjectSpaceContent(content);
  if (normalizedContent.objectId !== objectId) throw new Error("ObjectSpace content must belong to the same canonical object ID.");
  return Object.freeze({ objectId:id(objectId,"objectId"), connection:normalizedConnection, content:normalizedContent });
}

/** Scale-aware placement envelope: Dmax = toleranceFraction × max(local scale). */
export function objectSpaceDriftLimit(scale = [1,1,1], toleranceFraction = 0.05) {
  const normalized = nonnegative3(scale, "scale");
  if (normalized.some(value => value <= 0)) throw new RangeError("scale components must be positive.");
  if (!Number.isFinite(toleranceFraction) || toleranceFraction < 0) throw new RangeError("toleranceFraction must be non-negative.");
  return toleranceFraction * Math.max(...normalized);
}

/** Build the converged parent-relative ObjectSpace connection contract. */
export function createObjectSpaceConnection({
  anchorId, parentObjectId = null, anchorPosition, position = anchorPosition,
  scale = [1,1,1], toleranceFraction = 0.05, ownerId,
  movePolicy = { mode: "owner" }, returnDestination = null, placementRevision = 0,
} = {}) {
  const dmax = objectSpaceDriftLimit(scale, toleranceFraction);
  const connection = {
    schema: OBJECT_SPACE_SCHEMA, anchorId, parentObjectId,
    anchorPosition, position, allowedDrift: [dmax,dmax,dmax],
    coordinateFrame: "parent-local", movePolicy,
    returnDestination: returnDestination ?? { kind: parentObjectId ? "object" : "world", ...(parentObjectId ? { id: parentObjectId } : {}) },
    ownerId, placementRevision, toleranceFraction, scale,
  };
  return validateObjectConnection(connection);
}

/** Radial drift check against the scale-aware Dmax envelope. */
export function isWithinScaleAwareDrift(connection, proposedPosition) {
  const c = validateObjectConnection(connection);
  const proposed = vector3(proposedPosition, "proposedPosition");
  const distance = Math.hypot(...proposed.map((value, axis) => value - c.anchorPosition[axis]));
  const scale = c.scale ?? [1,1,1];
  const dmax = Number.isFinite(c.toleranceFraction)
    ? objectSpaceDriftLimit(scale, c.toleranceFraction)
    : Math.max(...c.allowedDrift);
  return distance <= dmax;
}

/** Permanent relocation is stricter than temporary movement permission. */
export function canCommitObjectRelocation(connection, principalId) {
  const c = validateObjectConnection(connection);
  return typeof c.ownerId === "string" && c.ownerId.length > 0 && principalId === c.ownerId;
}
