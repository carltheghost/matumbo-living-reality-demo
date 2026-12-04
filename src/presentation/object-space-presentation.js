/**
 * Stage 5 — transport-neutral ObjectSpace presentation envelope.
 *
 * ViewContext remains the camera/selection authority. Interior content is a
 * separately validated, read-only ObjectSpace projection bound to the same
 * world, object, endpoint session and view revision.
 */
import { validateObjectSpaceContent } from "../domains/object-space.js";
import { validateViewContextSnapshot } from "../domains/view-context.js";

const stableStringify = value => {
  if (Array.isArray(value)) return "["+value.map(stableStringify).join(",")+"]";
  if (value && typeof value === "object") return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+stableStringify(value[key])).join(",")+"}";
  return JSON.stringify(value);
};
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, freeze(item)]),
  ));
  return value;
};

export const OBJECT_SPACE_PRESENTATION_SCHEMA = "matumbo.object-space-presentation/1";

export function createObjectSpacePresentationSnapshot({
  viewContext,
  objectSpace,
  interior = null,
  objectIndex,
} = {}) {
  const view = validateViewContextSnapshot(viewContext, objectIndex);
  const content = validateObjectSpaceContent(objectSpace);
  if (view.selectedObjectId !== content.objectId) {
    throw new Error("OBJECT_SPACE_PRESENTATION_SELECTION_MISMATCH");
  }
  if (objectSpace.worldId && objectSpace.worldId !== view.worldId) {
    throw new Error("OBJECT_SPACE_PRESENTATION_WORLD_MISMATCH");
  }
  if (objectSpace.worldVersion && objectSpace.worldVersion !== view.worldVersion) {
    throw new Error("OBJECT_SPACE_PRESENTATION_VERSION_MISMATCH");
  }
  if (!interior || typeof interior.regionId !== "string" || !interior.regionId
      || interior.objectId !== content.objectId
      || !Array.isArray(interior.content) || interior.content.length < 1) {
    throw new Error("OBJECT_SPACE_PRESENTATION_EMPTY_INTERIOR");
  }
  return freeze({
    schema: OBJECT_SPACE_PRESENTATION_SCHEMA,
    worldId: view.worldId,
    worldVersion: view.worldVersion,
    sessionId: view.sessionId,
    presenterId: view.presenterId,
    receiverId: view.receiverId,
    viewRevision: view.viewRevision,
    viewContext: view,
    objectSpace: content,
    interior: {
      objectId: interior.objectId,
      regionId: interior.regionId,
      parentRegionId: interior.parentRegionId ?? null,
      depth: interior.depth,
      navigationTarget: interior.navigationTarget ?? null,
      content: interior.content,
      contentCount: interior.content.length,
    },
    readOnly: true,
    canonicalMutation: false,
  });
}

export function validateObjectSpacePresentationSnapshot(snapshot, {
  objectIndex,
  expectedSessionId,
  expectedReceiverId,
} = {}) {
  if (!snapshot || snapshot.schema !== OBJECT_SPACE_PRESENTATION_SCHEMA) {
    throw new TypeError("OBJECT_SPACE_PRESENTATION_SCHEMA_REQUIRED");
  }
  const view = validateViewContextSnapshot(snapshot.viewContext, objectIndex);
  if (snapshot.worldId !== view.worldId || snapshot.worldVersion !== view.worldVersion
      || snapshot.sessionId !== view.sessionId || snapshot.viewRevision !== view.viewRevision) {
    throw new Error("OBJECT_SPACE_PRESENTATION_VIEW_BINDING_MISMATCH");
  }
  if (expectedSessionId && snapshot.sessionId !== expectedSessionId) {
    throw new Error("OBJECT_SPACE_PRESENTATION_SESSION_MISMATCH");
  }
  if (expectedReceiverId && snapshot.receiverId !== expectedReceiverId) {
    throw new Error("OBJECT_SPACE_PRESENTATION_RECEIVER_MISMATCH");
  }
  const content = validateObjectSpaceContent(snapshot.objectSpace);
  if (content.objectId !== snapshot.interior?.objectId
      || content.objectId !== view.selectedObjectId
      || !Array.isArray(snapshot.interior.content)
      || snapshot.interior.content.length < 1) {
    throw new Error("OBJECT_SPACE_PRESENTATION_CONTENT_BINDING_MISMATCH");
  }
  return freeze(snapshot);
}

/**
 * One local camera authority publishes identical snapshots to all active
 * read-only endpoints. Endpoint adapters provide publishSnapshot/publishUpdate.
 */
export function createMultiEndpointObjectSpacePublisher({
  getViewContext,
  getObjectIndex,
  endpoints = [],
  onError = null,
} = {}) {
  if (typeof getViewContext !== "function" || typeof getObjectIndex !== "function") {
    throw new TypeError("Canonical ViewContext and pinned object index providers required");
  }
  const active = new Map();
  const endpointBindings = new Map();
  for (const endpoint of endpoints) {
    if (!endpoint || typeof endpoint.id !== "string"
        || typeof endpoint.publishSnapshot !== "function"
        || typeof endpoint.publishUpdate !== "function"
        || typeof endpoint.bindSnapshot !== "function"
        || typeof endpoint.bindUpdate !== "function") {
      throw new TypeError("Each endpoint requires an ID and snapshot/update adapters");
    }
    if (active.has(endpoint.id)) throw new Error("DUPLICATE_PRESENTATION_ENDPOINT");
    active.set(endpoint.id, endpoint);
  }
  let lastRevision = -1;

  async function publish(interior, objectSpace) {
    const viewContext = await getViewContext();
    const snapshot = createObjectSpacePresentationSnapshot({
      viewContext, objectSpace, interior, objectIndex: await getObjectIndex(),
    });
    if (snapshot.viewRevision < lastRevision) throw new Error("OBJECT_SPACE_PRESENTATION_STALE_REVISION");
    lastRevision = snapshot.viewRevision;
    const results = await Promise.allSettled([...active.values()].map(async (endpoint) => {
      // Each endpoint gets its own authenticated session/receiver binding while
      // preserving the same world, interior content and viewRevision.
      const endpointSnapshot = await endpoint.bindSnapshot(snapshot);
      validateObjectSpacePresentationSnapshot(endpointSnapshot,{
        objectIndex:await getObjectIndex(),expectedSessionId:endpointSnapshot.sessionId,expectedReceiverId:endpointSnapshot.receiverId,
      });
      if (endpointSnapshot.worldId !== snapshot.worldId
          || endpointSnapshot.worldVersion !== snapshot.worldVersion
          || endpointSnapshot.viewRevision !== snapshot.viewRevision
          || endpointSnapshot.interior.objectId !== snapshot.interior.objectId
          || endpointSnapshot.interior.regionId !== snapshot.interior.regionId
          || endpointSnapshot.objectSpace.objectId !== snapshot.objectSpace.objectId
          || JSON.stringify(endpointSnapshot.objectSpace.items) !== JSON.stringify(snapshot.objectSpace.items)
          || JSON.stringify(endpointSnapshot.interior.content) !== JSON.stringify(snapshot.interior.content)
          || endpointSnapshot.viewContext?.sessionId !== endpointSnapshot.sessionId
          || endpointSnapshot.viewContext?.receiverId !== endpointSnapshot.receiverId
          || endpointSnapshot.readOnly !== true || endpointSnapshot.canonicalMutation !== false) {
        throw new Error("ENDPOINT_SNAPSHOT_DIVERGED_FROM_CANONICAL_INTERIOR");
      }
      validateObjectSpacePresentationSnapshot(endpointSnapshot, {
        objectIndex: await getObjectIndex(),
        expectedSessionId: endpointSnapshot.sessionId,
        expectedReceiverId: endpointSnapshot.receiverId,
      });
      endpointBindings.set(endpoint.id,{sessionId:endpointSnapshot.sessionId,receiverId:endpointSnapshot.receiverId});
      return endpoint.publishSnapshot(endpointSnapshot);
    }));
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        try { onError?.({ endpointId: [...active.keys()][index], error: result.reason }); } catch {}
      }
    });
    return Object.freeze({
      snapshot,
      endpoints: Object.freeze(results.map((result, index) => Object.freeze({
        endpointId: [...active.keys()][index],
        delivered: result.status === "fulfilled",
        error: result.status === "rejected" ? String(result.reason?.message ?? result.reason) : null,
      }))),
    });
  }

  async function publishUpdate(update) {
    if (!update || !Number.isSafeInteger(update.viewRevision) || update.viewRevision <= lastRevision) {
      throw new RangeError("OBJECT_SPACE_PRESENTATION_UPDATE_OUT_OF_ORDER");
    }
    lastRevision = update.viewRevision;
    const results = await Promise.allSettled([...active.values()].map(async endpoint => {
      const bound = await endpoint.bindUpdate(update);
      if (!bound || bound.worldId !== update.worldId || bound.worldVersion !== update.worldVersion ||
          bound.viewRevision !== update.viewRevision || !bound.sessionId || !bound.receiverId ||
          bound.viewContext?.sessionId !== bound.sessionId || bound.viewContext?.receiverId !== bound.receiverId ||
          bound.objectId !== update.objectId || bound.regionId !== update.regionId ||
          JSON.stringify(bound.content) !== JSON.stringify(update.content) || bound.canonicalMutation !== false) {
        throw new Error("ENDPOINT_UPDATE_DIVERGED_FROM_CANONICAL_INTERIOR");
      }
      return endpoint.publishUpdate(bound);
    }));
    return Object.freeze(results.map((result, index) => Object.freeze({
      endpointId: [...active.keys()][index],
      delivered: result.status === "fulfilled",
      error: result.status === "rejected" ? String(result.reason?.message ?? result.reason) : null,
    })));
  }

  async function clear() {
    const viewContext=await getViewContext();
    const update={
      worldId:viewContext.worldId,worldVersion:viewContext.worldVersion,viewRevision:viewContext.viewRevision,
      objectId:viewContext.selectedObjectId??null,regionId:null,content:[],clearInterior:true,canonicalMutation:false,
    };
    return publishUpdate(update);
  }

  return Object.freeze({
    publish, publishUpdate, clear,
    getSnapshot: () => Object.freeze({ endpointIds: Object.freeze([...active.keys()]), lastRevision }),
  });
}
