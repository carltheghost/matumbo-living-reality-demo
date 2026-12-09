import { validateObjectSpacePresentationSnapshot } from "./object-space-presentation.js";
import { validateObjectSpaceReceiverSession } from "./object-space-receiver-frame.js";
import { projectObjectInformation, projectObjectInformationRegion, normalizeObjectSpacePresentationContent } from "../render/object-space-information.js";

const freeze = value => Object.freeze(value);

function recordIdOf(record) {
  return record?.identity?.objectId ?? record?.id ?? record?.objectId ?? null;
}

function stableSerialize(value) {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableSerialize).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableSerialize(value[key])).join(",") + "}";
}


function objectSpaceFingerprint(value) {
  const items = [...(value?.items ?? [])].sort((left, right) => {
    const leftKey = String(left.kind ?? "") + "\u0000" + String(left.id ?? "");
    const rightKey = String(right.kind ?? "") + "\u0000" + String(right.id ?? "");
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return stableSerialize({ ...value, items });
}

function buildPresentationInteriorContent(record, children, regionId) {
  return projectObjectInformationRegion(projectObjectInformation(record, { children }), regionId).content;
}

function resolveRuntimeRegionId(runtimeSnapshot, requestedRegionId) {
  const current = runtimeSnapshot?.current;
  const root = current?.region;
  if (!root) throw new Error("RECEIVER_CANONICAL_REGION_NOT_MOUNTED");
  const available = [root, ...(Array.isArray(current.children) ? current.children : []),
    ...(Array.isArray(current.regionIds) ? current.regionIds.map(id => ({ id })) : [])].filter(Boolean);
  const idOf = node => node?.id ?? node?.regionId ?? null;
  const exact = available.find(node => idOf(node) === requestedRegionId);
  const aliases = {
    "object:information": ["information", "object:information", "object:identity", idOf(root)],
    information: ["object:identity", "identity", "information", "object:information", idOf(root)],
    identity: ["object:identity", "identity", "information", "object:information", idOf(root)],
    evidence: ["object:evidence", "evidence"],
    history: ["object:history", "history"],
    "nested-objects": ["nested-objects", "nested", "object:nested-objects"],
    nested: ["nested", "nested-objects", "object:nested-objects"],
    provenance: ["object:provenance", "provenance"],
    operations: ["object:operations", "operations"],
    contents: ["contents", "object:contents"],
    integrity: ["integrity", "object:integrity"],
  };
  const candidates = aliases[requestedRegionId] ?? [];
  const match = candidates.find(candidate => candidate && available.some(node => idOf(node) === candidate));
  if (match) return match;
  if (exact) return idOf(exact);
  throw new Error("RECEIVER_CANONICAL_REGION_NOT_PINNED:" + requestedRegionId);
}

function parentIdOf(record) {
  return record?.parentObjectId
    ?? record?.identity?.parentObjectId
    ?? record?.objectSpace?.connection?.parentObjectId
    ?? record?.connection?.parentObjectId
    ?? null;
}

export function resolveCanonicalObjectPath(records, targetObjectId) {
  if (!Array.isArray(records)) throw new TypeError("CANONICAL_OBJECT_RECORDS_REQUIRED");
  const byId = new Map(records.map(record => [recordIdOf(record), record]).filter(([id]) => typeof id === "string"));
  const path = [];
  const visited = new Set();
  let current = byId.get(targetObjectId);
  if (!current) throw new Error("PRESENTED_OBJECT_NOT_PINNED_IN_RECEIVER_WORLD");
  while (current) {
    const id = recordIdOf(current);
    if (typeof id !== "string" || visited.has(id)) throw new Error("CANONICAL_OBJECT_PARENT_CYCLE");
    visited.add(id);
    path.unshift(id);
    const parentId = parentIdOf(current);
    if (parentId === null || parentId === undefined || parentId === "") break;
    current = byId.get(parentId);
    if (!current) throw new Error("CANONICAL_PARENT_NOT_PINNED_IN_RECEIVER_WORLD");
  }
  if (path.at(-1) !== targetObjectId) throw new Error("CANONICAL_OBJECT_PATH_INCOMPLETE");
  return freeze(path);
}

function currentObjectPath(runtime) {
  const snapshot = runtime.getInsideSnapshot?.();
  return (snapshot?.objectPath ?? []).map(item => item.objectId).filter(value => typeof value === "string");
}

function currentRegionId(runtime) {
  const current = runtime.getInsideSnapshot?.()?.current;
  return current?.region?.id ?? current?.currentRegionId ?? null;
}

async function restoreRuntimePath(runtime, path, regionId) {
  while (currentObjectPath(runtime).length) {
    const result = await runtime.exitInside();
    if (result === false) throw new Error("RECEIVER_RUNTIME_ROLLBACK_EXIT_REJECTED");
  }
  for (let index = 0; index < path.length; index += 1) {
    const result = index === 0
      ? await runtime.enterInside(path[index])
      : await runtime.enterNested(path[index]);
    if (result === false) throw new Error("RECEIVER_RUNTIME_ROLLBACK_ENTRY_REJECTED");
  }
  if (path.length && regionId && currentRegionId(runtime) !== regionId) {
    const result = await runtime.selectRegion(regionId);
    if (result === false) throw new Error("RECEIVER_RUNTIME_ROLLBACK_REGION_REJECTED");
  }
}

function vectorSnapshot(vector) {
  return { x: vector.x, y: vector.y, z: vector.z };
}

function quaternionSnapshot(quaternion) {
  return { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w };
}

function captureCameraPose(camera, controls) {
  return {
    position: vectorSnapshot(camera.position),
    quaternion: quaternionSnapshot(camera.quaternion),
    target: vectorSnapshot(controls.target),
  };
}

function applyCameraPose(camera, controls, pose) {
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.target.set(pose.target.x, pose.target.y, pose.target.z);
  camera.position.set(pose.position.x, pose.position.y, pose.position.z);
  controls.update?.();
  controls.enableDamping = damping;
  const actual = camera.quaternion;
  const expected = pose.quaternion;
  const dot = Math.abs(actual.x * expected.x + actual.y * expected.y
    + actual.z * expected.z + actual.w * expected.w);
  if (!Number.isFinite(dot) || Math.min(1, dot) < 0.995) {
    throw new Error("RECEIVER_CAMERA_POSE_MISMATCH");
  }
  camera.updateMatrixWorld?.(true);
}

function restoreCameraPose(camera, controls, pose) {
  controls.target.set(pose.target.x, pose.target.y, pose.target.z);
  camera.position.set(pose.position.x, pose.position.y, pose.position.z);
  controls.update?.();
  camera.quaternion.set(pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w);
  camera.updateMatrixWorld?.(true);
}

function assertCanonicalRegionParity(interior, runtimeSnapshot, runtimeRegionId, expectedContent = null) {
  const localRegion = runtimeSnapshot?.current?.region;
  if (!localRegion || (localRegion.id ?? localRegion.regionId) !== runtimeRegionId) {
    throw new Error("RECEIVER_CANONICAL_REGION_NOT_MOUNTED");
  }
  if (expectedContent) {
    if (stableSerialize(expectedContent) !== stableSerialize(interior.content)) {
      throw new Error("RECEIVER_CANONICAL_PRESENTATION_CONTENT_MISMATCH");
    }
    return true;
  }
  const localContent = Array.isArray(localRegion.content) ? localRegion.content : [];
  const normalized = normalizeObjectSpacePresentationContent(localContent,{objectId:interior.objectId});
  if (stableSerialize(normalized) !== stableSerialize(interior.content)) {
    throw new Error("RECEIVER_CANONICAL_SEAL_CONTENT_MISMATCH");
  }
  return true;
}
export async function applyObjectSpaceReceiverSnapshot({
  snapshot,
  receiverSession,
  runtime,
  movement,
  camera,
  controls,
  records,
} = {}) {
  const session = validateObjectSpaceReceiverSession(receiverSession, receiverSession?.receiverId);
  if (!runtime || typeof runtime.enterInside !== "function" || typeof runtime.enterNested !== "function"
    || typeof runtime.exitInside !== "function" || typeof runtime.selectRegion !== "function"
    || typeof runtime.getInsideSnapshot !== "function") {
    throw new TypeError("CONVERGED_OBJECT_SPACE_RUNTIME_REQUIRED");
  }
  if (!movement || typeof movement.getSnapshot !== "function"
    || typeof movement.syncFromRenderer !== "function") {
    throw new TypeError("CONVERGED_WORLD_MOVEMENT_REQUIRED");
  }
  if (!camera?.position?.set || !camera?.quaternion || !controls?.target?.set) {
    throw new TypeError("PRODUCTION_WORLD_CAMERA_AND_ORBIT_CONTROLS_REQUIRED");
  }
  if (snapshot?.readOnly !== true || snapshot?.canonicalMutation !== false) {
    throw new Error("RECEIVER_SNAPSHOT_MUST_REMAIN_READ_ONLY");
  }

  if (!Array.isArray(records)) throw new TypeError("CANONICAL_OBJECT_RECORDS_REQUIRED");
  const movementSnapshot = movement.getSnapshot();
  if (!movementSnapshot?.worldId || !movementSnapshot?.worldVersion
    || movementSnapshot.worldId !== snapshot.worldId
    || movementSnapshot.worldVersion !== snapshot.worldVersion) {
    throw new Error("RECEIVER_WORLD_ID_OR_VERSION_MISMATCH");
  }
  const ids = records.map(recordIdOf).filter(value => typeof value === "string");
  const objectIndex = { worldVersion: movementSnapshot.worldVersion, objectIds: new Set(ids) };
  const verified = await validateObjectSpacePresentationSnapshot(snapshot, {
    objectIndex,
    expectedSessionId: session.sessionId,
    expectedReceiverId: session.receiverId,
  });
  if (verified.presenterId !== session.presenterId || verified.viewContext.presenterId !== session.presenterId) {
    throw new Error("RECEIVER_PRESENTER_SESSION_MISMATCH");
  }
  if (verified.viewContext.cameraMode !== "presenter"
    || verified.viewContext.cameraAuthority !== verified.presenterId) {
    throw new Error("RECEIVER_PRESENTER_CAMERA_AUTHORITY_REQUIRED");
  }

  if(verified.clearInterior===true) {
    const previousPath=currentObjectPath(runtime),previousRegionId=currentRegionId(runtime);
    const previousCameraPose=captureCameraPose(camera,controls);
    try {
      while(currentObjectPath(runtime).length) {
        if(await runtime.exitInside()===false)throw new Error("RECEIVER_RUNTIME_EXIT_REJECTED");
      }
      movement.setSelectedObjectId?.(verified.viewContext.selectedObjectId,{publishChange:false});
      applyCameraPose(camera,controls,verified.viewContext.camera);
      movement.syncFromRenderer("presentation-receiver-clear");
      // Commit the final pose silently, consuming its coalesced camera event.
      movement.setSelectedObjectId?.(verified.viewContext.selectedObjectId,{publishChange:false});
      return freeze({objectId:null,regionId:null,objectPath:[],viewRevision:verified.viewRevision,
        contentDigest:verified.contentDigest,runtimeSnapshot:runtime.getInsideSnapshot()});
    } catch(error) {
      try {await restoreRuntimePath(runtime,previousPath,previousRegionId);restoreCameraPose(camera,controls,previousCameraPose);}
      catch(rollbackError){error.rollbackError=String(rollbackError?.message??rollbackError);}
      throw error;
    }
  }
  const targetObjectId = verified.objectSpace.objectId;
  const targetRecord = records.find(record => recordIdOf(record) === targetObjectId);
  if (!targetRecord) throw new Error("PRESENTED_OBJECT_NOT_PINNED_IN_RECEIVER_WORLD");
  const children = records.filter(record => parentIdOf(record) === targetObjectId);
  const isOriginalSeal = targetRecord.originalSeal === true
    || targetRecord.originalSeal?.enabled === true
    || targetRecord.seal?.enabled === true
    || targetRecord.type === "original-seal";
  const localProjection = isOriginalSeal ? null : projectObjectInformation(targetRecord, { children });
  if (localProjection
    && objectSpaceFingerprint(localProjection.objectSpace) !== objectSpaceFingerprint(verified.objectSpace)) {
    throw new Error("RECEIVER_CANONICAL_OBJECT_SPACE_CONTENT_MISMATCH");
  }
  const expectedPresentationContent = localProjection
    ? buildPresentationInteriorContent(targetRecord, children, verified.interior.regionId)
    : null;
  const targetPath = resolveCanonicalObjectPath(records, targetObjectId);
  const previousPath = currentObjectPath(runtime);
  const previousRegionId = currentRegionId(runtime);
  const previousCameraPose = captureCameraPose(camera, controls);

  try {
    let currentPath = currentObjectPath(runtime);
    let common = 0;
    while (common < currentPath.length && common < targetPath.length
      && currentPath[common] === targetPath[common]) common++;

    while (currentPath.length > common) {
      const result = await runtime.exitInside();
      if (result === false) throw new Error("RECEIVER_RUNTIME_EXIT_REJECTED");
      currentPath = currentObjectPath(runtime);
    }

    for (let index = common; index < targetPath.length; index += 1) {
      const isTarget = index === targetPath.length - 1;
      const result = index === 0
        ? await runtime.enterInside(targetPath[index])
        : await runtime.enterNested(targetPath[index]);
      if (result === false) throw new Error("RECEIVER_RUNTIME_ENTRY_REJECTED");
    }

    let runtimeSnapshot = runtime.getInsideSnapshot();
    const runtimeRegionId = resolveRuntimeRegionId(runtimeSnapshot, verified.interior.regionId);
    if (currentRegionId(runtime) !== runtimeRegionId) {
      const result = await runtime.selectRegion(runtimeRegionId);
      if (result === false) throw new Error("RECEIVER_RUNTIME_REGION_SELECTION_REJECTED");
      runtimeSnapshot = runtime.getInsideSnapshot();
    }

    const appliedPath = currentObjectPath(runtime);
    if (appliedPath.length !== targetPath.length
      || appliedPath.some((id, index) => id !== targetPath[index])) {
      throw new Error("RECEIVER_RUNTIME_OBJECT_PATH_MISMATCH");
    }
    assertCanonicalRegionParity(
      verified.interior,
      runtimeSnapshot,
      runtimeRegionId,
      expectedPresentationContent,
    );

    applyCameraPose(camera, controls, verified.viewContext.camera);
    movement.syncFromRenderer("presentation-receiver-snapshot");
    // Selection forces the movement owner's final pose publication and clears
    // camera events queued by its 80 ms coalescing window before receipt capture.
    movement.setSelectedObjectId?.(targetObjectId);

    return freeze({
      objectId: targetObjectId,
      regionId: verified.interior.regionId,
      objectPath: targetPath,
      viewRevision: verified.viewRevision,
      contentDigest: verified.contentDigest,
      runtimeSnapshot: runtime.getInsideSnapshot(),
    });
  } catch (error) {
    try {
      await restoreRuntimePath(runtime, previousPath, previousRegionId);
      restoreCameraPose(camera, controls, previousCameraPose);
      movement.syncFromRenderer("presentation-receiver-rollback");
    } catch (rollbackError) {
      error.rollbackError = String(rollbackError?.message ?? rollbackError);
    }
    throw error;
  }
}

function sameSession(left, right) {
  if (!left || !right) return false;
  return left.transport === right.transport
    && left.receiverId === right.receiverId
    && left.sessionId === right.sessionId
    && left.presenterId === right.presenterId
    && (left.senderId ?? null) === (right.senderId ?? null)
    && (left.connectionId ?? null) === (right.connectionId ?? null);
}

function transformSnapshot(object) {
  return {
    position: vectorSnapshot(object.position),
    quaternion: quaternionSnapshot(object.quaternion),
    scale: vectorSnapshot(object.scale),
  };
}

function restoreTransform(object, snapshot) {
  object.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
  object.quaternion.set(snapshot.quaternion.x, snapshot.quaternion.y, snapshot.quaternion.z, snapshot.quaternion.w);
  object.scale.set(snapshot.scale.x, snapshot.scale.y, snapshot.scale.z);
  object.updateMatrixWorld?.(true);
}

export function installObjectSpaceWorldReceiver({
  globalRoot = globalThis.window,
  THREE,
  TransformControlsClass,
  onStatus = () => {},
} = {}) {
  if (!globalRoot?.addEventListener || !globalRoot?.location?.origin || !THREE?.Raycaster
    || !THREE?.Vector2 || typeof TransformControlsClass !== "function") {
    throw new TypeError("PRODUCTION_THREE_WORLD_RECEIVER_DEPENDENCIES_REQUIRED");
  }
  const receiverSession = validateObjectSpaceReceiverSession(
    globalRoot.__MATUMBO_RECEIVER_SESSION__,
    globalRoot.__MATUMBO_RECEIVER_SESSION__?.receiverId,
  );
  const origin = globalRoot.location.origin;
  let worldContext = null;
  let queuedMessage = null;
  let selectedObjectId = null;
  let transformControls = null;
  let transformHelper = null;
  let raycaster = null;
  let pointer = null;
  let disposed = false;
  let worldReady = false;
  let appliedRevision = -1;
  let appliedReceipt = null;
  let latestReceivedRevision = -1;
  let applyChain = Promise.resolve();
  let dragStartTransform = null;
  let controlAuthorizationRevision = 0;
  let addedCanvasTabIndex = false;
  let unsubscribeMovementSelection = null;

  function postParent(message) {
    if (disposed) return;
    globalRoot.parent?.postMessage({
      ...message,
      receiverId: receiverSession.receiverId,
      sessionId: receiverSession.sessionId,
    }, origin);
  }

  function canonicalIdForNode(node, recordMap) {
    let current = node;
    while (current) {
      const data = current.userData ?? {};
      const candidates = [
        data.canonicalObjectId,
        data.objectId,
        data.organ?.id,
        data.semantic?.id,
        data.blockWorldId,
        data.roomId,
        data.worldEvidenceRecordId,
        data.sportsEvidenceRecordId,
      ];
      for (const candidate of candidates) {
        if (typeof candidate === "string" && recordMap.has(candidate)) return candidate;
      }
      current = current.parent;
    }
    return null;
  }

  function resolveSceneObject(objectId) {
    const direct = globalRoot.__TUMBO_RESOLVE_CANONICAL_SCENE_OBJECT__?.(objectId);
    if (direct) return direct;
    let found = null;
    worldContext.world.traverse?.(node => {
      if (!found && canonicalIdForNode(node, worldContext.recordMap) === objectId) found = node;
    });
    return found;
  }

  async function refreshTransformAuthorization() {
    const authorizationRevision = ++controlAuthorizationRevision;
    const objectId = selectedObjectId;
    if (!transformControls || !transformHelper) return false;
    transformControls.enabled = false;
    transformHelper.visible = false;
    if (!objectId) {
      transformControls.detach?.();
      return false;
    }
    const authorize = globalRoot.__MATUMBO_AUTHORIZE_PRESENTATION_CONTROL__;
    const commit = globalRoot.__TUMBO_COMMIT_CANONICAL_OBJECT_TRANSFORM__;
    if (typeof authorize !== "function" || typeof commit !== "function") {
      transformControls.enabled = false;
      transformHelper.visible = false;
      return false;
    }
    try {
      const grant = await authorize({
        session: receiverSession,
        objectId,
        permission: "object:transform",
      });
      if (disposed || authorizationRevision !== controlAuthorizationRevision) return false;
      const allowed = grant?.authenticated === true
        && grant.sessionId === receiverSession.sessionId
        && grant.objectId === objectId && selectedObjectId === objectId
        && Array.isArray(grant.permissions)
        && grant.permissions.includes("object:transform");
      transformControls.enabled = allowed;
      transformHelper.visible = allowed;
      return allowed;
    } catch {
      if (disposed || authorizationRevision !== controlAuthorizationRevision) return false;
      transformControls.enabled = false;
      transformHelper.visible = false;
      return false;
    }
  }

  async function commitTransform(before) {
    const object = transformControls?.object;
    const commit = globalRoot.__TUMBO_COMMIT_CANONICAL_OBJECT_TRANSFORM__;
    if (!object || !selectedObjectId || typeof commit !== "function") return false;
    const record = worldContext.recordMap.get(selectedObjectId);
    const expectedRevision = record?.revision?.aggregate ?? record?.revision ?? null;
    try {
      const result = await commit({
        objectId: selectedObjectId,
        expectedRevision,
        sessionId: receiverSession.sessionId,
        transform: transformSnapshot(object),
      });
      if (result?.committed !== true) throw new Error("CANONICAL_TRANSFORM_COMMIT_NOT_CONFIRMED");
      return true;
    } catch {
      restoreTransform(object, before);
      return false;
    }
  }

  function adoptSelection(objectId, { authorize = true } = {}) {
    if (!worldContext || (objectId !== null && !worldContext.recordMap.has(objectId))) return false;
    selectedObjectId = objectId;
    const object = objectId === null ? null : resolveSceneObject(objectId);
    if (object) transformControls.attach(object);
    else transformControls.detach?.();
    transformControls.enabled = false;
    transformHelper.visible = false;
    if (authorize) refreshTransformAuthorization();
    onStatus({ state: "object-selected", objectId });
    return true;
  }

  function observeMovementSelection(event) {
    if (disposed || !worldContext) return;
    const context = event?.detail ?? worldContext.movement.getSnapshot?.();
    const view = context?.viewContext ?? context?.view;
    if (!view || !Object.prototype.hasOwnProperty.call(view, "selectedObjectId")) return;
    if (view.selectedObjectId !== selectedObjectId) adoptSelection(view.selectedObjectId);
  }

  function selectObject(objectId) {
    if (!worldContext?.recordMap.has(objectId) || !adoptSelection(objectId)) return false;
    globalRoot.__TUMBO_SELECTED_OBJECT_ID__ = objectId;
    worldContext.movement.setSelectedObjectId?.(objectId);
    return true;
  }

  async function openSelectedObject() {
    observeMovementSelection();
    if (!selectedObjectId || !worldContext) return false;
    const path = (worldContext.runtime.getInsideSnapshot()?.objectPath ?? []).map(item => item.objectId);
    const existingIndex = path.indexOf(selectedObjectId);
    if (existingIndex >= 0) {
      while (worldContext.runtime.getInsideSnapshot().depth > existingIndex + 1) {
        const exited = await worldContext.runtime.exitInside();
        if (exited === false) return false;
      }
      return worldContext.runtime.getInsideSnapshot();
    }
    if (path.length) return worldContext.runtime.enterNested(selectedObjectId);
    return worldContext.runtime.enterInside(selectedObjectId);
  }

  function pickObject(event) {
    const canvas = worldContext?.renderer?.domElement;
    if (!canvas || !raycaster || !pointer) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, worldContext.camera);
    const hits = raycaster.intersectObjects(worldContext.world.children, true);
    for (const hit of hits) {
      const objectId = canonicalIdForNode(hit.object, worldContext.recordMap);
      if (objectId) return objectId;
      for (const record of worldContext.records) {
        const candidateId = recordIdOf(record);
        const candidate = resolveSceneObject(candidateId);
        if (candidate && (candidate === hit.object || candidate.contains?.(hit.object))) return candidateId;
      }
    }
    return null;
  }

  function onPointerDown(event) {
    if (event.button !== 0 || !worldContext) return;
    // Existing world gestures can prevent the browser's default pointer focus.
    // Focus the same canvas explicitly without changing gesture ownership.
    worldContext.renderer.domElement.focus?.({ preventScroll: true });
  }

  function onPointerUp(event) {
    if (event.button !== 0 || !worldContext) return;
    const objectId = pickObject(event);
    if (objectId) selectObject(objectId);
  }

  function onDoubleClick() {
    openSelectedObject().catch(error => onStatus({
      state: "object-open-rejected",
      reason: String(error?.message ?? error),
    }));
  }

  function onKeyDown(event) {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target?.isContentEditable === true
      || /^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(String(target?.tagName ?? "").toUpperCase())
      || target?.closest?.("button,a,summary,[role='button'],[role='link'],[role='textbox'],[contenteditable='true']")) return;
    if (event.key === "Enter" && selectedObjectId && worldContext) {
      event.preventDefault?.();
      openSelectedObject().catch(error => onStatus({
        state: "object-open-rejected",
        reason: String(error?.message ?? error),
      }));
    } else if (event.key === "Escape" && worldContext?.runtime.getInsideSnapshot()?.depth) {
      event.preventDefault?.();
      worldContext.runtime.exitInside().catch(error => onStatus({
        state: "object-exit-rejected",
        reason: String(error?.message ?? error),
      }));
    }
  }

  function onDraggingChanged(event) {
    if (!worldContext || !transformControls) return;
    if (event.value) {
      if (!transformControls.enabled) return;
      dragStartTransform = transformSnapshot(transformControls.object);
      worldContext.orbitControls.enabled = false;
      return;
    }
    worldContext.orbitControls.enabled = true;
    const before = dragStartTransform;
    dragStartTransform = null;
    if (before) commitTransform(before);
  }

  function receiverViewIdentity(selection = selectedObjectId) {
    if (!worldContext) return null;
    const view = worldContext.movement.getSnapshot();
    return {
      state: stableSerialize({
        viewRevision: view.viewRevision ?? view.viewContext?.viewRevision ?? null,
        movementSelection: view.viewContext?.selectedObjectId ?? null,
        selectedObjectId: selection,
        path: currentObjectPath(worldContext.runtime),
        region: currentRegionId(worldContext.runtime),
      }),
      camera: captureCameraPose(worldContext.camera, worldContext.orbitControls),
    };
  }

  function sameReceiverView(left, right) {
    if (!left || !right || left.state !== right.state) return false;
    // Idle OrbitControls updates can differ by floating-point roundoff. Only
    // camera components allow this bounded arithmetic tolerance; the complete
    // envelope and revision, selection, path and region remain exact.
    return [["position", ["x", "y", "z"]], ["quaternion", ["x", "y", "z", "w"]],
      ["target", ["x", "y", "z"]]].every(([part, axes]) => axes.every(axis => {
      const a = left.camera[part][axis], b = right.camera[part][axis];
      const tolerance = Math.min(1e-12, 8 * Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b)));
      return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance;
    }));
  }

  function replayAppliedReceipt(message) {
    const revision = message.snapshot?.viewRevision;
    if (!worldReady || !appliedReceipt || revision !== appliedRevision || revision !== latestReceivedRevision) return false;
    try {
      const incomingSession = validateObjectSpaceReceiverSession(message.session, receiverSession.receiverId);
      if (!sameSession(incomingSession, receiverSession)
        || stableSerialize(message.snapshot) !== appliedReceipt.snapshotIdentity
        || !sameReceiverView(receiverViewIdentity(), appliedReceipt.viewIdentity)) return false;
    } catch { return false; }
    // Lost outer transport ACKs may retry the identical already-applied view.
    // Re-acknowledge it without applying or rolling back the canonical world.
    postParent({ type: "matumbo:receiver-snapshot-applied", revision,
      contentDigest: appliedReceipt.contentDigest });
    return true;
  }

  async function applyMessage(message) {
    if (disposed) return;
    if (!worldReady || !worldContext) {
      queuedMessage = message;
      return;
    }
    const incomingSession = validateObjectSpaceReceiverSession(message.session, receiverSession.receiverId);
    if (!sameSession(incomingSession, receiverSession)) throw new Error("RECEIVER_TRANSPORT_SESSION_CHANGED");
    const snapshotIdentity = stableSerialize(message.snapshot);
    const result = await applyObjectSpaceReceiverSnapshot({
      snapshot: message.snapshot,
      receiverSession,
      runtime: worldContext.runtime,
      movement: worldContext.movement,
      camera: worldContext.camera,
      controls: worldContext.orbitControls,
      records: worldContext.records,
    });
    if (disposed) return;
    const appliedViewIdentity = receiverViewIdentity(result.objectId);
    adoptSelection(result.objectId, { authorize: false });
    await refreshTransformAuthorization();
    if (disposed) return;
    appliedRevision = result.viewRevision;
    appliedReceipt = snapshotIdentity === stableSerialize(message.snapshot)
      && sameReceiverView(appliedViewIdentity, receiverViewIdentity()) ? {
      snapshotIdentity, viewIdentity: appliedViewIdentity, contentDigest: result.contentDigest,
    } : null;
    postParent({
      type: "matumbo:receiver-snapshot-applied",
      revision: result.viewRevision,
      contentDigest: result.contentDigest,
    });
    onStatus({ state: "snapshot-applied", revision: result.viewRevision, objectId: result.objectId });
  }

  function enqueueMessage(message) {
    applyChain = applyChain.then(() => applyMessage(message)).catch(error => {
      if (disposed) return;
      appliedReceipt = null;
      postParent({
        type: "matumbo:receiver-snapshot-rejected",
        revision: message.snapshot?.viewRevision ?? null,
        reason: String(error?.message ?? error),
      });
      onStatus({ state: "snapshot-rejected", reason: String(error?.message ?? error) });
    });
    return applyChain;
  }

  function onParentMessage(event) {
    if (disposed || event.source !== globalRoot.parent || event.origin !== origin) return;
    const message = event.data;
    if (!message || message.type !== "matumbo:receiver-snapshot"
      || message.receiverId !== receiverSession.receiverId
      || message.sessionId !== receiverSession.sessionId) return;
    const revision = message.snapshot?.viewRevision;
    if (replayAppliedReceipt(message)) return;
    if (!Number.isSafeInteger(revision) || revision <= latestReceivedRevision || revision <= appliedRevision) {
      postParent({
        type: "matumbo:receiver-snapshot-rejected",
        revision: Number.isSafeInteger(revision) ? revision : null,
        reason: "OBJECT_SPACE_PRESENTATION_STALE_OR_INVALID_REVISION",
      });
      return;
    }
    latestReceivedRevision = revision;
    appliedReceipt = null;
    enqueueMessage(message);
  }

  function attachRuntime(detail = {}) {
    if (disposed || worldReady) return;
    const runtime = detail.runtime ?? globalRoot.__TUMBO_OBJECT_SPACE__;
    const movement = detail.movement ?? globalRoot.__TUMBO_WORLD_MOVEMENT__;
    const camera = globalRoot.__TUMBO_WORLD_CAMERA__;
    const orbitControls = globalRoot.__TUMBO_WORLD_CONTROLS__;
    const renderer = globalRoot.__TUMBO_WORLD_RENDERER__;
    const world = globalRoot.__TUMBO_WORLD__;
    const records = globalRoot.__TUMBO_CANONICAL_OBJECT_RECORDS__;
    if (!runtime || !movement || !camera || !orbitControls || !renderer?.domElement
      || renderer.isWebGLRenderer !== true || renderer.domElement.tagName !== "CANVAS"
      || typeof orbitControls.update !== "function" || !orbitControls.target?.set
      || !world?.add || !world?.traverse || !Array.isArray(records)) {
      onStatus({ state: "waiting-for-production-runtime" });
      return;
    }
    if (typeof runtime.enterInside !== "function" || typeof runtime.enterNested !== "function"
      || typeof runtime.exitInside !== "function" || typeof runtime.selectRegion !== "function"
      || typeof runtime.getInsideSnapshot !== "function") {
      onStatus({ state: "runtime-contract-unavailable" });
      return;
    }
    const recordMap = new Map(records.map(record => [recordIdOf(record), record])
      .filter(([id]) => typeof id === "string"));
    if (!recordMap.size) {
      onStatus({ state: "canonical-object-index-empty" });
      return;
    }

    worldContext = { runtime, movement, camera, orbitControls, renderer, world, records, recordMap };
    raycaster = new THREE.Raycaster();
    pointer = new THREE.Vector2();
    transformControls = new TransformControlsClass(camera, renderer.domElement);
    transformHelper = transformControls.getHelper?.() ?? transformControls;
    world.add(transformHelper);
    transformControls.enabled = false;
    transformHelper.visible = false;
    transformControls.addEventListener?.("dragging-changed", onDraggingChanged);
    if (renderer.domElement.getAttribute?.("tabindex") == null) {
      renderer.domElement.setAttribute?.("tabindex", "0");
      addedCanvasTabIndex = true;
    }
    renderer.domElement.addEventListener("pointerdown", onPointerDown, true);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("dblclick", onDoubleClick);
    globalRoot.document?.addEventListener?.("keydown", onKeyDown);
    unsubscribeMovementSelection = movement.subscribe?.("view", observeMovementSelection) ?? null;

    worldReady = true;
    postParent({
      type: "matumbo:receiver-world-ready",
      renderer: "three-webgl",
      camera: "production-world-camera",
      controls: "production-orbit-controls",
      runtime: "converged-object-space-runtime",
    });
    onStatus({ state: "world-ready" });
    if (queuedMessage) {
      const queued = queuedMessage;
      queuedMessage = null;
      enqueueMessage(queued);
    }
  }

  function onRuntimeReady(event) {
    try {
      attachRuntime(event?.detail ?? {});
    } catch (error) {
      postParent({ type: "matumbo:receiver-world-failed", reason: String(error?.message ?? error) });
      onStatus({ state: "world-boot-failed", reason: String(error?.message ?? error) });
    }
  }

  function onWindowLoad() {
    if (!worldReady) {
      postParent({
        type: "matumbo:receiver-world-waiting",
        reason: "PRODUCTION_OBJECT_SPACE_RUNTIME_NOT_PUBLISHED",
      });
    }
  }

  globalRoot.addEventListener("message", onParentMessage);
  globalRoot.addEventListener("matumbo:object-space-runtime-ready", onRuntimeReady);
  globalRoot.addEventListener("load", onWindowLoad, { once: true });
  if (globalRoot.__TUMBO_OBJECT_SPACE__ && globalRoot.__TUMBO_WORLD_MOVEMENT__) {
    queueMicrotask(() => {
      try {
        attachRuntime({
          runtime: globalRoot.__TUMBO_OBJECT_SPACE__,
          movement: globalRoot.__TUMBO_WORLD_MOVEMENT__,
        });
      } catch (error) {
        postParent({ type: "matumbo:receiver-world-failed", reason: String(error?.message ?? error) });
        onStatus({ state: "world-boot-failed", reason: String(error?.message ?? error) });
      }
    });
  }

  return Object.freeze({
    applySnapshot: enqueueMessage,
    selectObject,
    openSelectedObject,
    refreshTransformAuthorization,
    getSnapshot: () => freeze({
      worldReady,
      appliedRevision,
      selectedObjectId,
      sessionId: receiverSession.sessionId,
      transformEnabled: Boolean(transformControls?.enabled),
      runtimeDepth: worldContext?.runtime.getInsideSnapshot()?.depth ?? 0,
    }),
    destroy() {
      if (disposed) return;
      disposed = true;
      appliedReceipt = null;
      unsubscribeMovementSelection?.();
      unsubscribeMovementSelection = null;
      globalRoot.removeEventListener("message", onParentMessage);
      globalRoot.removeEventListener("matumbo:object-space-runtime-ready", onRuntimeReady);
      globalRoot.removeEventListener("load", onWindowLoad);
      worldContext?.renderer?.domElement?.removeEventListener("pointerdown", onPointerDown, true);
      worldContext?.renderer?.domElement?.removeEventListener("pointerup", onPointerUp);
      worldContext?.renderer?.domElement?.removeEventListener("dblclick", onDoubleClick);
      globalRoot.document?.removeEventListener?.("keydown", onKeyDown);
      if (addedCanvasTabIndex && worldContext?.renderer?.domElement?.getAttribute?.("tabindex") === "0") {
        worldContext.renderer.domElement.removeAttribute?.("tabindex");
      }
      transformControls?.removeEventListener?.("dragging-changed", onDraggingChanged);
      transformControls?.detach?.();
      transformControls?.dispose?.();
      transformHelper?.parent?.remove?.(transformHelper);
      transformControls = null;
      transformHelper = null;
      worldContext = null;
      queuedMessage = null;
      worldReady = false;
    },
  });
}
