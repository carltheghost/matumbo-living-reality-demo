import { createOriginalSealViewer } from "./original-seal-viewer.js";
import { mountObjectInteriorControls } from "./object-interior-controls.js";
import { mountObjectInteriorContentPanel } from "./object-interior-content-panel.js";

/** Mount the four information-bearing Original Seal regions in the existing Lens Stage. */
export function mountOriginalSealExperience({
  container,
  relic,
  worldId,
  worldVersion,
  cameraAdapter,
  onChange = null,
} = {}) {
  if (!container || !relic?.frozenCore || !relic?.life) {
    throw new TypeError("Actual Frozen Relic data and existing Lens Stage container are required");
  }
  let panel = null;
  const viewer = createOriginalSealViewer({
    worldId,
    worldVersion,
    relic,
    cameraAdapter,
    onChange: (snapshot, action) => {
      panel?.refresh(snapshot);
      try { onChange?.(snapshot, action); } catch {}
    },
  });
  const controls = mountObjectInteriorControls({
    container, viewer, label: "Original Seal navigation",
    onState: (snapshot) => panel?.refresh(snapshot),
  });
  panel = mountObjectInteriorContentPanel({
    container,
    navigator: viewer,
    onState: (snapshot) => controls.refresh(snapshot),
  });
  let destroyed = false;
  return Object.freeze({
    viewer,
    getSnapshot: viewer.getSnapshot,
    enter: viewer.enter,
    exit: viewer.exit,
    next: viewer.next,
    previous: viewer.previous,
    showReverse: viewer.showReverse,
    setFloat: viewer.setFloat,
    sealPresentation: viewer.sealPresentation,
    unsealPresentation: viewer.unsealPresentation,
    reset: viewer.reset,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      controls.destroy();
      panel.destroy();
      viewer.destroy();
    },
  });
}
