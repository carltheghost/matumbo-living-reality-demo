/**
 * Canonical home-anchor and placement reconciliation contract.
 * The registry is derived from canonical records and does not mutate them.
 */
export const HOME_ANCHOR_SCHEMA = "matumbo.home-anchor/v1";
export const PLACEMENT_REPORT_SCHEMA = "matumbo.placement-report/v1";

function finitePoint(value, label) {
  if (!value || !["x","y","z"].every((key)=>Number.isFinite(value[key]))) {
    throw new TypeError(`${label} must contain finite x/y/z coordinates`);
  }
  return Object.freeze({x:value.x,y:value.y,z:value.z});
}

export function createHomeAnchor(record = {}, defaults = {}) {
  if (!record || typeof record.id !== "string" || !record.id.trim()) {
    throw new TypeError("canonical object requires a stable id");
  }
  const declared = record.homeAnchor ?? record.anchor ?? {};
  const position = finitePoint(declared.position ?? defaults.position ?? record.position, "home anchor position");
  const rotation = declared.rotation ?? defaults.rotation ?? {x:0,y:0,z:0};
  const scale = declared.scale ?? defaults.scale ?? {x:1,y:1,z:1};
  const tolerance = declared.tolerance ?? defaults.tolerance ?? 0.05;
  if (![rotation.x,rotation.y,rotation.z,scale.x,scale.y,scale.z,tolerance].every(Number.isFinite) ||
      scale.x<=0 || scale.y<=0 || scale.z<=0 || tolerance<0) {
    throw new TypeError("home anchor rotation, scale and tolerance must be finite and scale positive");
  }
  return Object.freeze({
    schema:HOME_ANCHOR_SCHEMA,
    objectId:record.id,
    worldId:String(record.worldId ?? defaults.worldId ?? "world:canonical"),
    worldVersion:String(record.worldVersion ?? defaults.worldVersion ?? ""),
    position,
    rotation:Object.freeze({x:rotation.x,y:rotation.y,z:rotation.z}),
    scale:Object.freeze({x:scale.x,y:scale.y,z:scale.z}),
    tolerance,
    source:declared.source ?? "canonical-record",
  });
}

/**
 * Reconcile observed render poses against canonical home anchors. Reports
 * missing, unanchored and drifted objects; never teleports by itself.
 */
export function reconcileHomeAnchors(records = [], observed = [], options = {}) {
  if (!Array.isArray(records) || !Array.isArray(observed)) throw new TypeError("records and observed poses must be arrays");
  const byId = new Map(observed.map((pose)=>[pose?.id,pose]));
  const anchors = [];
  const missing = [];
  const unanchored = [];
  const drifted = [];
  for (const record of records) {
    if (!record?.homeAnchor && !record?.anchor && !record?.position && !options.resolveAnchor) {
      unanchored.push(record?.id ?? null);
      continue;
    }
    let anchor;
    try {
      anchor = options.resolveAnchor?.(record) ?? createHomeAnchor(record, options.defaults);
    } catch {
      unanchored.push(record.id);
      continue;
    }
    anchors.push(anchor);
    const pose = byId.get(record.id);
    if (!pose) {
      missing.push(anchor);
      continue;
    }
    const position = finitePoint(pose.position, "observed position");
    const distance = Math.hypot(
      position.x-anchor.position.x,
      position.y-anchor.position.y,
      position.z-anchor.position.z,
    );
    const tolerance = options.tolerance ?? anchor.tolerance;
    if (distance > tolerance) drifted.push(Object.freeze({objectId:record.id,anchor,distance,observed:position}));
  }
  const known = new Set(records.map((record)=>record?.id));
  const unknown = observed.filter((pose)=>!known.has(pose?.id)).map((pose)=>pose?.id ?? null);
  return Object.freeze({
    schema:PLACEMENT_REPORT_SCHEMA,
    anchors:Object.freeze(anchors),
    missing:Object.freeze(missing),
    unanchored:Object.freeze(unanchored),
    drifted:Object.freeze(drifted),
    unknown:Object.freeze(unknown),
    clean:missing.length===0 && unanchored.length===0 && drifted.length===0 && unknown.length===0,
    canonicalRecordsMutated:false,
  });
}

/** Apply only a previously reviewed report through the host renderer adapter. */
export function restoreHomeAnchors(report, applyPose) {
  if (report?.schema!==PLACEMENT_REPORT_SCHEMA || typeof applyPose!=="function") {
    throw new TypeError("valid placement report and applyPose callback are required");
  }
  const corrections = [...report.missing, ...report.drifted.map((item)=>item.anchor)];
  for (const anchor of corrections) applyPose(anchor.objectId, anchor);
  return Object.freeze({restored:corrections.length,objectIds:Object.freeze(corrections.map((anchor)=>anchor.objectId)),canonicalRecordsMutated:false});
}

/**
 * Runtime registry captures one home pose per canonical ID. Hosts should
 * seed it from authoritative placement metadata where present; otherwise
 * they may explicitly capture the initial canonical projection pose.
 */
export function createHomeAnchorRegistry({ worldId = "world:canonical", worldVersion = "", tolerance = 0.05 } = {}) {
  const anchors = new Map();
  function seed(records, resolvePosition) {
    if (!Array.isArray(records) || typeof resolvePosition !== "function") {
      throw new TypeError("records and resolvePosition are required");
    }
    for (const record of records) {
      if (!record?.id || anchors.has(record.id)) continue;
      const resolved = record.homeAnchor?.position ?? record.anchor?.position ?? resolvePosition(record);
      if (!resolved) continue;
      anchors.set(record.id, createHomeAnchor(record, {
        worldId, worldVersion, tolerance, position: resolved,
      }));
    }
    return getAnchors();
  }
  function getAnchors() { return Object.freeze([...anchors.values()]); }
  function reconcile(records, getObservedPosition) {
    if (typeof getObservedPosition !== "function") throw new TypeError("getObservedPosition is required");
    const observed = [];
    for (const anchor of anchors.values()) {
      const position = getObservedPosition(anchor.objectId);
      if (position) observed.push({ id: anchor.objectId, position });
    }
    const anchorRecords = [...anchors.values()].map((anchor) => ({
      id: anchor.objectId, worldId: anchor.worldId, worldVersion: anchor.worldVersion,
      homeAnchor: { position: anchor.position, rotation: anchor.rotation, scale: anchor.scale, tolerance: anchor.tolerance },
    }));
    return reconcileHomeAnchors(anchorRecords, observed, { tolerance });
  }
  function restore(report, applyPose) { return restoreHomeAnchors(report, applyPose); }
  return Object.freeze({ seed, getAnchors, reconcile, restore, get size() { return anchors.size; } });
}
