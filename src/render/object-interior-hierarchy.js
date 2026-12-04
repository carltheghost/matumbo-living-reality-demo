
/**
 * #209 hierarchy adapter. Navigation state is canonical content state only;
 * all camera movement is delegated to #205's existing world-movement runtime.
 */
/**
 * Object Interior Navigation — shared viewer state machine.
 *
 * This is a renderer-independent navigation controller. The canonical Lens
 * Stage supplies object bounds, interior manifest and camera adapter; this
 * module owns only validated navigation intent/state. It never creates a
 * second scene or mutates canonical object/domain state.
 */
export const OBJECT_INTERIOR_SCHEMA = "matumbo.object-interior/v1";
export const OBJECT_VIEW_MODES = Object.freeze(["exterior", "interior"]);
export const OBJECT_VIEW_TRANSITIONS = Object.freeze([
  "enter", "exit", "next", "previous", "reverse", "float", "zoom", "reset",
]);

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function id(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
    throw new TypeError(field + " must be a bounded identifier");
  }
  return value;
}

function finite(value, field) {
  if (!Number.isFinite(value)) throw new TypeError(field + " must be finite");
  return value;
}

function freeze(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (isRecord(value)) return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  return value;
}

function normalizeManifest(manifest, objectId) {
  if (!isRecord(manifest) || manifest.schema !== OBJECT_INTERIOR_SCHEMA || manifest.objectId !== objectId
      || !Array.isArray(manifest.nodes) || manifest.nodes.length > 256) {
    throw new TypeError("OBJECT_INTERIOR_MANIFEST_INVALID");
  }
  const seen = new Set();
  const nodes = manifest.nodes.map((node, index) => {
    if (!isRecord(node)) throw new TypeError("OBJECT_INTERIOR_NODE_INVALID");
    const nodeId = id(node.id, "interior node id");
    if (seen.has(nodeId)) throw new TypeError("OBJECT_INTERIOR_DUPLICATE_NODE");
    seen.add(nodeId);
    const parentId = node.parentId == null ? null : id(node.parentId, "parentId");
    const label = String(node.label ?? nodeId).trim().slice(0, 80);
    const contentRef = node.contentRef == null ? null : id(node.contentRef, "contentRef");
    const objectRef = node.objectRef == null ? null : id(node.objectRef, "objectRef");
    const content = node.content == null ? null : freeze(node.content);
    return freeze({ id: nodeId, parentId, label, contentRef, objectRef, content, index });
  });
  for (const node of nodes) {
    if (node.parentId !== null && !seen.has(node.parentId)) throw new TypeError("OBJECT_INTERIOR_PARENT_MISSING");
  }
  // Reject cycles so Next/Previous cannot trap the viewer in a loop.
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const node of nodes) {
    const visited = new Set([node.id]);
    let parent = node.parentId;
    while (parent !== null) {
      if (visited.has(parent)) throw new TypeError("OBJECT_INTERIOR_CYCLE");
      visited.add(parent);
      parent = byId.get(parent)?.parentId ?? null;
    }
  }
  return Object.freeze(nodes);
}

export function createObjectInteriorNavigator({
  objectId,
  worldId,
  worldVersion,
  manifest,
  cameraAdapter,
  onChange = null,
  initialZoom = 1,
  minZoom = 0.65,
  maxZoom = 4,
} = {}) {
  const targetObjectId = id(objectId, "objectId");
  const targetWorldId = id(worldId, "worldId");
  const targetWorldVersion = id(worldVersion, "worldVersion");
  if (!cameraAdapter || typeof cameraAdapter.applyView !== "function") {
    throw new TypeError("Canonical Lens Stage camera adapter is required");
  }
  const nodes = normalizeManifest(manifest, targetObjectId);
  if (!nodes.length) throw new TypeError("OBJECT_INTERIOR_EMPTY");
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const roots = nodes.filter((node) => node.parentId === null);
  if (roots.length !== 1) throw new TypeError("OBJECT_INTERIOR_REQUIRES_ONE_ROOT");
  const root = roots[0];
  const children = new Map(nodes.map((node) => [node.id, nodes.filter((candidate) => candidate.parentId === node.id)]));
  let mode = "exterior";
  let currentNodeId = root.id;
  let reverse = false;
  let floating = false;
  let zoom = clamp(finite(initialZoom, "initialZoom"), minZoom, maxZoom);
  let revision = 0;
  let closed = false;
  const history = [];

  function snapshot() {
    return freeze({
      schema: OBJECT_INTERIOR_SCHEMA,
      worldId: targetWorldId,
      worldVersion: targetWorldVersion,
      objectId: targetObjectId,
      mode,
      currentNodeId,
      currentNode: nodeById.get(currentNodeId),
      content: nodeById.get(currentNodeId)?.content ?? null,
      objectRef: nodeById.get(currentNodeId)?.objectRef ?? null,
      parentNodeId: nodeById.get(currentNodeId)?.parentId ?? null,
      childCount: children.get(currentNodeId)?.length ?? 0,
      reverse,
      floating,
      zoom,
      revision,
      navigationDepth: mode === "interior" ? history.length : 0,
      transitions: [...history],
    });
  }

  function commit(action, extra = {}) {
    if (closed) throw new Error("OBJECT_NAVIGATOR_CLOSED");
    revision += 1;
    const view = snapshot();
    cameraAdapter.applyView(freeze({
      worldId: targetWorldId,
      worldVersion: targetWorldVersion,
      objectId: targetObjectId,
      mode,
      interiorNodeId: mode === "interior" ? currentNodeId : null,
      zoom,
      reverse,
      floating,
      revision,
      action,
      ...extra,
    }));
    try { onChange?.(view, action); } catch {}
    return view;
  }

  function enter() {
    if (mode === "interior") return snapshot();
    mode = "interior";
    currentNodeId = root.id;
    history.length = 0;
    history.push("enter:" + root.id);
    return commit("enter");
  }

  function exit() {
    if (mode === "exterior") return snapshot();
    mode = "exterior";
    currentNodeId = root.id;
    history.length = 0;
    return commit("exit");
  }

  function navigate(delta) {
    if (mode !== "interior") throw new Error("ENTER_OBJECT_BEFORE_NAVIGATION");
    const siblings = children.get(nodeById.get(currentNodeId).parentId ?? root.id) ?? [root];
    const currentIndex = siblings.findIndex((node) => node.id === currentNodeId);
    const nextIndex = (currentIndex + delta + siblings.length) % siblings.length;
    currentNodeId = siblings[nextIndex].id;
    history.push((delta > 0 ? "next:" : "previous:") + currentNodeId);
    return commit(delta > 0 ? "next" : "previous");
  }

  function next() {
    if (mode !== "interior") throw new Error("ENTER_OBJECT_BEFORE_NAVIGATION");
    const descendants = children.get(currentNodeId) ?? [];
    if (descendants.length) {
      currentNodeId = descendants[0].id;
      history.push("dive:" + currentNodeId);
      return commit("next", { depthChange: 1 });
    }
    return navigate(1);
  }

  function previous() {
    if (mode !== "interior") throw new Error("ENTER_OBJECT_BEFORE_NAVIGATION");
    const parent = nodeById.get(currentNodeId)?.parentId;
    if (parent && parent !== root.id) {
      currentNodeId = parent;
      history.push("up:" + parent);
      return commit("previous", { depthChange: -1 });
    }
    return navigate(-1);
  }

  function showReverse(value = !reverse) {
    reverse = Boolean(value);
    return commit("reverse");
  }

  function setFloat(value = !floating) {
    floating = Boolean(value);
    return commit("float");
  }

  function setZoom(value) {
    zoom = clamp(finite(value, "zoom"), minZoom, maxZoom);
    return commit("zoom");
  }

  function zoomIn(factor = 1.25) {
    return setZoom(zoom * clamp(finite(factor, "zoom factor"), 1.01, 2));
  }

  function zoomOut(factor = 1.25) {
    return setZoom(zoom / clamp(finite(factor, "zoom factor"), 1.01, 2));
  }

  function reset() {
    mode = "exterior";
    currentNodeId = root.id;
    reverse = false;
    floating = false;
    zoom = 1;
    history.length = 0;
    return commit("reset");
  }

  function destroy() {
    if (closed) return;
    closed = true;
    history.length = 0;
    cameraAdapter.detach?.({ objectId: targetObjectId });
  }

  return Object.freeze({
    enter, exit, next, previous, showReverse, setFloat, setZoom, zoomIn, zoomOut, reset, destroy,
    getSnapshot: snapshot,
  });
}


export function createObjectInteriorHierarchy({
  movement,
  objectId,
  worldId,
  worldVersion,
  manifest,
  onChange = null,
  onEnterNested = null,
  onEnterGate = null,
  enterRoot = null,
  exitRoot = null,
} = {}) {
  if (!movement || typeof movement.moveInside !== "function" ||
      typeof movement.enterInterior !== "function" || typeof movement.exitInterior !== "function") {
    throw new TypeError("Canonical #205 movement runtime is required");
  }
  let latest = null;
  const breadcrumbs = [{ objectId, regionId: "root", label: "Object" }];
  const navigator = createObjectInteriorNavigator({
    objectId, worldId, worldVersion, manifest,
    cameraAdapter: {
      applyView(view) {
        latest = Object.freeze({ ...view, movementOwner: "world-movement" });
        onChange?.(latest);
        if (view.action === "enter") enterRoot?.(view);
        if (view.action === "exit") exitRoot?.(view);
      },
      detach() {},
    },
    onChange,
  });
  const nodeById = new Map((manifest?.nodes ?? []).map(node => [node.id, node]));
  function selectRegion(regionId) {
    const aliases = { information:"identity", nested:"nested-objects" };
    const targetId = aliases[regionId] ?? regionId;
    if (!nodeById.has(targetId)) return false;
    for (let attempt=0; attempt<=nodeById.size; attempt++) {
      const snapshot = navigator.getSnapshot();
      if (snapshot.currentNodeId === targetId) {
        breadcrumbs[breadcrumbs.length-1] = Object.freeze({ objectId, regionId, label:nodeById.get(targetId)?.label ?? regionId });
        return snapshot;
      }
      navigator.next();
    }
    return false;
  }
  function gates() {
    const current = nodeById.get(navigator.getSnapshot().currentNodeId);
    const candidates = [
      ...(Array.isArray(current?.content?.gates) ? current.content.gates : []),
      ...(Array.isArray(current?.content?.relationships) ? current.content.relationships : []),
    ];
    return Object.freeze(candidates.filter(g => g && typeof g.targetObjectId === "string" && g.targetObjectId.trim())
      .map(g => Object.freeze({
        gateId: String(g.id ?? g.gateId ?? ""),
        targetObjectId: g.targetObjectId,
        targetRegionId: typeof g.targetRegionId === "string" ? g.targetRegionId : null,
        relation: String(g.relation ?? g.kind ?? "related-object"),
        sourceContentId: String(g.sourceContentId ?? current?.id ?? ""),
      })));
  }
  return Object.freeze({
    enter: navigator.enter,
    selectRegion,
    exit() {
      const result = navigator.exit();
      breadcrumbs.splice(1);
      return result;
    },
    next: navigator.next,
    previous: navigator.previous,
    showReverse: navigator.showReverse,
    setFloat: navigator.setFloat,
    setZoom: navigator.setZoom,
    zoomIn: navigator.zoomIn,
    zoomOut: navigator.zoomOut,
    moveInside(delta) { return movement.moveInside(delta); },
    openContent(contentId) {
      const node = nodeById.get(contentId) ?? [...nodeById.values()].find(n => n.content?.id === contentId);
      if (!node) throw new Error("OBJECT_INTERIOR_CONTENT_NOT_FOUND");
      const result = Object.freeze({ objectId, contentId, content: node.content ?? null, readOnly: true });
      onChange?.(Object.freeze({ action: "open-content", ...result }));
      return result;
    },
    enterNested(targetObjectId) {
      const exists = [...nodeById.values()].some(n => n.objectRef === targetObjectId || n.content?.childObjectId === targetObjectId);
      if (!exists) throw new Error("NESTED_OBJECT_NOT_IN_CANONICAL_INTERIOR");
      if (typeof onEnterNested !== "function") throw new Error("NESTED_OBJECT_HOST_UNAVAILABLE");
      const crumb = Object.freeze({ objectId: targetObjectId, regionId: "root", label: targetObjectId });
      breadcrumbs.push(crumb);
      try { return onEnterNested({ sourceObjectId: objectId, targetObjectId, breadcrumbs: Object.freeze([...breadcrumbs]) }); }
      catch (error) { breadcrumbs.pop(); throw error; }
    },
    exitNested(options) {
      if (breadcrumbs.length <= 1) return false;
      const result = movement.exitNestedInterior?.(options);
      if (result) breadcrumbs.pop();
      return result;
    },
    getGates: gates,
    enterGate(gateId) {
      const gate = gates().find(g => g.gateId === gateId);
      if (!gate) throw new Error("INTERIOR_GATE_NOT_FOUND");
      if (typeof onEnterGate !== "function") throw new Error("INTERIOR_GATE_HOST_UNAVAILABLE");
      breadcrumbs.push(Object.freeze({ objectId: gate.targetObjectId, regionId: gate.targetRegionId ?? "root", label: gate.relation }));
      try { return onEnterGate({ ...gate, breadcrumbs: Object.freeze([...breadcrumbs]) }); }
      catch (error) { breadcrumbs.pop(); throw error; }
    },
    getBreadcrumbs() { return Object.freeze([...breadcrumbs]); },
    getSnapshot() { return Object.freeze({ navigation: navigator.getSnapshot(), movement: movement.getSnapshot(), breadcrumbs: Object.freeze([...breadcrumbs]), gates: gates() }); },
    destroy: navigator.destroy,
  });
}
