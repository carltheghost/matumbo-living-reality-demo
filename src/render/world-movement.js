import { createViewContextSnapshot, createViewContextUpdate } from "../domains/view-context.js";
import { createInteriorTransition, isInteriorPathClear } from "../domains/object-interior.js";

/**
 * Canonical world movement adapter.
 *
 * Reuses the host's existing Three.js camera, OrbitControls, renderer and
 * world object index. It does not create a second scene or avatar renderer.
 * Camera movement is local presentation state; object transforms and domain
 * state are never mutated by locomotion.
 */
export const WORLD_MOVEMENT_SOURCE = "world-movement";
export const WORLD_MOVEMENT_MODES = Object.freeze(["orbit", "walk", "fly"]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const freeze = (value) => Object.freeze(value);

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function point(value, field = "position") {
  if (!value || !["x", "y", "z"].every((key) => Number.isFinite(value[key]))) {
    throw new TypeError(`${field} must contain finite x/y/z coordinates`);
  }
  return { x: value.x, y: value.y, z: value.z };
}

function copyPoint(target, source) {
  target.set(source.x, source.y, source.z);
}

// Follow the same doorway segments that passed the swept collision checks.
// One elapsed-time clock covers the whole route, including reduced motion.
function createInteriorRoute({ from, via, to, durationMs, reducedMotion }) {
  if (!via) return createInteriorTransition({ from, to, durationMs, reducedMotion });
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const firstLength = distance(from, via), secondLength = distance(via, to);
  const progress = createInteriorTransition({ from: { x: 0, y: 0, z: 0 }, to: { x: 1, y: 0, z: 0 }, durationMs, reducedMotion });
  return Object.freeze({ from, to, durationMs: progress.durationMs, sample(elapsedMs) {
    const phase = progress.sample(elapsedMs), travelled = phase.x * (firstLength + secondLength);
    const first = travelled <= firstLength;
    const start = first ? from : via, end = first ? via : to;
    const length = first ? firstLength : secondLength;
    const t = length ? Math.min(1, (travelled - (first ? 0 : firstLength)) / length) : 1;
    return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t,
      z: start.z + (end.z - start.z) * t, complete: phase.complete };
  } });
}

function cameraSnapshot(camera, controls, avatarPosition, selectedObjectId, revision, mode) {
  const q = camera.quaternion;
  return freeze({
    source: WORLD_MOVEMENT_SOURCE,
    mode,
    avatarPosition: freeze({ x: avatarPosition.x, y: avatarPosition.y, z: avatarPosition.z }),
    avatarOrientation: freeze({ x: q.x, y: q.y, z: q.z, w: q.w }),
    camera: freeze({
      position: freeze({ x: camera.position.x, y: camera.position.y, z: camera.position.z }),
      quaternion: freeze({ x: q.x, y: q.y, z: q.z, w: q.w }),
      target: freeze({ x: controls.target.x, y: controls.target.y, z: controls.target.z }),
    }),
    selectedObjectId: selectedObjectId ?? null,
    viewRevision: revision,
    localOnly: true,
    simulation: true,
    externalNetwork: false,
    worldMutation: false,
  });
}

/**
 * @param {object} options
 * @param {object} options.THREE Injected Three.js namespace.
 * @param {object} options.camera Existing canonical camera.
 * @param {object} options.controls Existing OrbitControls instance.
 * @param {Element} options.domElement Existing renderer canvas.
 * @param {object} options.documentRoot Document-like host.
 * @param {Function} options.getColliders Returns meshes that are solid for movement.
 * @param {Function} options.getSelectedObjectId Returns the currently selected canonical object ID.
 * @param {Function} options.onViewContext Receives coalesced view-context changes.
 * @param {number} options.floorY Walk-mode floor height.
 * @param {number} options.collisionRadius Approximate avatar collision radius.
 * @param {Function} options.now Monotonic presentation clock in milliseconds.
 */
export function createWorldMovement({
  THREE,
  camera,
  controls,
  domElement = camera?.element ?? null,
  documentRoot = globalThis.document,
  getColliders = () => [],
  getSelectedObjectId = () => null,
  onSelectedObjectId = null,
  getObjectIndex = null,
  resolveObjectPosition = null,
  receiverId = null,
  onViewContext = null,
  floorY = 0,
  collisionRadius = 0.38,
  worldId = "world:canonical",
  worldVersion = "unversioned",
  sessionId = null,
  presenterId = "local:presenter",
  speed = 5,
  flySpeed = 7,
  now = () => globalThis.performance?.now?.() ?? Date.now(),
} = {}) {
  if (!THREE?.Vector3 || !camera?.position || !controls?.target) {
    throw new TypeError("World movement requires the existing Three.js camera and OrbitControls");
  }
  const element = domElement ?? controls.domElement ?? null;
  const avatarPosition = camera.position.clone();
  const velocity = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const right = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const candidate = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const keys = new Set();
  const listeners = new Map();
  const lensListeners = new Map();
  let mode = "orbit";
  let revision = 0;
  let selectedObjectId = getSelectedObjectId?.() ?? null;
  let destroyed = false;
  let lastSnapshot = null;
  let lastPublishAt = 0;
  let pendingReason = null;
  let onControlsChange = null;
  let movePad = null;
  let modeButton = null;
  let interiorFlight = null;
  let savedExteriorPose = null;
  let activeInteriorId = null;
  let priorMode = "orbit";
  let interiorSolids = [];
  let interiorClearanceRadius = 0.18;
  let priorInteriorCameraPosition = null;
  const interiorStack = [];
  let activeInteriorOccluders = [];

  function captureObserverPose() {
    const quaternion = camera.quaternion ?? {x:0,y:0,z:0,w:1};
    const up = camera.up ?? {x:0,y:1,z:0};
    const controlKeys = ["enabled","minDistance","maxDistance","minZoom","maxZoom","enableRotate","enablePan","enableZoom",
      "enableDamping","dampingFactor","screenSpacePanning","autoRotate","autoRotateSpeed"];
    const controlState = {};
    for (const key of controlKeys) if (key in controls) controlState[key] = controls[key];
    return {
      position:point(camera.position,"camera position"),
      quaternion:freeze({x:quaternion.x,y:quaternion.y,z:quaternion.z,w:quaternion.w}),
      up:point(up,"camera up"),
      zoom:camera.zoom,near:camera.near,far:camera.far,fov:camera.fov,aspect:camera.aspect,
      target:point(controls.target,"camera target"),mode,
      controls:controlState,
    };
  }
  function restoreObserverPose(saved) {
    if (!saved) return;
    for (const [key,value] of Object.entries(saved.controls??{})) controls[key]=value;
    for (const key of ["zoom","near","far","fov","aspect"]) if (saved[key] !== undefined) camera[key] = saved[key];
    mode=saved.mode;
    // A flight suspends normal updates. Discard any old pointer inertia before
    // restoring both target and pose, so the next host frame cannot replay it.
    const damping = controls.enableDamping;
    if (typeof damping === "boolean") controls.enableDamping = false;
    try { controls.update?.(); } finally {
      if (typeof damping === "boolean") controls.enableDamping = damping;
    }
    controls.target.set(saved.target.x,saved.target.y,saved.target.z);
    camera.position.set(saved.position.x,saved.position.y,saved.position.z);
    if (camera.quaternion?.set) camera.quaternion.set(saved.quaternion.x,saved.quaternion.y,saved.quaternion.z,saved.quaternion.w);
    else if (camera.quaternion) Object.assign(camera.quaternion,saved.quaternion);
    if (camera.up?.set) camera.up.set(saved.up.x,saved.up.y,saved.up.z);
    else if (camera.up) Object.assign(camera.up,saved.up);
    camera.updateProjectionMatrix?.();
    camera.updateMatrixWorld?.(true);
  }
  function hideDesignatedOccluders(occluders=[]) {
    if (!Array.isArray(occluders)) throw new TypeError("interior occluders must be an array");
    const changed=[];
    for (const object of occluders) {
      if (!object || typeof object.visible!=="boolean") throw new TypeError("designated occluder must expose visibility");
      changed.push({object,visible:object.visible});
    }
    for (const entry of changed) entry.object.visible=false;
    return changed;
  }
  function restoreDesignatedOccluders(entries=[]) {
    for (const entry of entries) if (entry?.object) entry.object.visible=entry.visible;
  }

  const options = {
    floorY: finite(floorY),
    collisionRadius: clamp(finite(collisionRadius, 0.38), 0.1, 2),
    speed: clamp(finite(speed, 5), 0.25, 20),
    flySpeed: clamp(finite(flySpeed, 7), 0.25, 30),
    worldId: String(worldId),
    worldVersion: String(worldVersion),
    sessionId: sessionId == null
      ? `local:${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`
      : String(sessionId),
    presenterId: String(presenterId),
    receiverId: receiverId == null ? null : String(receiverId),
  };

  function emit(type, detail) {
    const event = freeze({ type, detail, source: WORLD_MOVEMENT_SOURCE });
    for (const callback of listeners.get(type) ?? []) callback(event);
    for (const callback of listeners.get("*") ?? []) callback(event);
  }

  function updateModeControls() {
    if (movePad) movePad.style.display = mode === "orbit" ? "none" : "grid";
    if (modeButton) modeButton.textContent = mode === "orbit" ? "Enter walk" : mode === "walk" ? "Enter fly" : "Return to orbit";
  }

  function makeSnapshot() {
    selectedObjectId = getSelectedObjectId?.() ?? selectedObjectId ?? null;
    return cameraSnapshot(camera, controls, avatarPosition, selectedObjectId, revision, mode);
  }

  function publish(reason, force = false, silent = false) {
    if (destroyed) return null;
    const time = now();
    // Camera motion is sampled at <=12.5 Hz for lens subscribers. Mode,
    // teleport and selection changes publish immediately.
    if (!force && time - lastPublishAt < 80) {
      pendingReason = reason;
      return lastSnapshot;
    }
    lastPublishAt = time;
    pendingReason = null;
    revision += 1;
    const view = makeSnapshot();
    const objectIndex = getObjectIndex?.() ?? { worldVersion: options.worldVersion, objectIds: [] };
    const viewContext = createViewContextSnapshot({
      worldId: options.worldId,
      worldVersion: options.worldVersion,
      sessionId: options.sessionId,
      presenterId: options.presenterId,
      receiverId: options.receiverId,
      cameraAuthority: options.presenterId,
      cameraMode: "presenter",
      viewRevision: revision,
      camera: view.camera,
      selectedObjectId,
    }, objectIndex);
    const viewUpdate = lastSnapshot?.viewContext
      ? createViewContextUpdate(lastSnapshot.viewContext, {
          camera: view.camera,
          selectedObjectId,
        }, objectIndex)
      : null;
    const context = freeze({
      schema: "matumbo.movement-context/v1",
      worldId: options.worldId,
      worldVersion: options.worldVersion,
      sessionId: options.sessionId,
      presenterId: options.presenterId,
      viewRevision: revision,
      reason,
      view,
      viewContext,
      viewUpdate,
    });
    lastSnapshot = context;
    if(!silent){
      onViewContext?.(context);
      emit("view", context);
      for (const [lensId, callbacks] of lensListeners) {
        const contribution = freeze({ lensId, context });
        for (const callback of callbacks) callback(contribution);
      }
    }
    return context;
  }

  function collides(from, to) {
    const delta = to.clone().sub(from);
    const distance = delta.length();
    if (distance <= 1e-6) return false;
    direction.copy(delta).normalize();
    const colliders = getColliders?.() ?? [];
    if (!Array.isArray(colliders) || colliders.length === 0) return false;
    raycaster.set(from, direction);
    raycaster.near = 0;
    raycaster.far = distance + options.collisionRadius;
    const hits = raycaster.intersectObjects(colliders.filter(Boolean), true);
    return hits.some((hit) => hit.distance < distance + options.collisionRadius);
  }

  function applyTranslation(delta, reason = "locomotion") {
    if (destroyed || mode === "orbit") return false;
    const from = camera.position.clone();
    candidate.copy(from).add(delta);
    if (mode === "walk") candidate.y = options.floorY + options.collisionRadius;
    if (collides(from, candidate)) {
      emit("collision", freeze({ from: point(from), attempted: point(candidate), blocked: true }));
      return false;
    }
    const applied = candidate.clone().sub(from);
    camera.position.copy(candidate);
    controls.target.add(applied);
    avatarPosition.add(applied);
    controls.update?.();
    publish(reason);
    return true;
  }

  function setMode(nextMode) {
    if (!WORLD_MOVEMENT_MODES.includes(nextMode)) throw new TypeError("unsupported movement mode");
    if (activeInteriorId || interiorFlight) return false;
    if (mode === nextMode) return getSnapshot();
    mode = nextMode;
    keys.clear();
    if (mode === "walk") {
      const adjustment = options.floorY + options.collisionRadius - avatarPosition.y;
      if (Math.abs(adjustment) > 1e-6) {
        const delta = new THREE.Vector3(0, adjustment, 0);
        camera.position.add(delta);
        controls.target.add(delta);
        avatarPosition.add(delta);
      }
    }
    controls.enabled = mode === "orbit";
    updateModeControls();
    publish("mode-change", true);
    return getSnapshot();
  }

  function move(input = {}, dt = 1 / 60) {
    if (destroyed || mode === "orbit" || mode === "interior" || activeInteriorId || interiorFlight) return false;
    const safeDt = clamp(finite(dt, 1 / 60), 0, 0.05);
    const x = clamp(finite(input.x), -1, 1);
    const y = clamp(finite(input.y), -1, 1);
    const z = clamp(finite(input.z), -1, 1);
    camera.getWorldDirection(forward);
    forward.y = mode === "walk" ? 0 : forward.y;
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
    forward.normalize();
    right.crossVectors(forward, camera.up).normalize();
    direction.set(0, 0, 0)
      .addScaledVector(right, x)
      .addScaledVector(forward, z)
      .addScaledVector(camera.up, mode === "fly" ? y : 0);
    if (mode === "walk") direction.y = 0;
    if (direction.lengthSq() < 1e-8) return false;
    direction.normalize();
    const multiplier = mode === "fly" ? options.flySpeed : options.speed;
    return applyTranslation(direction.multiplyScalar(multiplier * safeDt), "locomotion");
  }

  function teleport(destination, { target = null, mode: destinationMode = mode } = {}) {
    if (destroyed || activeInteriorId || interiorFlight) return false;
    if (!WORLD_MOVEMENT_MODES.includes(destinationMode)) throw new TypeError("unsupported destination mode");
    const next = point(destination, "destination");
    const from = camera.position.clone();
    candidate.set(next.x, destinationMode === "walk" ? options.floorY + options.collisionRadius : next.y, next.z);
    if (collides(from, candidate)) {
      emit("collision", freeze({ from: point(from), attempted: point(candidate), blocked: true, teleport: true }));
      return false;
    }
    const delta = candidate.clone().sub(from);
    camera.position.copy(candidate);
    controls.target.add(delta);
    if (target) {
      const focusTarget = point(target, "teleport target");
      controls.target.set(focusTarget.x, focusTarget.y, focusTarget.z);
    }
    avatarPosition.copy(candidate);
    mode = destinationMode;
    controls.enabled = mode === "orbit";
    updateModeControls();
    keys.clear();
    controls.update?.();
    publish("teleport", true);
    return true;
  }

  function enterInterior({ objectId, entry, inside, target = null, exit = null, solids = [], occluders = [], clearanceRadius = 0.18, durationMs = 900, reducedMotion = false } = {}) {
    if (destroyed || interiorFlight || activeInteriorId) return false;
    const id = requiredInteriorId(objectId);
    const index = getObjectIndex?.() ?? { worldVersion: options.worldVersion, objectIds: [] };
    const ids = index.objectIds instanceof Set ? index.objectIds : new Set(index.objectIds ?? []);
    if (index.worldVersion !== options.worldVersion || !ids.has(id)) {
      throw new TypeError("interior object is not present in the pinned world version");
    }
    const from = point(camera.position, "exterior camera position");
    const destination = point(entry, "interior entry");
    const chamber = point(inside, "interior camera position");
    const chamberTarget = target ? point(target, "interior camera target") : chamber;
    const collisionSpheres = Array.isArray(solids) ? solids : [];
    if (!isInteriorPathClear(from, destination, collisionSpheres, clearanceRadius) ||
        !isInteriorPathClear(destination, chamber, collisionSpheres, clearanceRadius)) {
      emit("interior-blocked", freeze({ objectId: id }));
      return false;
    }
    const observerPose = captureObserverPose();
    const transition = createInteriorRoute({ from, via: destination, to: chamber, durationMs, reducedMotion });
    const hiddenOccluders = hideDesignatedOccluders(occluders);
    savedExteriorPose = {...observerPose, hiddenOccluders, entry: destination};
    activeInteriorOccluders = hiddenOccluders;
    interiorSolids = collisionSpheres;
    interiorClearanceRadius = clearanceRadius;
    priorInteriorCameraPosition = from;
    priorMode = mode;
    activeInteriorId = id;
    mode = "interior";
    keys.clear();
    controls.enabled = false;
    interiorFlight = { kind: "enter", path: transition, elapsed: 0, startedAt: now(), entry: destination, insideTarget: chamberTarget, exit: exit ? point(exit, "interior exit") : from, objectId: id };
    emit("interior-enter-start", freeze({ objectId: id }));
    publish("interior-enter-start", true);
    return true;
  }

  /** Continuous nested dive: preserve the exterior pose and push the parent interior observer. */
  function enterNestedInterior({ objectId, entry, inside, target = null, solids = [], occluders = [], clearanceRadius = 0.18, durationMs = 760, reducedMotion = false } = {}) {
    if (destroyed || interiorFlight || !activeInteriorId) return false;
    const id = requiredInteriorId(objectId);
    const index = getObjectIndex?.() ?? { worldVersion: options.worldVersion, objectIds: [] };
    const ids = index.objectIds instanceof Set ? index.objectIds : new Set(index.objectIds ?? []);
    if (index.worldVersion !== options.worldVersion || !ids.has(id)) throw new TypeError("nested object is not present in the pinned world version");
    const from = point(camera.position, "parent interior camera position");
    const destination = point(entry, "nested interior entry");
    const chamber = point(inside, "nested interior camera position");
    const chamberTarget = target ? point(target, "nested interior target") : chamber;
    const collisionSpheres = Array.isArray(solids) ? solids : [];
    if (!isInteriorPathClear(from, destination, collisionSpheres, clearanceRadius) ||
        !isInteriorPathClear(destination, chamber, collisionSpheres, clearanceRadius)) {
      emit("nested-interior-blocked", freeze({ objectId: id, parentObjectId: activeInteriorId }));
      return false;
    }
    const parentPose = captureObserverPose();
    const childOccluders = hideDesignatedOccluders(occluders);
    interiorStack.push({
      objectId: activeInteriorId,
      cameraPosition: from,
      target: point(controls.target, "parent interior target"),
      observerPose: parentPose,
      entry: destination,
      hiddenOccluders: activeInteriorOccluders,
      solids: interiorSolids,
      clearanceRadius: interiorClearanceRadius,
    });
    activeInteriorOccluders = childOccluders;
    activeInteriorId = id;
    interiorSolids = collisionSpheres;
    interiorClearanceRadius = clearanceRadius;
    const path = createInteriorRoute({ from, via: destination, to: chamber, durationMs, reducedMotion });
    interiorFlight = { kind: "nested-enter", path, elapsed: 0, startedAt: now(), insideTarget: chamberTarget, objectId: id };
    controls.enabled = false;
    emit("nested-interior-enter-start", freeze({ objectId: id, depth: interiorStack.length + 1 }));
    publish("nested-interior-enter-start", true);
    return true;
  }

  /** Return one level while retaining the original exterior camera snapshot. */
  function exitNestedInterior({ durationMs = 650, reducedMotion = false } = {}) {
    if (destroyed || interiorFlight || !activeInteriorId || !interiorStack.length) return false;
    const parent = interiorStack.at(-1);
    const from = point(camera.position, "nested interior camera position");
    const entry = parent.entry ?? parent.cameraPosition;
    if (!isInteriorPathClear(from, entry, interiorSolids, interiorClearanceRadius)
      || !isInteriorPathClear(entry, parent.cameraPosition, interiorSolids, interiorClearanceRadius)) {
      emit("nested-interior-exit-blocked", freeze({ objectId: activeInteriorId }));
      return false;
    }
    const path = createInteriorRoute({ from, via: entry, to: parent.cameraPosition, durationMs, reducedMotion });
    const observerPose = captureObserverPose();
    controls.enabled = false;
    interiorFlight = { kind: "nested-exit", path, elapsed: 0, startedAt: now(), objectId: activeInteriorId, parent, observerPose };
    emit("nested-interior-exit-start", freeze({ objectId: activeInteriorId, parentObjectId: parent.objectId }));
    return true;
  }

  function exitInterior({ solids = interiorSolids, clearanceRadius = interiorClearanceRadius, durationMs = 760, reducedMotion = false } = {}) {
    if (destroyed || !activeInteriorId || interiorFlight || !savedExteriorPose) return false;
    const from = point(camera.position, "interior camera position");
    const destination = point(savedExteriorPose.position, "saved exterior camera position");
    const entry = savedExteriorPose.entry ?? destination;
    if (!isInteriorPathClear(from, entry, solids, clearanceRadius)
      || !isInteriorPathClear(entry, destination, solids, clearanceRadius)) {
      emit("interior-exit-blocked", freeze({ objectId: activeInteriorId }));
      return false;
    }
    const path = createInteriorRoute({ from, via: entry, to: destination, durationMs, reducedMotion });
    const observerPose = captureObserverPose();
    controls.enabled = false;
    interiorFlight = { kind: "exit", path, elapsed: 0, startedAt: now(), objectId: activeInteriorId, observerPose };
    emit("interior-exit-start", freeze({ objectId: activeInteriorId }));
    return true;
  }

  function requiredInteriorId(value) {
    if (typeof value !== "string" || !value.trim()) throw new TypeError("objectId must be a non-empty canonical ID");
    return value.trim();
  }

  function teleportToObject(objectId, resolver = resolveObjectPosition, teleportOptions = {}) {
    if (typeof resolver !== "function") {
      throw new TypeError("teleportToObject requires a canonical object-position resolver");
    }
    const id = String(objectId ?? "");
    const index = getObjectIndex?.() ?? { worldVersion: options.worldVersion, objectIds: [] };
    const ids = index.objectIds instanceof Set ? index.objectIds : new Set(index.objectIds ?? []);
    if (index.worldVersion !== options.worldVersion || !ids.has(id)) {
      throw new TypeError("teleport target is not present in the pinned world version");
    }
    const destination = point(resolver(id), "object destination");
    const offset = teleportOptions.offset ? point(teleportOptions.offset, "teleport offset") : { x: 0, y: 1.2, z: 3 };
    return teleport({
      x: destination.x + offset.x,
      y: destination.y + offset.y,
      z: destination.z + offset.z,
    }, teleportOptions);
  }

  function orbit({ azimuth = 0, elevation = 0, zoom = 0, panX = 0, panY = 0 } = {}) {
    if (destroyed || interiorFlight || ![azimuth, elevation, zoom, panX, panY].every(Number.isFinite)) return false;
    camera.updateMatrixWorld?.(true);
    const from = point(camera.position);
    const nextTarget = controls.target.clone();
    const sphericalOffset = camera.position.clone().sub(nextTarget);
    const spherical = new THREE.Spherical().setFromVector3(sphericalOffset);
    spherical.theta += finite(azimuth);
    spherical.phi = clamp(spherical.phi + finite(elevation), 0.08, Math.PI - 0.08);
    spherical.radius = clamp(spherical.radius + finite(zoom), controls.minDistance ?? 0.1, controls.maxDistance ?? 1000);
    sphericalOffset.setFromSpherical(spherical);
    const nextPosition = nextTarget.clone().add(sphericalOffset);
    if (panX || panY) {
      const pan = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).multiplyScalar(finite(panX))
        .add(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1).multiplyScalar(finite(panY)));
      nextPosition.add(pan);
      nextTarget.add(pan);
    }
    // Hand/view input follows the same swept interior collision gate as the
    // existing OrbitControls change handler. Compute before changing either
    // camera or target so a blocked orbit cannot leave a partial view update.
    if (activeInteriorId && !isInteriorPathClear(from, point(nextPosition), interiorSolids, interiorClearanceRadius)) {
      emit("interior-collision", freeze({ objectId: activeInteriorId, blocked: true }));
      return false;
    }
    camera.position.copy(nextPosition);
    controls.target.copy(nextTarget);
    if (activeInteriorId) priorInteriorCameraPosition = point(nextPosition);
    avatarPosition.copy(camera.position);
    controls.update?.();
    publish(activeInteriorId ? "interior-orbit" : "orbit");
    return true;
  }

  function setSelectedObjectId(id,{publishChange=true}={}) {
    selectedObjectId = id == null ? null : String(id);
    onSelectedObjectId?.(selectedObjectId);
    publish("selection", true, !publishChange);
  }

  function subscribe(type, callback) {
    if (typeof callback !== "function") throw new TypeError("subscriber must be a function");
    const bucket = listeners.get(type) ?? new Set();
    bucket.add(callback);
    listeners.set(type, bucket);
    if (type === "view" && lastSnapshot) {
      callback(freeze({ type: "view", detail: lastSnapshot, source: WORLD_MOVEMENT_SOURCE }));
    }
    return () => bucket.delete(callback);
  }

  /** Six-lens adapters subscribe independently; no lens owns camera/world state. */
  function subscribeLens(lensId, callback) {
    if (typeof callback !== "function") throw new TypeError("lens subscriber must be a function");
    const id = String(lensId);
    const bucket = lensListeners.get(id) ?? new Set();
    bucket.add(callback);
    lensListeners.set(id, bucket);
    if (lastSnapshot) callback(freeze({ lensId: id, context: lastSnapshot }));
    return () => {
      bucket.delete(callback);
      if (!bucket.size) lensListeners.delete(id);
    };
  }

  function onKeyDown(event) {
    if (destroyed || event.defaultPrevented || event.repeat) return;
    const target = event.target;
    const editing = target?.isContentEditable === true ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(String(target?.tagName ?? "").toUpperCase());
    if (editing) return;
    const key = event.code;
    if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
      if (mode !== "orbit") {
        keys.add(key);
        if (documentRoot?.activeElement === documentRoot?.body || documentRoot?.activeElement === element) event.preventDefault?.();
      }
    }
    if (key === "KeyV" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      setMode(mode === "walk" ? "fly" : mode === "fly" ? "orbit" : "walk");
    }
  }

  function onKeyUp(event) { keys.delete(event.code); }
  function onBlur() { keys.clear(); }

  function onControlsChanged() {
    if (destroyed || interiorFlight) return;
    if (mode === "interior" && activeInteriorId) {
      const current = point(camera.position);
      if (priorInteriorCameraPosition &&
          !isInteriorPathClear(priorInteriorCameraPosition, current, interiorSolids, interiorClearanceRadius)) {
        camera.position.set(priorInteriorCameraPosition.x, priorInteriorCameraPosition.y, priorInteriorCameraPosition.z);
        controls.update?.();
        emit("interior-collision", freeze({ objectId: activeInteriorId, blocked: true }));
        return;
      }
      priorInteriorCameraPosition = current;
      avatarPosition.copy(camera.position);
      publish("interior-orbit");
      return;
    }
    if (mode !== "orbit") return;
    avatarPosition.copy(camera.position);
    publish("orbit");
  }

  function addMovePad() {
    if (!documentRoot?.createElement || !documentRoot?.body) return;
    movePad = documentRoot.createElement("div");
    movePad.id = "matumbo-world-movement-pad";
    movePad.setAttribute("aria-label", "World movement controls");
    movePad.style.cssText = "position:fixed;left:12px;bottom:84px;z-index:90;display:none;grid-template-columns:repeat(3,42px);gap:5px;padding:8px;border:1px solid #6b8b83;background:#071512dd;border-radius:12px;touch-action:none";
    const actions = [
      ["", ""], ["forward", "Forward"], ["" , ""],
      ["left", "Left"], ["back", "Backward"], ["right", "Right"],
      ["down", "Down"], ["up", "Up"], ["", ""],
    ];
    const vectorFor = { forward: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };
    for (const [action, label] of actions) {
      const button = documentRoot.createElement("button");
      button.type = "button";
      button.textContent = label ? label[0] : "";
      button.setAttribute("aria-label", label || "Empty movement pad cell");
      button.disabled = !action;
      button.style.cssText = "min-height:38px;border-radius:8px;background:#152b27;color:#e9d7a0;border:1px solid #657e70";
      if (action) {
        const press = (event) => { event.preventDefault?.(); const v = vectorFor[action]; move({ x: v[0], y: v[1], z: v[2] }, 0.12); };
        button.addEventListener("pointerdown", press);
      }
      movePad.append(button);
    }
    documentRoot.body.append(movePad);
    modeButton = documentRoot.createElement("button");
    modeButton.id = "matumbo-world-movement-mode";
    modeButton.type = "button";
    modeButton.textContent = "Enter walk";
    modeButton.setAttribute("aria-label", "Change world movement mode");
    modeButton.style.cssText = "position:fixed;left:12px;bottom:72px;z-index:91;padding:10px 14px;border:1px solid #8c9a70;border-radius:10px;background:#10221ddd;color:#e9d7a0;font:12px system-ui";
    modeButton.addEventListener("click", () => setMode(mode === "orbit" ? "walk" : mode === "walk" ? "fly" : "orbit"));
    documentRoot.body.append(modeButton);
  }

  onControlsChange = () => onControlsChanged();
  controls.addEventListener?.("change", onControlsChange);
  documentRoot?.addEventListener?.("keydown", onKeyDown);
  documentRoot?.addEventListener?.("keyup", onKeyUp);
  globalThis.addEventListener?.("blur", onBlur);
  addMovePad();
  publish("initial", true);

  function syncFromRenderer(reason = "external-camera") {
    if (destroyed) return false;
    const dx = camera.position.x - avatarPosition.x;
    const dy = camera.position.y - avatarPosition.y;
    const dz = camera.position.z - avatarPosition.z;
    if (dx * dx + dy * dy + dz * dz < 1e-8) return false;
    avatarPosition.copy(camera.position);
    publish(reason);
    return true;
  }


  /** Move the observer inside the active object without creating another camera. */
  function moveInside(delta) {
    if (destroyed || !activeInteriorId || interiorFlight || !delta ||
        ![delta.x, delta.y, delta.z].every(Number.isFinite)) return false;
    const from = point(camera.position, "interior camera position");
    const to = { x: from.x + delta.x, y: from.y + delta.y, z: from.z + delta.z };
    if (!isInteriorPathClear(from, to, interiorSolids, interiorClearanceRadius)) {
      emit("interior-move-blocked", freeze({ objectId: activeInteriorId, from, attempted: to }));
      return false;
    }
    camera.position.set(to.x, to.y, to.z);
    controls.target.x += delta.x;
    controls.target.y += delta.y;
    controls.target.z += delta.z;
    priorInteriorCameraPosition = to;
    controls.update?.();
    publish("interior-move", true);
    return true;
  }

  /** Cancel a staged enter/exit and restore the exact prior observer state. */
  function cancelInteriorTransition() {
    if (destroyed) return false;
    const flight = interiorFlight;
    if (!flight) return false;
    const from = flight.path.from;
    camera.position.set(from.x,from.y,from.z);
    if (flight.kind === "enter") {
      const saved = savedExteriorPose;
      restoreDesignatedOccluders(activeInteriorOccluders);
      activeInteriorOccluders = [];
      restoreObserverPose(saved);
      activeInteriorId = null;
      savedExteriorPose = null;
      interiorSolids = [];
      interiorStack.length = 0;
    } else if (flight.kind === "nested-enter") {
      const parent = interiorStack.pop();
      if (parent) {
        restoreDesignatedOccluders(activeInteriorOccluders);
        activeInteriorOccluders = parent.hiddenOccluders ?? [];
        activeInteriorId = parent.objectId;
        interiorSolids = parent.solids;
        interiorClearanceRadius = parent.clearanceRadius;
        restoreObserverPose(parent.observerPose);
      }
    } else if (flight.kind === "nested-exit" || flight.kind === "exit") {
      restoreObserverPose(flight.observerPose);
    }
    interiorFlight = null;
    priorInteriorCameraPosition = point(camera.position);
    controls.update?.();
    emit("interior-transition-cancelled", freeze({kind:flight.kind,objectId:flight.objectId}));
    publish("interior-transition-cancelled",true);
    return true;
  }

  /** Roll back a completed-but-uncommitted ObjectSpace entry. */
  function rollbackInteriorEntry() {
    if (destroyed) return false;
    if (interiorFlight) return cancelInteriorTransition();
    if (!activeInteriorId) return false;
    if (interiorStack.length) {
      const parent = interiorStack.pop();
      restoreDesignatedOccluders(activeInteriorOccluders);
      activeInteriorOccluders = parent.hiddenOccluders ?? [];
      activeInteriorId = parent.objectId;
      interiorSolids = parent.solids;
      interiorClearanceRadius = parent.clearanceRadius;
      restoreObserverPose(parent.observerPose);
    } else {
      const saved = savedExteriorPose;
      restoreDesignatedOccluders(activeInteriorOccluders);
      activeInteriorOccluders = [];
      restoreObserverPose(saved);
      activeInteriorId = null;
      savedExteriorPose = null;
      interiorSolids = [];
      interiorStack.length = 0;
    }
    priorInteriorCameraPosition = point(camera.position);
    controls.update?.();
    emit("interior-entry-rolled-back",freeze({objectId:activeInteriorId}));
    publish("interior-entry-rolled-back",true);
    return true;
  }

  function update(dt) {
    if (destroyed) return false;
    const time = now();
    if (pendingReason && time - lastPublishAt >= 80) publish(pendingReason, true);
    if (interiorFlight) {
      // Navigation duration is presentation time. The host bounds physics and
      // slows decorative animation for reduced motion; accumulating that delta
      // alone makes a short flight exceed ObjectSpace's timeout on sparse frames.
      // Retain deterministic delta stepping, while catching up on the first
      // rendered frame after a stall. No independent timer writes the camera.
      interiorFlight.elapsed = Math.max(
        interiorFlight.elapsed + clamp(finite(dt, 0), 0, 0.05) * 1000,
        finite(time - interiorFlight.startedAt, interiorFlight.elapsed),
      );
      const sample = interiorFlight.path.sample(interiorFlight.elapsed);
      camera.position.set(sample.x, sample.y, sample.z);
      camera.lookAt?.(controls.target);
      camera.updateMatrixWorld?.(true);
      publish(`interior-${interiorFlight.kind}`);
      if (sample.complete) {
        const completed = interiorFlight;
        if (completed.kind === "enter" || completed.kind === "nested-enter") {
          const target = completed.insideTarget;
          controls.target.set(target.x, target.y, target.z);
          controls.minDistance = 0.08;
          controls.maxDistance = 4;
          controls.enabled = true;
          // Flush any pre-flight orbit inertia without allowing it to change
          // the accepted endpoint. The host resumes free orbit after arrival.
          const damping = controls.enableDamping;
          if (typeof damping === "boolean") controls.enableDamping = false;
          try { controls.update?.(); } finally {
            if (typeof damping === "boolean") controls.enableDamping = damping;
          }
          controls.target.set(target.x, target.y, target.z);
          camera.position.set(sample.x, sample.y, sample.z);
          camera.lookAt?.(controls.target);
          camera.updateMatrixWorld?.(true);
          priorInteriorCameraPosition = point(camera.position);
          interiorFlight = null;
          emit(completed.kind === "enter" ? "interior-entered" : "nested-interior-entered",
            freeze({ objectId: activeInteriorId, depth: interiorStack.length + 1 }));
        } else if (completed.kind === "nested-exit") {
          const parent = completed.parent;
          interiorStack.pop();
          restoreDesignatedOccluders(activeInteriorOccluders);
          activeInteriorOccluders = parent.hiddenOccluders ?? [];
          activeInteriorId = parent.objectId;
          interiorSolids = parent.solids;
          interiorClearanceRadius = parent.clearanceRadius;
          restoreObserverPose(parent.observerPose);
          priorInteriorCameraPosition = point(camera.position);
          interiorFlight = null;
          emit("nested-interior-exited", freeze({ objectId: completed.objectId, parentObjectId: activeInteriorId }));
        } else {
          const saved = savedExteriorPose;
          restoreDesignatedOccluders(activeInteriorOccluders);
          activeInteriorOccluders = [];
          restoreObserverPose(saved);
          activeInteriorId = null;
          interiorStack.length = 0;
          savedExteriorPose = null;
          interiorSolids = [];
          priorInteriorCameraPosition = null;
          interiorFlight = null;
          emit("interior-exited", freeze({ objectId: completed.objectId }));
        }
        publish(`interior-${completed.kind}-complete`, true);
      }
      return true;
    }
    if (mode === "orbit" || mode === "interior" || !keys.size) return false;
    const x = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    const z = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const y = (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0);
    return move({ x, y, z }, dt);
  }

  function getSnapshot() {
    return lastSnapshot ?? freeze({
      schema: "matumbo.movement-context/v1",
      worldId: options.worldId,
      worldVersion: options.worldVersion,
      sessionId: options.sessionId,
      presenterId: options.presenterId,
      viewRevision: revision,
      reason: "initial",
      view: makeSnapshot(),
    });
  }

  function destroy() {
    if (destroyed) return;
    if (interiorFlight) cancelInteriorTransition();
    while (interiorStack.length) rollbackInteriorEntry();
    if (activeInteriorId) rollbackInteriorEntry();
    destroyed = true;
    controls.removeEventListener?.("change", onControlsChange);
    documentRoot?.removeEventListener?.("keydown", onKeyDown);
    documentRoot?.removeEventListener?.("keyup", onKeyUp);
    globalThis.removeEventListener?.("blur", onBlur);
    movePad?.remove?.();
    modeButton?.remove?.();
    listeners.clear();
    lensListeners.clear();
    keys.clear();
  }

  return Object.freeze({
    setMode, move, moveInside, teleport, teleportToObject, enterInterior, enterNestedInterior, exitNestedInterior, exitInterior, orbit, update, syncFromRenderer, setSelectedObjectId,
    subscribe, subscribeLens, getSnapshot, cancelInteriorTransition, rollbackInteriorEntry,
    getLivePose: () => cameraSnapshot(camera, controls, avatarPosition, selectedObjectId, revision, mode),
    getSessionContext: () => Object.freeze({worldId:options.worldId,worldVersion:options.worldVersion,sessionId:options.sessionId,presenterId:options.presenterId,receiverId:options.receiverId}),
    destroy,
    get mode() { return mode; },
    get interiorObjectId() { return activeInteriorId; },
    get isInsideObject() { return activeInteriorId !== null; },
    get isInteriorTransitioning() { return interiorFlight !== null; },
    get interiorDepth() { return interiorStack.length + (activeInteriorId ? 1 : 0); },
  });
}

export default createWorldMovement;
