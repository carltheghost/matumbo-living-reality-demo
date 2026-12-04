import { createObjectInteriorNavigator } from "./object-interior-navigation.js";
import { buildOriginalSealInterior } from "./object-interior-content.js";

/**
 * Original Seal collectible viewer presentation.
 * The first-holder and unawarded states are explicit display metadata; this
 * controller does not mint, award, transfer, seal a contract, or grant title.
 */
export const ORIGINAL_SEAL_ID = "original-seal";
export const ORIGINAL_SEAL_PRESENTATION = Object.freeze({
  title: "Original Seal",
  edition: "One original",
  holder: null,
  awardState: "unawarded",
  holderLabel: "Original awaiting its first holder",
  ownershipClaim: false,
  simulation: true,
  collectibleBoundary: "Presentation only; no mint, transfer, wallet, custody, award or ownership authority.",
});

export function createOriginalSealViewer({
  worldId,
  worldVersion,
  cameraAdapter,
  interiorManifest = null,
  relic = null,
  onChange = null,
} = {}) {
  const resolvedManifest = interiorManifest ?? (relic ? buildOriginalSealInterior(relic) : null);
  if (!resolvedManifest) throw new TypeError("Supply the actual Frozen Relic record or its information-backed interior manifest");
  const sealObjectId = resolvedManifest.objectId;
  const navigator = createObjectInteriorNavigator({
    objectId: sealObjectId,
    worldId,
    worldVersion,
    manifest: interiorManifest,
    cameraAdapter,
    onChange,
  });
  let presentation = "unawarded";
  let closed = false;

  function ensureOpen() {
    if (closed) throw new Error("ORIGINAL_SEAL_VIEWER_CLOSED");
  }

  function getSnapshot() {
    return Object.freeze({
      ...navigator.getSnapshot(),
      collectible: ORIGINAL_SEAL_PRESENTATION,
      actualRelic: relic ? Object.freeze({ id: relic.id, name: relic.name, frozenCore: relic.frozenCore, life: relic.life }) : null,
      presentation,
      titleLine: presentation === "sealed"
        ? "Original Seal · Sealed"
        : presentation === "unsealed"
          ? "Original Seal · Unsealed"
          : "Original awaiting its first holder",
      holder: null,
      ownershipClaim: false,
    });
  }

  function transition(next) {
    ensureOpen();
    if (!["unawarded", "sealed", "unsealed"].includes(next)) throw new TypeError("Invalid seal presentation state");
    presentation = next;
    const state = getSnapshot();
    try { onChange?.(state, "seal-presentation:" + next); } catch {}
    return state;
  }

  return Object.freeze({
    enter: () => { ensureOpen(); navigator.enter(); return getSnapshot(); },
    exit: () => { ensureOpen(); navigator.exit(); return getSnapshot(); },
    next: () => { ensureOpen(); navigator.next(); return getSnapshot(); },
    previous: () => { ensureOpen(); navigator.previous(); return getSnapshot(); },
    showReverse: (value) => { ensureOpen(); navigator.showReverse(value); return getSnapshot(); },
    setFloat: (value) => { ensureOpen(); navigator.setFloat(value); return getSnapshot(); },
    zoomIn: (factor) => { ensureOpen(); navigator.zoomIn(factor); return getSnapshot(); },
    zoomOut: (factor) => { ensureOpen(); navigator.zoomOut(factor); return getSnapshot(); },
    setZoom: (value) => { ensureOpen(); navigator.setZoom(value); return getSnapshot(); },
    sealPresentation: () => transition("sealed"),
    unsealPresentation: () => transition("unsealed"),
    reset: () => { ensureOpen(); navigator.reset(); presentation = "unawarded"; return getSnapshot(); },
    destroy: () => { if (closed) return; closed = true; navigator.destroy(); },
    getSnapshot,
  });
}
