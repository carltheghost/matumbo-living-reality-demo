import { buildObjectInformationInterior } from "./object-interior-content.js";
import { createObjectInteriorHierarchy } from "./object-interior-hierarchy.js";

/**
 * Public ObjectSpace facade. It never owns a camera: every transition and
 * movement operation is delegated to the #205 world-movement instance.
 */
export function scaleAwareDiveDuration({ baseMs = 850, fromScale = 1, toScale = 1, reducedMotion = false } = {}) {
  if (![baseMs, fromScale, toScale].every(Number.isFinite) || baseMs <= 0 || fromScale <= 0 || toScale <= 0) {
    throw new TypeError("dive duration and scales must be positive finite numbers");
  }
  if (reducedMotion) return Math.min(160, baseMs);
  const scaleRatio = Math.max(fromScale, toScale) / Math.min(fromScale, toScale);
  return Math.max(420, Math.min(1800, baseMs * (1 + Math.log2(scaleRatio) * 0.22)));
}

export function createObjectSpaceRuntime({
  movement,
  resolveRecord,
  resolveChildren = () => [],
  mountInterior,
  worldId = "world:canonical",
  worldVersion = "unversioned",
  reducedMotion = false,
  onSnapshot = null,
} = {}) {
  if (!movement || typeof movement.enterInterior !== "function" ||
      typeof movement.enterNestedInterior !== "function" ||
      typeof movement.exitInterior !== "function" ||
      typeof movement.exitNestedInterior !== "function" ||
      typeof movement.moveInside !== "function") {
    throw new TypeError("ObjectSpace requires the canonical #205 movement runtime");
  }
  if (typeof resolveRecord !== "function" || typeof mountInterior !== "function") {
    throw new TypeError("canonical record and interior presentation adapters are required");
  }
  const stack = [];
  const disposers = [];
  let destroyed = false;
  const publish = (reason) => {
    const snapshot = getInsideSnapshot();
    onSnapshot?.(Object.freeze({ reason, snapshot }));
    return snapshot;
  };
  function recordFor(objectId) {
    const record = resolveRecord(objectId);
    if (!record || record.id !== objectId) throw new Error("CANONICAL_OBJECT_NOT_FOUND");
    return record;
  }
  function manifestFor(record) {
    const indexedChildren = resolveChildren(record.id) ?? [];
    const children = indexedChildren.length ? indexedChildren : (record.children ?? record.contents ?? record.nestedObjects ?? []);
    const sixLenses = record.information?.evidence?.sixLenses ?? record.semanticSurface?.regions ?? null;
    const evidence = record.evidence ?? record.evidenceRecords ??
      (sixLenses && typeof sixLenses === "object" && !Array.isArray(sixLenses)
        ? Object.entries(sixLenses).map(([id,value]) => ({id,label:id,value,sourcePath:`information.evidence.sixLenses.${id}`}))
        : sixLenses);
    const history = record.history ?? record.events ?? record.revisions ?? record.life?.history ?? record.information?.history;
    const manifest = buildObjectInformationInterior(record, { children, evidence, history, provenance:record.provenance ?? record.information?.provenance ?? null });
    const links = [
      ...(Array.isArray(record.relationships) ? record.relationships : []),
      ...(Array.isArray(record.deeds) ? record.deeds : []),
      ...(Array.isArray(record.portals) ? record.portals : []),
    ].filter(item => item && typeof item.targetObjectId === "string");
    const nodes = manifest.nodes.map((node,index) => index === 0
      ? Object.freeze({ ...node, content: Object.freeze({ ...(node.content ?? {}), gates: Object.freeze(links) }) })
      : node);
    return Object.freeze({ ...manifest, nodes: Object.freeze(nodes) });
  }
  function enterInside(objectId, regionId = null) {
    if (destroyed) throw new Error("OBJECT_SPACE_CLOSED");
    const record = recordFor(objectId);
    const manifest = manifestFor(record);
    const regionAlias = { information:"identity", nested:"nested-objects" };
    if (regionId && !manifest.nodes.some(node => node.id === (regionAlias[regionId] ?? regionId))) {
      throw new Error("OBJECT_INTERIOR_REGION_NOT_FOUND");
    }
    const geometry = mountInterior(record);
    if (!geometry || !geometry.entry || !geometry.inside) throw new Error("OBJECT_INTERIOR_GEOMETRY_UNAVAILABLE");
    const parent = stack.at(-1) ?? null;
    const durationMs = scaleAwareDiveDuration({
      baseMs: geometry.durationMs ?? 850,
      fromScale: parent?.scale ?? 1,
      toScale: geometry.scale ?? 1,
      reducedMotion,
    });
    const movementOptions = {
      objectId, entry: geometry.entry, inside: geometry.inside, target: geometry.target ?? geometry.inside,
      solids: geometry.solids ?? [], clearanceRadius: geometry.clearanceRadius ?? 0.18,
      durationMs, reducedMotion,
    };
    const entered = parent
      ? movement.enterNestedInterior(movementOptions)
      : movement.enterInterior(movementOptions);
    if (!entered) {
      geometry.dispose?.();
      return false;
    }
    const hierarchy = createObjectInteriorHierarchy({
      movement, objectId, worldId, worldVersion, manifest,
      enterRoot: () => {},
      exitRoot: () => {},
      onChange: () => publish("hierarchy-change"),
      onEnterNested: ({ targetObjectId }) => enterInside(targetObjectId),
      onEnterGate: ({ targetObjectId, targetRegionId }) => enterInside(targetObjectId, targetRegionId),
    });
    const context = Object.freeze({ objectId, record, geometry, hierarchy, scale: geometry.scale ?? 1, regionId });
    stack.push(context);
    hierarchy.enter();
    if (regionId && !hierarchy.selectRegion(regionId)) throw new Error("OBJECT_INTERIOR_REGION_NOT_FOUND");
    return publish(parent ? "nested-enter" : "enter");
  }
  function moveInside(delta) {
    if (!stack.length) throw new Error("OBJECT_SPACE_NOT_INSIDE");
    const moved = movement.moveInside(delta);
    if (moved) publish("move");
    return moved;
  }
  function selectRegion(regionId) {
    const current = stack.at(-1);
    if (!current) throw new Error("OBJECT_SPACE_NOT_INSIDE");
    const region = current.geometry.contentIndex?.regions?.find(item => item.id === regionId);
    if (!region) throw new Error("OBJECT_INTERIOR_REGION_NOT_FOUND");
    if (!current.hierarchy.selectRegion(regionId)) throw new Error("OBJECT_INTERIOR_REGION_NOT_NAVIGABLE");
    const result = Object.freeze({ objectId:current.objectId, regionId, label:region.label, count:region.count,
      contentIds:Object.freeze(region.entries.map(entry=>entry.id)), entries:region.entries, readOnly:true });
    publish("select-region");
    return result;
  }
  function openContent(contentId) {
    const current = stack.at(-1);
    if (!current) throw new Error("OBJECT_SPACE_NOT_INSIDE");
    const region = current.geometry.contentIndex?.regions?.find(item => item.entries.some(entry => entry.id === contentId));
    const item = region?.entries?.find(entry => entry.id === contentId);
    const result = item
      ? Object.freeze({ objectId:current.objectId, contentId, regionId:region.id, content:item, readOnly:true, selected:true })
      : current.hierarchy.openContent(contentId);
    publish("open-content");
    return result;
  }
  function enterNested(objectId) {
    const current = stack.at(-1);
    if (!current) throw new Error("OBJECT_SPACE_NOT_INSIDE");
    return current.hierarchy.enterNested(objectId);
  }
  function enterGate(gateId) {
    const current = stack.at(-1);
    if (!current) throw new Error("OBJECT_SPACE_NOT_INSIDE");
    return current.hierarchy.enterGate(gateId);
  }
  function exitInside() {
    const current = stack.at(-1);
    if (!current) return false;
    if (stack.length > 1) {
      const ok = movement.exitNestedInterior({ reducedMotion });
      if (!ok) return false;
      current.hierarchy.exit();
      const disposeOnReturn = ({ type }) => {
        if (type !== "nested-interior-exited") return;
        movementUnsub?.();
        current.geometry.dispose?.();
        stack.pop();
        publish("nested-exit");
      };
      const movementUnsub = movement.subscribe("nested-interior-exited", disposeOnReturn);
      disposers.push(movementUnsub);
      return true;
    }
    const ok = movement.exitInterior({ solids: current.geometry.solids ?? [], reducedMotion });
    if (!ok) return false;
    current.hierarchy.exit();
    const disposeOnReturn = ({ type }) => {
      if (type !== "interior-exited") return;
      movementUnsub?.();
      current.geometry.dispose?.();
      stack.pop();
      publish("exit");
    };
    const movementUnsub = movement.subscribe("interior-exited", disposeOnReturn);
    disposers.push(movementUnsub);
    return true;
  }
  function getInsideSnapshot() {
    return Object.freeze({
      schema: "matumbo.object-space-snapshot/1",
      inside: stack.length > 0,
      depth: stack.length,
      objectPath: Object.freeze(stack.map(item => Object.freeze({ objectId: item.objectId, regionId: item.regionId ?? null }))),
      breadcrumbs: Object.freeze(stack.map(item => Object.freeze({ objectId: item.objectId, label: item.record.label ?? item.record.name ?? item.objectId }))),
      current: stack.at(-1)?.hierarchy.getSnapshot() ?? null,
      movementOwner: "world-movement",
      readOnlyContentProjection: true,
    });
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const unsubscribe of disposers) unsubscribe?.();
    for (const item of stack.splice(0)) {
      item.hierarchy.destroy?.();
      item.geometry.dispose?.();
    }
  }
  return Object.freeze({
    enterInside, moveInside, selectRegion, openContent, enterNested, enterGate, exitInside, getInsideSnapshot, destroy,
    get depth() { return stack.length; },
  });
}
