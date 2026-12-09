/**
 * Shares one object-interior camera state with the active M3 presentation path.
 * The canonical Lens Stage remains the only renderer; this adapter forwards
 * the same revisioned view to the local renderer and the active TV endpoint.
 */
export function createMirroredInteriorCameraAdapter({
  localAdapter,
  getPresentationController = () => null,
  toViewContextUpdate,
  onError = null,
} = {}) {
  if (typeof localAdapter?.applyView !== "function") {
    throw new TypeError("Canonical Lens Stage camera adapter is required");
  }
  if (typeof toViewContextUpdate !== "function") {
    throw new TypeError("A canonical ViewContext update mapper is required");
  }
  let lastRevision = 0;
  let destroyed = false;

  async function applyView(view) {
    if (destroyed) throw new Error("INTERIOR_PRESENTATION_ADAPTER_CLOSED");
    if (!view || !Number.isSafeInteger(view.revision) || view.revision <= lastRevision) {
      throw new Error("INTERIOR_VIEW_REVISION_STALE");
    }
    // Apply locally first; only publish a view the canonical renderer accepted.
    await localAdapter.applyView(view);
    lastRevision = view.revision;
    const controller = getPresentationController();
    if (!controller) return;
    const update = await toViewContextUpdate(Object.freeze({
      ...view,
      interior: Object.freeze({
        objectId: view.objectId,
        nodeId: view.currentNodeId ?? view.interiorNodeId ?? null,
        nodeLabel: view.currentNode?.label ?? null,
        content: view.content ?? view.currentNode?.content ?? null,
        navigationDepth: view.navigationDepth ?? 0,
        mode: view.mode,
      }),
    }));
    try {
      if (controller.path === "cast") await controller.controller.sendViewUpdate(update);
      else if (controller.path === "qr") await controller.controller.updateView(update);
    } catch (error) {
      try { onError?.(error); } catch {}
      throw error;
    }
  }

  function detach(detail) {
    if (destroyed) return;
    destroyed = true;
    localAdapter.detach?.(detail);
  }

  return Object.freeze({ applyView, detach, getSnapshot: () => Object.freeze({ lastRevision, destroyed }) });
}
