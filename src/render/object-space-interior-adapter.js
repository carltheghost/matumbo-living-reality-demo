import { buildObjectSpaceRecord } from "../domains/object-space.js";

/**
 * ObjectSpace-to-world-movement adapter.
 *
 * This is intentionally not a camera/navigation implementation. It validates
 * the canonical object/place/content record, resolves the interior geometry,
 * then delegates all camera state and transitions to Eli's world-movement
 * instance. It cannot create another renderer or camera authority.
 */
export function createObjectSpaceInteriorAdapter({
  movement,
  resolveObjectRecord,
  resolveConnection,
  resolveContent,
  resolveInteriorGeometry,
  onInterior = () => {},
} = {}) {
  if (!movement || typeof movement.enterInterior !== "function" || typeof movement.exitInterior !== "function") {
    throw new TypeError("The canonical world-movement runtime is required.");
  }
  for (const [name, fn] of Object.entries({ resolveObjectRecord, resolveConnection, resolveContent, resolveInteriorGeometry })) {
    if (typeof fn !== "function") throw new TypeError(name + " must be a function.");
  }
  let active = null;

  function enter(objectId, regionId = null) {
    if (active) throw new Error("Exit the current ObjectSpace before entering another.");
    const objectRecord = resolveObjectRecord(objectId);
    if (!objectRecord || objectRecord.id !== objectId) throw new Error("Canonical object record not found.");
    const objectSpace = buildObjectSpaceRecord({
      objectId,
      connection: resolveConnection(objectRecord),
      content: resolveContent(objectRecord),
    });
    if (!objectSpace.content.items.length) throw new Error("EMPTY_OBJECT_INTERIOR: canonical content is required before entry.");
    const region = regionId == null ? null : objectSpace.content.items.find((item) => item.id === regionId);
    if (regionId != null && !region) throw new Error("Requested interior region is not present in the canonical content record.");
    const geometry = resolveInteriorGeometry(objectRecord, region);
    if (!geometry || !geometry.entry || !geometry.inside) throw new Error("Resolved interior geometry is incomplete.");
    const entered = movement.enterInterior({
      objectId,
      entry: geometry.entry,
      inside: geometry.inside,
      solids: geometry.solids ?? [],
      clearanceRadius: geometry.clearanceRadius,
      durationMs: geometry.durationMs,
    });
    if (!entered) return false;
    active = Object.freeze({ objectId, regionId: region?.id ?? null, objectSpace, geometry });
    const snapshot = Object.freeze({
      state: "inside",
      objectId,
      regionId: active.regionId,
      content: objectSpace.content,
      movement: movement.getSnapshot?.() ?? null,
    });
    try { onInterior(snapshot); } catch {}
    return snapshot;
  }

  function exit(options = {}) {
    if (!active) return false;
    const exited = movement.exitInterior(options);
    if (!exited) return false;
    const previous = active;
    active = null;
    const snapshot = Object.freeze({ state: "outside", objectId: previous.objectId, regionId: previous.regionId });
    try { onInterior(snapshot); } catch {}
    return snapshot;
  }

  function getSnapshot() {
    return Object.freeze({
      inside: Boolean(active),
      objectId: active?.objectId ?? null,
      regionId: active?.regionId ?? null,
      content: active?.objectSpace.content ?? null,
      breadcrumbs: active ? Object.freeze([{ objectId: active.objectId, regionId: active.regionId }]) : Object.freeze([]),
    });
  }

  return Object.freeze({ enter, exit, getSnapshot });
}
