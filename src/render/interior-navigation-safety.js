/**
 * Bounded inside-navigation session for an inspectable 3D object.
 *
 * This is a camera/navigation primitive, not a coin renderer or an automatic
 * interior generator. Callers must supply a real interior root and explicit
 * local-space bounds. The outer shell is hidden only for the duration of the
 * session; all visibility and camera state is restored on exit/destroy.
 */
export const OBJECT_INTERIOR_NAVIGATION_SOURCE = "object-interior-navigation";
const finite3 = value => value && [value.x,value.y,value.z].every(Number.isFinite);
const cloneVector = value => value?.clone?.() ?? null;

export function createObjectInteriorNavigation({
  THREE, camera, controls, objectRoot, interiorRoot, bounds,
  entry = null, clearance = 0.08, minDimension = 0.12,
  onState = () => {},
} = {}) {
  if (!THREE || !camera || !controls || !objectRoot?.isObject3D ||
      !interiorRoot?.isObject3D || !bounds?.isBox3) {
    throw new TypeError("Interior navigation requires THREE, camera, controls, object root, interior root and Box3 bounds");
  }
  if (!Number.isFinite(clearance) || clearance < 0 || !Number.isFinite(minDimension) || minDimension <= 0) {
    throw new RangeError("Interior navigation clearance and minimum dimension must be valid");
  }
  const size = new THREE.Vector3();
  bounds.getSize(size);
  if (!finite3(size) || Math.min(size.x,size.y,size.z) < minDimension) {
    throw new RangeError("Interior is too small for safe camera navigation");
  }
  const center = new THREE.Vector3();
  bounds.getCenter(center);
  const half = size.clone().multiplyScalar(0.5);
  const safeHalf = half.clone().subScalar(clearance);
  if (safeHalf.x <= 0 || safeHalf.y <= 0 || safeHalf.z <= 0) {
    throw new RangeError("Interior clearance consumes the navigable volume");
  }
  const localEntry = entry ? entry.clone() : center.clone().add(new THREE.Vector3(0,0,safeHalf.z*0.7));
  if (!finite3(localEntry)) throw new TypeError("Interior entry must be a finite Vector3");
  const clampLocal = point => point.set(
    THREE.MathUtils.clamp(point.x, bounds.min.x+clearance, bounds.max.x-clearance),
    THREE.MathUtils.clamp(point.y, bounds.min.y+clearance, bounds.max.y-clearance),
    THREE.MathUtils.clamp(point.z, bounds.min.z+clearance, bounds.max.z-clearance),
  );
  const snapshotCamera = () => ({
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    target: controls.target.clone(),
    enabled: controls.enabled,
    minDistance: controls.minDistance,
    maxDistance: controls.maxDistance,
  });
  let saved = null;
  let active = false;
  let destroyed = false;
  let localPosition = null;
  const originalVisibility = new Map();

  function emit(state, detail = null) {
    const record = Object.freeze({
      source: OBJECT_INTERIOR_NAVIGATION_SOURCE,
      state, active, objectId: objectRoot.userData?.objectId ?? objectRoot.name ?? null,
      localPosition: localPosition ? Object.freeze(localPosition.toArray()) : null,
      bounds: Object.freeze({min:Object.freeze(bounds.min.toArray()),max:Object.freeze(bounds.max.toArray())}),
      detail,
    });
    onState(record);
    return record;
  }
  function worldPoint(local) {
    return objectRoot.localToWorld(local.clone());
  }
  function enter() {
    if (destroyed || active) return false;
    saved = snapshotCamera();
    originalVisibility.clear();
    objectRoot.traverse(node => {
      if (node === objectRoot) return;
      originalVisibility.set(node,node.visible);
    });
    // Keep explicit interior geometry visible; hide only caller-designated
    // occluding shell surfaces. Never hide the entire object by default.
    objectRoot.traverse(node => {
      if (node.userData?.interiorOccluder === true) node.visible = false;
    });
    interiorRoot.visible = true;
    localPosition = clampLocal(localEntry.clone());
    camera.position.copy(worldPoint(localPosition));
    controls.target.copy(worldPoint(center));
    controls.minDistance = 0.01;
    controls.maxDistance = Math.max(0.02, Math.min(size.x,size.y,size.z)*0.45);
    controls.enabled = true;
    controls.update?.();
    active = true;
    emit("entered");
    return true;
  }
  function move(delta) {
    if (!active || destroyed || !finite3(delta)) return false;
    localPosition.add(delta);
    clampLocal(localPosition);
    camera.position.copy(worldPoint(localPosition));
    controls.update?.();
    emit("moved");
    return true;
  }
  function setLocalPosition(position) {
    if (!active || destroyed || !finite3(position)) return false;
    localPosition.copy(clampLocal(position.clone()));
    camera.position.copy(worldPoint(localPosition));
    controls.update?.();
    emit("moved");
    return true;
  }
  function exit() {
    if (!active) return false;
    for (const [node,visible] of originalVisibility) node.visible = visible;
    if (saved) {
      camera.position.copy(saved.position);
      camera.quaternion.copy(saved.quaternion);
      controls.target.copy(saved.target);
      controls.enabled = saved.enabled;
      controls.minDistance = saved.minDistance;
      controls.maxDistance = saved.maxDistance;
    }
    saved = null;
    localPosition = null;
    active = false;
    originalVisibility.clear();
    emit("exited");
    return true;
  }
  function destroy() {
    if (destroyed) return;
    exit();
    destroyed = true;
    emit("destroyed");
  }
  return Object.freeze({
    enter, move, setLocalPosition, exit, destroy,
    get active(){return active;},
    getSnapshot(){return Object.freeze({source:OBJECT_INTERIOR_NAVIGATION_SOURCE,active,destroyed,localPosition:localPosition?.toArray()??null,minimumDimension:minDimension,clearance});},
  });
}
