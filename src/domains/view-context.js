/**
 * ViewContext v1 — immutable, version-pinned presentation state shared by
 * the canonical world renderer and authorized presentation endpoints.
 *
 * This module owns view metadata only. It does not create a renderer, world,
 * session credential, network transport, or mutation authority.
 */

export const VIEW_CONTEXT_SCHEMA = "matumbo.view-context/v1";
export const VIEW_CONTEXT_UPDATE_SCHEMA = "matumbo.view-context-update/v1";
export const VIEW_CONTEXT_MODES = Object.freeze(["presenter", "independent"]);
export const VIEW_CONTEXT_READ_PERMISSION = "view:read";
export const VIEW_CONTEXT_CONTROL_PERMISSION = "view:control";

const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") {
    return Object.freeze(Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, freeze(entry)]),
    ));
  }
  return value;
};

function requiredId(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function finiteNumber(value, field) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${field} must be a finite number`);
  }
  return value;
}

function vector(value, keys, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${field} must be an object`);
  }
  return Object.fromEntries(keys.map((key) => [key, finiteNumber(value[key], `${field}.${key}`)]));
}

function normalizeCamera(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("camera must be an object");
  }
  const position = vector(value.position, ["x", "y", "z"], "camera.position");
  const quaternion = vector(value.quaternion, ["x", "y", "z", "w"], "camera.quaternion");
  const target = vector(value.target, ["x", "y", "z"], "camera.target");
  const length = Math.hypot(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  if (Math.abs(length - 1) > 1e-3) {
    throw new TypeError("camera.quaternion must be normalized");
  }
  return { position, quaternion, target };
}

function hasObject(options, objectId, worldVersion) {
  const index = options?.objectIndex ?? options;
  if (index?.worldVersion !== worldVersion) {
    throw new TypeError("object index worldVersion does not match the pinned world version");
  }
  const resolver = index?.hasObjectId;
  if (typeof resolver === "function") return resolver(objectId) === true;
  const ids = index?.objectIds;
  if (ids instanceof Set) return ids.has(objectId);
  if (Array.isArray(ids)) return ids.includes(objectId);
  throw new TypeError("objectIds or hasObjectId is required to validate selectedObjectId");
}

function validateSelection(selectedObjectId, options, worldVersion) {
  if (selectedObjectId === null) return null;
  const id = requiredId(selectedObjectId, "selectedObjectId");
  if (!hasObject(options, id, worldVersion)) {
    throw new TypeError("selectedObjectId is not present in the pinned world version");
  }
  return id;
}

function normalizeMode(mode) {
  if (!VIEW_CONTEXT_MODES.includes(mode)) {
    throw new TypeError("cameraMode must be presenter or independent");
  }
  return mode;
}

/**
 * Validate and freeze a complete snapshot. objectIds must come from the
 * pinned world version, never from an untrusted receiver update.
 */
export function createViewContextSnapshot(input, options = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("ViewContext snapshot must be an object");
  }
  const worldId = requiredId(input.worldId, "worldId");
  const worldVersion = requiredId(String(input.worldVersion ?? ""), "worldVersion");
  const sessionId = requiredId(input.sessionId, "sessionId");
  const presenterId = requiredId(input.presenterId, "presenterId");
  const receiverId = input.receiverId == null ? null : requiredId(input.receiverId, "receiverId");
  const cameraMode = normalizeMode(input.cameraMode);
  const cameraAuthority = requiredId(input.cameraAuthority, "cameraAuthority");
  if (cameraMode === "presenter" && cameraAuthority !== presenterId) {
    throw new TypeError("presenter camera mode requires presenterId to own cameraAuthority");
  }
  if (cameraMode === "independent" && (!receiverId || cameraAuthority !== receiverId)) {
    throw new TypeError("independent camera mode requires the bound receiverId to own cameraAuthority");
  }
  const viewRevision = input.viewRevision;
  if (!Number.isSafeInteger(viewRevision) || viewRevision < 0) {
    throw new TypeError("viewRevision must be a non-negative safe integer");
  }
  const camera = normalizeCamera(input.camera);
  const selectedObjectId = validateSelection(input.selectedObjectId ?? null, options, worldVersion);
  return freeze({
    schema: VIEW_CONTEXT_SCHEMA,
    worldId,
    worldVersion,
    sessionId,
    presenterId,
    receiverId,
    cameraAuthority,
    cameraMode,
    viewRevision,
    camera,
    selectedObjectId,
  });
}

/** Validate an existing snapshot and return its normalized immutable form. */
export function validateViewContextSnapshot(snapshot, options = {}) {
  if (snapshot?.schema !== VIEW_CONTEXT_SCHEMA) {
    throw new TypeError("unsupported ViewContext snapshot schema");
  }
  return createViewContextSnapshot(snapshot, options);
}

/**
 * Create one ordered update from the current revision. Authority changes are
 * intentionally not updates: they require a newly authorized snapshot.
 */
export function createViewContextUpdate(currentSnapshot, patch, options = {}) {
  const current = validateViewContextSnapshot(currentSnapshot, options);
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new TypeError("ViewContext update patch must be an object");
  }
  if (Object.hasOwn(patch, "cameraAuthority") || Object.hasOwn(patch, "cameraMode") ||
      Object.hasOwn(patch, "worldId") || Object.hasOwn(patch, "worldVersion") ||
      Object.hasOwn(patch, "sessionId") || Object.hasOwn(patch, "presenterId")) {
    throw new TypeError("identity and camera authority changes require a new authorized snapshot");
  }
  const hasCamera = Object.hasOwn(patch, "camera");
  const hasSelection = Object.hasOwn(patch, "selectedObjectId");
  if (!hasCamera && !hasSelection) {
    throw new TypeError("ViewContext update must change camera or selectedObjectId");
  }
  const camera = hasCamera ? normalizeCamera(patch.camera) : current.camera;
  const selectedObjectId = hasSelection
    ? validateSelection(patch.selectedObjectId, options, current.worldVersion)
    : current.selectedObjectId;
  return freeze({
    schema: VIEW_CONTEXT_UPDATE_SCHEMA,
    worldId: current.worldId,
    worldVersion: current.worldVersion,
    sessionId: current.sessionId,
    presenterId: current.presenterId,
    actorId: current.cameraAuthority,
    baseRevision: current.viewRevision,
    viewRevision: current.viewRevision + 1,
    cameraAuthority: current.cameraAuthority,
    cameraMode: current.cameraMode,
    ...(hasCamera ? { camera } : {}),
    ...(hasSelection ? { selectedObjectId } : {}),
  });
}

/**
 * Apply exactly the next update. Gaps, duplicates, replays, cross-world
 * updates, authority mismatches and stale pinned-world selections fail closed.
 */
export function applyViewContextUpdate(currentSnapshot, update, options = {}) {
  const current = validateViewContextSnapshot(currentSnapshot, options);
  if (!update || update.schema !== VIEW_CONTEXT_UPDATE_SCHEMA) {
    throw new TypeError("unsupported ViewContext update schema");
  }
  for (const key of ["worldId", "worldVersion", "sessionId", "presenterId", "cameraAuthority", "cameraMode"]) {
    if (update[key] !== current[key]) {
      throw new TypeError(`ViewContext update ${key} does not match the pinned snapshot`);
    }
  }
  if (update.actorId !== current.cameraAuthority) {
    throw new TypeError("ViewContext update actor does not own cameraAuthority");
  }
  if (update.baseRevision !== current.viewRevision ||
      update.viewRevision !== current.viewRevision + 1) {
    throw new RangeError("stale or out-of-order ViewContext update");
  }
  const hasCamera = Object.hasOwn(update, "camera");
  const hasSelection = Object.hasOwn(update, "selectedObjectId");
  if (!hasCamera && !hasSelection) {
    throw new TypeError("ViewContext update contains no view changes");
  }
  const camera = hasCamera ? normalizeCamera(update.camera) : current.camera;
  const selectedObjectId = hasSelection
    ? validateSelection(update.selectedObjectId, options, current.worldVersion)
    : current.selectedObjectId;
  return createViewContextSnapshot({
    ...current,
    camera,
    selectedObjectId,
    viewRevision: update.viewRevision,
  }, options);
}

/** Apply a batch in order; the first gap or replay aborts the batch. */
export function applyViewContextUpdates(snapshot, updates, options = {}) {
  if (!Array.isArray(updates)) throw new TypeError("updates must be an array");
  return updates.reduce(
    (current, update) => applyViewContextUpdate(current, update, options),
    validateViewContextSnapshot(snapshot, options),
  );
}

/**
 * Command-level permission check for presentation endpoints.
 * Read-only viewers may consume snapshots. Only an explicitly granted
 * controller may publish camera/selection changes. World mutations are never
 * authorized by ViewContext.
 */
export function assertViewContextPermission(command, permissions = []) {
  const grants = permissions instanceof Set ? permissions : new Set(permissions);
  if (command === "view.snapshot.read") {
    if (grants.has(VIEW_CONTEXT_READ_PERMISSION)) return true;
    throw new Error("VIEW_CONTEXT_READ_FORBIDDEN");
  }
  if (command === "view.camera.update" || command === "view.selection.update") {
    if (grants.has(VIEW_CONTEXT_CONTROL_PERMISSION)) return true;
    throw new Error("VIEW_CONTEXT_CONTROL_FORBIDDEN");
  }
  throw new Error("VIEW_CONTEXT_COMMAND_FORBIDDEN");
}

export default Object.freeze({
  VIEW_CONTEXT_SCHEMA,
  VIEW_CONTEXT_UPDATE_SCHEMA,
  VIEW_CONTEXT_MODES,
  createViewContextSnapshot,
  validateViewContextSnapshot,
  createViewContextUpdate,
  applyViewContextUpdate,
  applyViewContextUpdates,
  assertViewContextPermission,
});
