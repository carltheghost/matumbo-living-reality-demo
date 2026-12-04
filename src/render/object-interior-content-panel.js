/**
 * Renders actual object-interior information into the existing viewer panel.
 * Uses textContent only. Nested objects are navigation targets, never scripts.
 */
export function mountObjectInteriorContentPanel({
  container,
  navigator,
  resolveChildObject = null,
  onNavigateObject = null,
  onState = null,
} = {}) {
  if (!container?.ownerDocument || !navigator?.getSnapshot) {
    throw new TypeError("Existing object interior navigator and container are required");
  }
  const doc = container.ownerDocument;
  const root = doc.createElement("section");
  root.className = "matumbo-object-interior-content";
  root.setAttribute("aria-label", "Object information interior");
  root.style.cssText = "display:grid;gap:10px;max-height:48vh;overflow:auto;padding:12px;border:1px solid rgba(160,190,205,.35);border-radius:12px;background:rgba(5,12,20,.88);color:#e8f2f7";
  const heading = doc.createElement("header");
  const title = doc.createElement("strong");
  const crumb = doc.createElement("div");
  crumb.setAttribute("aria-live", "polite");
  crumb.style.cssText = "font:12px system-ui;opacity:.75";
  heading.append(title, crumb);
  const contentRoot = doc.createElement("div");
  contentRoot.style.cssText = "display:grid;gap:8px";
  root.append(heading, contentRoot);
  container.append(root);

  function node(tag, className, value) {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined && value !== null) element.textContent = String(value);
    return element;
  }

  function renderItem(item) {
    const card = node("article", "matumbo-interior-item");
    card.style.cssText = "padding:9px;border:1px solid rgba(160,190,205,.2);border-radius:8px;display:grid;gap:4px";
    card.append(node("strong", "matumbo-interior-item-label", item.label ?? item.id ?? "Information"));
    if (item.value !== undefined) card.append(node("p", "matumbo-interior-item-value", item.value));
    if (item.source) card.append(node("small", "matumbo-interior-source", "Source: " + item.source));
    if (item.recordedAt) card.append(node("small", "matumbo-interior-time", "Recorded: " + item.recordedAt));
    if (item.verification) card.append(node("small", "matumbo-interior-verification", "Verification: " + item.verification));
    if (item.status) card.append(node("small", "matumbo-interior-status", "Status: " + item.status));
    if (item.contentType === "nested-object" && item.childObjectId) {
      const button = node("button", "matumbo-interior-open-object", "Enter " + (item.label ?? "nested object"));
      button.type = "button";
      button.addEventListener("click", async () => {
        try {
          const child = await resolveChildObject?.(item.childObjectId);
          if (!child) throw new Error("Nested object record is unavailable");
          onNavigateObject?.(child, item);
        } catch (error) {
          card.append(node("small", "matumbo-interior-error", String(error?.message ?? error)));
        }
      });
      card.append(button);
    }
    return card;
  }

  function renderContent(content) {
    contentRoot.replaceChildren();
    if (!content) {
      contentRoot.append(node("p", "matumbo-interior-empty", "No information is attached to this interior node."));
      return;
    }
    const items = Array.isArray(content.items) ? content.items : [];
    if (items.length) {
      items.forEach((item) => {
        if (item.items && Array.isArray(item.items)) {
          const section = node("section", "matumbo-interior-section");
          section.style.cssText = "display:grid;gap:6px;padding:8px;border-left:2px solid rgba(120,190,205,.65)";
          section.append(node("strong", "matumbo-interior-section-title", item.label ?? item.id));
          if (!item.items.length) section.append(node("p", "matumbo-interior-empty", item.emptyReason ?? "No records in this section."));
          item.items.forEach((child) => section.append(renderItem(child)));
          contentRoot.append(section);
        } else {
          contentRoot.append(renderItem(item));
        }
      });
    } else {
      contentRoot.append(node("p", "matumbo-interior-empty", content.emptyReason ?? "No information is attached to this region."));
    }
  }

  function refresh(snapshot = navigator.getSnapshot()) {
    title.textContent = snapshot.currentNode?.label ?? snapshot.objectId;
    crumb.textContent = [
      snapshot.mode === "interior" ? "INSIDE OBJECT" : "EXTERIOR",
      "Depth " + snapshot.navigationDepth,
      snapshot.currentNodeId,
    ].join(" · ");
    renderContent(snapshot.content ?? snapshot.currentNode?.content ?? null);
    try { onState?.(snapshot); } catch {}
  }

  refresh();
  return Object.freeze({
    element: root,
    refresh,
    destroy() { root.remove(); },
  });
}
