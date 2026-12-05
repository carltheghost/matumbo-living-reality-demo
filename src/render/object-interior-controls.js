/**
 * Accessible controls for the canonical Lens Stage object viewer.
 * The host passes its existing object viewer instance; this module creates no
 * scene, camera, overlay renderer or independent object model.
 */
export function mountObjectInteriorControls({
  container,
  viewer,
  label = "Object navigation",
  onState = null,
} = {}) {
  if (!container?.ownerDocument || !viewer) throw new TypeError("Existing Lens Stage container and viewer are required");
  const documentRoot = container.ownerDocument;
  const root = documentRoot.createElement("section");
  root.className = "matumbo-object-interior-controls";
  root.setAttribute("aria-label", label);
  root.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px";
  const status = documentRoot.createElement("output");
  status.setAttribute("aria-live", "polite");
  status.style.cssText = "flex-basis:100%;font:12px system-ui";
  const buttons = new Map();

  function button(key, text, action) {
    const element = documentRoot.createElement("button");
    element.type = "button";
    element.textContent = text;
    element.dataset.action = key;
    element.style.cssText = "min-height:40px;padding:8px 12px;border:1px solid currentColor;border-radius:9px;background:transparent;color:inherit";
    element.addEventListener("click", () => {
      try {
        const snapshot = action();
        render(snapshot);
      } catch (error) {
        status.textContent = String(error?.message ?? "Navigation unavailable");
      }
    });
    buttons.set(key, element);
    root.append(element);
  }

  function render(snapshot = viewer.getSnapshot()) {
    const interior = snapshot.mode === "interior";
    const node = snapshot.currentNode?.label ?? snapshot.currentNodeId ?? "Exterior";
    status.textContent = [
      snapshot.collectible?.title ?? snapshot.objectId,
      interior ? "Inside · " + node : "Exterior",
      "Depth " + snapshot.navigationDepth,
      "Zoom " + snapshot.zoom.toFixed(2) + "×",
      snapshot.reverse ? "Reverse" : "Obverse",
      snapshot.floating ? "Float on" : "Float off",
      snapshot.collectible?.holderLabel ?? "",
    ].filter(Boolean).join(" · ");
    buttons.get("enter").hidden = interior;
    buttons.get("exit").hidden = !interior;
    buttons.get("next").disabled = !interior;
    buttons.get("previous").disabled = !interior;
    buttons.get("reverse").setAttribute("aria-pressed", String(snapshot.reverse));
    buttons.get("float").setAttribute("aria-pressed", String(snapshot.floating));
    buttons.get("reverse").textContent = snapshot.reverse ? "Show obverse" : "Show reverse";
    buttons.get("float").textContent = snapshot.floating ? "Stop floating" : "Float";
    try { onState?.(snapshot); } catch {}
  }

  button("enter", "Enter object", () => viewer.enter());
  button("exit", "Exit interior", () => viewer.exit());
  button("previous", "Previous inside", () => viewer.previous());
  button("next", "Next inside", () => viewer.next());
  button("zoom-in", "Zoom in", () => viewer.zoomIn());
  button("zoom-out", "Zoom out", () => viewer.zoomOut());
  button("reverse", "Show reverse", () => viewer.showReverse());
  button("float", "Float", () => viewer.setFloat());
  button("reset", "Reset view", () => viewer.reset());
  root.append(status);
  container.append(root);
  render();

  return Object.freeze({
    element: root,
    refresh: render,
    destroy() { root.remove(); },
  });
}
