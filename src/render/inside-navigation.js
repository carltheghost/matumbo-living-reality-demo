/**
 * Reusable inside-navigation math for canonical Three.js object spaces.
 *
 * This module does not create a renderer, scene, or second world. It computes
 * a safe interior camera pose from an object's world-space bounds and returns
 * an explicit restore snapshot. The host owns input, collision and rendering.
 */
const finite3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function normalizeBounds(bounds) {
  if (!bounds || !finite3(bounds.min) || !finite3(bounds.max)) throw new TypeError("World-space bounds require finite min/max triples.");
  const min = bounds.min.map(Number), max = bounds.max.map(Number);
  for (let axis = 0; axis < 3; axis++) if (max[axis] <= min[axis]) throw new RangeError("Interior bounds must have positive volume on every axis.");
  const size = max.map((v, i) => v - min[i]);
  const center = min.map((v, i) => (v + max[i]) / 2);
  return Object.freeze({ min: Object.freeze(min), max: Object.freeze(max), size: Object.freeze(size), center: Object.freeze(center) });
}

export function planInsideView(bounds, {
  entry = "front",
  depthRatio = 0.18,
  verticalRatio = 0,
  marginRatio = 0.12,
  nearRatio = 0.015,
  farRatio = 4,
} = {}) {
  const b = normalizeBounds(bounds);
  if (!["front", "back", "left", "right", "top", "bottom", "center"].includes(entry)) throw new TypeError("Unknown interior entry face.");
  for (const [name, value] of Object.entries({ depthRatio, verticalRatio, marginRatio, nearRatio, farRatio })) {
    if (!Number.isFinite(value)) throw new TypeError(`${name} must be finite.`);
  }
  const minDim = Math.min(...b.size);
  const margin = clamp(marginRatio, 0.02, 0.35) * minDim;
  const depth = clamp(depthRatio, 0.08, 0.48);
  const yOffset = clamp(verticalRatio, -0.35, 0.35) * b.size[1];
  const xMid = b.center[0], yMid = clamp(b.center[1] + yOffset, b.min[1] + margin, b.max[1] - margin), zMid = b.center[2];
  const x = clamp(xMid, b.min[0] + margin, b.max[0] - margin);
  const y = yMid;
  const z = clamp(zMid, b.min[2] + margin, b.max[2] - margin);
  let position;
  let target;
  switch (entry) {
    case "front": position = [x, y, b.max[2] - margin]; target = [x, y, b.center[2]]; break;
    case "back": position = [x, y, b.min[2] + margin]; target = [x, y, b.center[2]]; break;
    case "left": position = [b.min[0] + margin, y, z]; target = [b.center[0], y, z]; break;
    case "right": position = [b.max[0] - margin, y, z]; target = [b.center[0], y, z]; break;
    case "top": position = [x, b.max[1] - margin, z]; target = [x, b.center[1], z]; break;
    case "bottom": position = [x, b.min[1] + margin, z]; target = [x, b.center[1], z]; break;
    default: position = [...b.center]; target = [b.center[0], b.center[1], b.center[2] - minDim]; break;
  }
  const distance = Math.hypot(...position.map((v, i) => v - target[i]));
  const near = Math.max(0.005, minDim * clamp(nearRatio, 0.001, 0.1));
  const far = Math.max(near * 10, Math.max(...b.size) * clamp(farRatio, 1, 20));
  return Object.freeze({
    bounds: b, entry, position: Object.freeze(position), target: Object.freeze(target),
    near, far, interiorScale: minDim, suggestedDepth: clamp(depth, 0.08, 0.48),
    distance, margin,
  });
}

export function createInsideNavigation({ camera, controls, getWorldBounds, resolveObject = (id) => id, getObjectSpaceRecord = null, onChange = () => {} } = {}) {
  if (!camera?.position || !controls?.target || typeof getWorldBounds !== "function") {
    throw new TypeError("Inside navigation requires the canonical camera, controls and world-bounds resolver.");
  }
  let current = null;
  function enter(objectId, options = {}) {
    if (current) throw new Error("Exit the current interior before entering another object.");
    const object = resolveObject(objectId);
    if (!object) throw new Error("Object does not exist in the current world.");
    const bounds = getWorldBounds(object);
    const objectSpace = typeof getObjectSpaceRecord === "function" ? getObjectSpaceRecord(object, objectId) : null;
    if (!objectSpace?.content?.items?.length) throw new Error("EMPTY_OBJECT_INTERIOR: canonical evidence, history or nested objects must be bound before entry.");
    const plan = planInsideView(bounds, options);
    current = {
      objectId: typeof objectId === "string" ? objectId : object.id,
      position: camera.position.clone(), target: controls.target.clone(),
      near: camera.near, far: camera.far, zoom: camera.zoom,
      minDistance: controls.minDistance, maxDistance: controls.maxDistance,
      plan, objectSpace,
    };
    camera.position.set(...plan.position);
    controls.target.set(...plan.target);
    camera.near = plan.near; camera.far = plan.far;
    controls.minDistance = Math.max(0.005, plan.interiorScale * 0.015);
    controls.maxDistance = Math.max(controls.minDistance * 4, plan.interiorScale * 1.5);
    camera.updateProjectionMatrix?.();
    controls.update?.();
    onChange(Object.freeze({ state: "inside", objectId: current.objectId, plan, content: current.objectSpace.content }));
    return Object.freeze({ objectId: current.objectId, plan, content: current.objectSpace.content });
  }
  function exit() {
    if (!current) return false;
    const saved = current; current = null;
    camera.position.copy(saved.position);
    controls.target.copy(saved.target);
    camera.near = saved.near; camera.far = saved.far; camera.zoom = saved.zoom;
    controls.minDistance = saved.minDistance; controls.maxDistance = saved.maxDistance;
    camera.updateProjectionMatrix?.(); controls.update?.();
    onChange(Object.freeze({ state: "outside", objectId: saved.objectId }));
    return true;
  }
  function snapshot() {
    return Object.freeze({ inside: Boolean(current), objectId: current?.objectId ?? null, plan: current?.plan ?? null, content: current?.objectSpace?.content ?? null });
  }
  return Object.freeze({ enter, exit, getSnapshot: snapshot });
}
