/** Local hand navigation for the existing canonical ObjectSpace presenter.
 * Reuses the supplied scene/camera/movement/host; it never acquires a camera,
 * sends sensor data, constructs a renderer, or writes canonical object transforms.
 */
import { trackingCanvasPoint, trackingPointIsObstructed } from '../render/reality-tracking-input.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const pointValid = value => Number.isFinite(value?.x) && Number.isFinite(value?.y)
  && value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1;
const recordId = record => record?.identity?.objectId ?? record?.objectId ?? record?.id;
const targetKey = target => target ? [target.kind, target.objectId, target.contentId ?? target.regionId ?? ''].join(':') : null;

export function createObjectSpaceHandController({
  THREE, scene, camera, canvas, movement, host, getRecords,
  clock = () => globalThis.performance?.now?.() ?? Date.now(), onStatus = () => {}, isAvailable = () => true,
} = {}) {
  if (!THREE?.Raycaster || !THREE?.Vector2 || !scene?.traverse || !camera || !canvas
    || typeof movement?.setSelectedObjectId !== 'function' || typeof movement?.orbit !== 'function'
    || typeof host?.snapshot !== 'function' || typeof host?.enterSelected !== 'function'
    || typeof host?.enterNested !== 'function' || typeof host?.exit !== 'function' || typeof getRecords !== 'function') {
    throw new TypeError('CANONICAL_HAND_CONTROLLER_DEPENDENCIES_REQUIRED');
  }
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  let active = false, disposed = false, epoch = 0, held = null, hovered = null;
  let pending = null, lastCompletion = Promise.resolve(false), lastState = 'inactive';
  const enabled = () => active && !disposed && isAvailable() === true;
  const runtime = () => host.snapshot()?.runtime ?? {};
  const pathKey = () => (runtime().objectPath ?? []).map(item => item.objectId).join('\n');
  function report(state, detail = {}) {
    if (disposed) return;
    lastState = state;
    try { onStatus(Object.freeze({ state, ...detail, cameraViewOnly: true, objectTransforms: false, sensorDataSent: false })); } catch {}
  }
  function records() {
    const values = getRecords();
    if (!Array.isArray(values)) return new Map();
    const world = movement.getSnapshot?.() ?? {};
    return new Map(values.filter(record => typeof recordId(record) === 'string'
      && (!record.worldId || record.worldId === world.worldId)
      && (!record.worldVersion || record.worldVersion === world.worldVersion))
      .map(record => [recordId(record), record]));
  }
  function attachedVisible(node) {
    for (let current = node; current; current = current.parent) {
      if (current.visible === false) return false;
      if (current === scene) return true;
    }
    return false;
  }
  function describeTarget(mesh, index) {
    let identified = null;
    for (let node = mesh; node && node !== scene; node = node.parent) {
      const data = node.userData ?? {};
      const objectId = data.canonicalObjectId ?? data.objectId ?? data.blockWorldId
        ?? data.roomId ?? data.worldEvidenceRecordId ?? data.sportsEvidenceRecordId
        ?? data.organ?.id ?? data.semantic?.id;
      if (!objectId || !index.has(objectId)) continue;
      const record = index.get(objectId);
      const label = String(data.label ?? record.label ?? record.name ?? objectId);
      if (data.objectSpaceArtifact === true || data.interiorContentItem === true) {
        if (typeof data.contentId !== 'string' || runtime().objectPath?.at(-1)?.objectId !== objectId) return null;
        const objectRef = typeof data.objectRef === 'string' && index.has(data.objectRef) ? data.objectRef : null;
        return Object.freeze({ kind: 'content', id: data.contentId, objectId, contentId: data.contentId, objectRef, label, dwellAllowed: false });
      }
      if (typeof data.interiorRegion === 'string') {
        if (runtime().objectPath?.at(-1)?.objectId !== objectId) return null;
        return Object.freeze({ kind: 'region', id: data.interiorRegion, objectId, regionId: data.interiorRegion, label, dwellAllowed: false });
      }
      identified ??= Object.freeze({ kind: 'object', id: objectId, objectId, label, dwellAllowed: false });
    }
    return identified;
  }
  function hitTest(point) {
    if (!enabled() || !point) return null;
    // Use the same normalized-canvas coordinates as the existing tracking
    // surface. Its measured client point also owns native-control obstruction.
    const { x, y } = point;
    const index = records(), meshes = [];
    scene.traverse(node => { if (node.isMesh && attachedVisible(node)) meshes.push(node); });
    scene.updateMatrixWorld?.(true); camera.updateMatrixWorld?.(true);
    raycaster.setFromCamera(pointer.set(x * 2 - 1, 1 - y * 2), camera);
    const first = raycaster.intersectObjects(meshes, false)[0];
    // An unknown foreground object blocks the ray. Do not select through it.
    return first ? describeTarget(first.object, index) : null;
  }
  function cancel(reason = 'cancelled') {
    held = null; hovered = null; epoch++;
    if (!disposed) report(reason);
    return Object.freeze({ handled: true, reason, target: null });
  }
  function schedule(action, work, expectedPath = pathKey()) {
    if (!enabled() || pending) return false;
    const generation = epoch;
    const token = {};
    const isCurrent = () => enabled() && generation === epoch && expectedPath === pathKey();
    pending = token;
    const completion = Promise.resolve().then(async () => {
      if (!isCurrent()) return false;
      report('navigating', { action });
      if (!isCurrent()) return false;
      const result = await work(isCurrent);
      // Navigation already accepted by the existing host is never undone by
      // a stale UI completion. Only its active owner may commit/roll back it.
      if (!enabled() || generation !== epoch) return false;
      if (result === false) { report('navigation-blocked', { action }); return false; }
      report('navigation-complete', { action });
      return result;
    }).catch(error => {
      if (!disposed && generation === epoch) report('navigation-rejected', { action, reason: String(error?.message ?? error) });
      return false;
    }).finally(() => { if (pending === token) pending = null; });
    lastCompletion = completion;
    return completion;
  }
  function openTarget(target) {
    if (!target || !records().has(target.objectId)) return false;
    const expectedPath = pathKey();
    return schedule('open', async isCurrent => {
      if (!records().has(target.objectId)) return false;
      if (target.kind === 'region') return host.selectRegion(target.regionId);
      if (target.kind === 'content') {
        // openContent is the canonical item's own verification path. A nested
        // reference must then pass the existing host's parent-reference gate.
        const inspected = await host.openContent(target.contentId);
        // Cancellation or a new native path cannot initiate another host action.
        if (!isCurrent()) return false;
        const nested = target.objectRef ?? inspected?.content?.objectRef ?? inspected?.content?.value?.objectId;
        if (typeof nested === 'string' && records().has(nested)) return host.enterNested(nested);
        return inspected;
      }
      const current = runtime().objectPath?.at(-1)?.objectId;
      if (current === target.objectId) return true;
      return current ? host.enterNested(target.objectId) : host.enterSelected(target.objectId);
    }, expectedPath);
  }
  function viewMotion(delta) {
    if (!enabled() || pending || movement.isInteriorTransitioning) return false;
    const changed = movement.orbit(delta);
    report(changed === true ? 'view-changed' : 'view-motion-blocked');
    return changed === true;
  }
  function handleTrackingInput(input = {}) {
    if (input.type === 'cancel') return cancel(input.reason);
    if (!enabled()) { held=null;hovered=null;return { handled: false, reason: 'inactive', target: null }; }
    if (input.type === 'back') { back(); return { handled: true }; }
    if (input.type === 'transform') return { handled: true, reason: 'object-transforms-unavailable', target: null };
    if (!pointValid(input)) return cancel('invalid-point');
    const point=typeof canvas.getBoundingClientRect==='function'?trackingCanvasPoint(input,canvas):null;
    if(!point)return cancel('outside-canvas');
    if(trackingPointIsObstructed(canvas.ownerDocument,canvas,point))return cancel('native-control-obstructed');
    if (held && (clock() - held.lastAt > 750 || held.path !== pathKey())) cancel('stale-contact');
    const target = hitTest(point);
    if (input.type === 'hover') { hovered = target; return { handled: true, target }; }
    if (pending) return { handled: true, reason: 'navigation-pending', target };
    if (input.type === 'down') {
      held = { x: input.x, y: input.y, startX: input.x, startY: input.y,
        lastAt: clock(), target, key: targetKey(target), path: pathKey(), moved: false };
      const current=runtime().objectPath?.at(-1)?.objectId;
      // An interior's selection belongs to its accepted path until the host
      // authorizes nested entry. Do not publish a child ID with parent content.
      if (target&&(!current||current===target.objectId)) movement.setSelectedObjectId(target.objectId);
      return { handled: true, target };
    }
    if (input.type === 'move' && held) {
      const dx = input.x - held.x, dy = input.y - held.y;
      held.moved ||= Math.hypot(input.x - held.startX, input.y - held.startY) > .025;
      held.x = input.x; held.y = input.y; held.lastAt = clock();
      if (held.moved) viewMotion({ azimuth: clamp(-dx * 3, -.15, .15), elevation: clamp(-dy * 3, -.15, .15) });
      return { handled: true, target };
    }
    if (input.type === 'up') {
      const previous = held; held = null;
      if (previous && !previous.moved && Math.hypot(input.x - previous.startX, input.y - previous.startY) <= .025
        && previous.path === pathKey() && previous.key === targetKey(target)) openTarget(target);
      return { handled: true, target };
    }
    if (input.type === 'scale' && held && Number.isFinite(input.factor) && input.factor > 0) {
      held.moved = true; held.lastAt = clock();
      viewMotion({ zoom: clamp(1 - input.factor, -.1, .1) });
      return { handled: true, target };
    }
    if (input.type === 'rotate' && held && Number.isFinite(input.radians)) {
      held.moved = true; held.lastAt = clock();
      viewMotion({ azimuth: clamp(-input.radians, -.15, .15) });
      return { handled: true, target };
    }
    return { handled: true, target, reason: 'unsupported-action' };
  }
  function back() {
    held = null;
    return schedule('back', () => host.exit());
  }
  return Object.freeze({
    get active() { return enabled(); },
    cameraViewOnly: true,
    setActive(value) {
      if (disposed) return false;
      cancel(value ? 'activated' : 'deactivated');
      active = value === true;
      report(active ? 'ready' : 'inactive');
      return active;
    },
    handleTrackingInput, back,
    openSelected() {
      const objectId = movement.getSnapshot?.().viewContext?.selectedObjectId;
      return records().has(objectId) ? openTarget({ kind: 'object', objectId }) : false;
    },
    setTrackingArrange() { return false; },
    resetTrackingHomeLayout() { return false; },
    getTrackingSnapshot() { return Object.freeze({ active: enabled(), held: Boolean(held),
      pending: Boolean(pending), target: hovered, state: lastState, cameraViewOnly: true, objectTransforms: false }); },
    whenIdle() { return lastCompletion; },
    destroy() { if (disposed) return; active = false; cancel('disposed'); disposed = true; },
  });
}
