import { createObjectInteriorNavigator } from "./object-interior-navigation.js";
import { mountObjectInteriorControls } from "./object-interior-controls.js";
import { mountObjectInteriorContentPanel } from "./object-interior-content-panel.js";

/**
 * Mount information-bearing interior navigation into the existing Lens Stage
 * host. The host supplies the canonical camera adapter and object records;
 * this factory creates no Three.js scene or duplicate world.
 */
export function mountObjectInteriorExperience({
  container,
  objectRecord,
  manifest,
  cameraAdapter,
  resolveChildObject = null,
  onNavigateObject = null,
  onChange = null,
  minZoom = 0.65,
  maxZoom = 4,
} = {}) {
  if (!container || !objectRecord) throw new TypeError("Existing Lens Stage host and canonical object record are required");
  const objectId = objectRecord.identity?.objectId ?? objectRecord.objectId ?? objectRecord.id;
  const worldId = objectRecord.worldId ?? "world-unspecified";
  const worldVersion = objectRecord.worldVersion ?? "version-unspecified";
  let contentPanel = null;
  const navigator = createObjectInteriorNavigator({
    objectId, worldId, worldVersion, manifest, cameraAdapter, minZoom, maxZoom,
    onChange: (snapshot, action) => {
      contentPanel?.refresh(snapshot);
      try { onChange?.(snapshot, action); } catch {}
    },
  });
  const controls = mountObjectInteriorControls({ container, viewer: navigator, label: objectRecord.label ?? objectRecord.name ?? "Object navigation" });
  contentPanel = mountObjectInteriorContentPanel({
    container, navigator, resolveChildObject, onNavigateObject,
    onState: (snapshot) => { controls.refresh(snapshot); },
  });
  let destroyed = false;
  return Object.freeze({
    navigator,
    getSnapshot: () => navigator.getSnapshot(),
    enter: () => navigator.enter(),
    exit: () => navigator.exit(),
    next: () => navigator.next(),
    previous: () => navigator.previous(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      controls.destroy();
      contentPanel.destroy();
      navigator.destroy();
    },
  });
}
