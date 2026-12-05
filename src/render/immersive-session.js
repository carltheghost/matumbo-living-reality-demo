import {
  detectXrCapabilities,
  inspectXrSession,
  XR_OPTIONAL_FEATURES,
} from "./xr-capabilities.js?v=20260922-cache2";

/** A single renderer/scene and the existing domain actions across desktop, VR and AR. */
export const IMMERSIVE_SESSION_SOURCE = "immersive-session";

export const XR_SESSION_OPTIONS = Object.freeze({
  optionalFeatures: Object.freeze([
    "local-floor",
    "bounded-floor",
    "hand-tracking",
    "dom-overlay",
  ]),
});

function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function modeLabel(mode) {
  return mode === "immersive-ar" ? "AR" : "VR";
}

function freezePresentation(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freezePresentation));
  if (value && typeof value === "object") return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, freezePresentation(item)]),
  ));
  return value;
}

function validatePresentationSnapshot(snapshot) {
  const view=snapshot?.viewContext,interior=snapshot?.interior,objectSpace=snapshot?.objectSpace;
  if(!snapshot||!["matumbo.object-space-presentation/1","matumbo.object-space-presentation/2"].includes(snapshot.schema)||snapshot.readOnly!==true||snapshot.canonicalMutation!==false)
   throw new Error("XR_PRESENTATION_READ_ONLY_SNAPSHOT_REQUIRED");
  if(!view||!snapshot.sessionId||!snapshot.receiverId||snapshot.worldId!==view.worldId||
     snapshot.worldVersion!==view.worldVersion||snapshot.sessionId!==view.sessionId||
     snapshot.presenterId!==view.presenterId||snapshot.receiverId!==view.receiverId||
     snapshot.viewRevision!==view.viewRevision||!Number.isSafeInteger(snapshot.viewRevision)||snapshot.viewRevision<0)
   throw new Error("XR_PRESENTATION_VIEW_BINDING_MISMATCH");
  if(!interior||!objectSpace||interior.objectId!==objectSpace.objectId||interior.objectId!==view.selectedObjectId||
     !Array.isArray(objectSpace.items)||objectSpace.items.length<1||!Array.isArray(interior.content)||
     interior.content.length<1||interior.contentCount!==interior.content.length||
     typeof interior.regionId!=="string"||!interior.regionId)
   throw new Error("XR_PRESENTATION_CONTENT_BINDING_MISMATCH");
  return freezePresentation(snapshot);
}

function capabilityMessage(capabilities, permittedModes = ["immersive-vr", "immersive-ar"]) {
  if (!capabilities?.webxr) return "XR unavailable · desktop field retained";
  const available = (capabilities.availableModes ?? []).filter(mode => permittedModes.includes(mode));
  const deferred = ["immersive-vr", "immersive-ar"].filter(mode => !permittedModes.includes(mode));
  if (!available.length) return "XR unavailable on this browser/device · desktop field retained";
  const ready = `${available.map(modeLabel).join(" + ")} ready`;
  return `${ready}${deferred.length ? " · " + deferred.map(modeLabel).join(" + ") + " deferred" : ""} · desktop field retained`;
}

/**
 * Create the one immersive-session controller for the canonical Three.js
 * renderer. VR and AR both reuse the same scene, camera, raycast targets and
 * selection authorities; no second world is constructed.
 */
export function createImmersiveSession({
  THREE,
  allowedModes = ["immersive-vr", "immersive-ar"],
  renderer,
  scene,
  camera,
  controls,
  targets = [],
  onSelect = null,
  onStatus = null,
  onPresentationSnapshot = null,
  onSessionStarted = null,
  onSessionEnded = null,
  documentRoot = globalThis.document,
  navigatorRoot = globalThis.navigator,
} = {}) {
  if (!THREE || !renderer || !scene || !camera) {
    throw new TypeError("Immersive session needs THREE, renderer, scene, and camera");
  }

  let session = null;
  let starting = false;
  let activeMode = null;
  let destroyed = false;
  let controlsEnabledBeforeSession = null;
  let capabilities = null;
  let capabilityPromise = null;
  let startGeneration = 0;
  const permittedModes = Object.freeze([...new Set(allowedModes)].filter(mode =>
    mode === "immersive-vr" || mode === "immersive-ar"
  ));
  let presentationSnapshot = null;
  let presentationAppliedRevision = null;
  const presentationObservers = new Set();

  const ray = new THREE.Raycaster();
  const rotation = new THREE.Matrix4();
  const controllerRigs = [];

  let visualStateBeforeSession = null;

  renderer.xr.enabled = true;

  const toolbar = documentRoot?.createElement?.("div") ?? null;
  const status = documentRoot?.createElement?.("span") ?? null;
  const buttons = [];

  function emitStatus(state, detail = null) {
    const snapshot = Object.freeze({
      source: IMMERSIVE_SESSION_SOURCE,
      state,
      mode: activeMode,
      active: Boolean(session),
      starting,
      webxr: Boolean(navigatorRoot?.xr?.requestSession),
      localOnly: true,
      simulation: true,
      externalNetwork: false,
      externalExecution: false,
      handTracking: activeMode ? "requested-if-supported" : "not-requested",
      capabilities,
      detail: detail ?? null,
    });
    if (status) {
      status.textContent = detail ?? (state.toUpperCase() + (activeMode ? " · " + (activeMode === "immersive-ar" ? "AR" : "VR") : ""));
    }
    onStatus?.(snapshot);
    return snapshot;
  }

  function makeButton(title, onClick) {
    if (!toolbar || !documentRoot?.createElement) return null;
    const button = documentRoot.createElement("button");
    button.type = "button";
    button.textContent = title;
    button.setAttribute("data-xr-mode", title === "Enter AR" ? "immersive-ar" : title === "Enter VR" ? "immersive-vr" : "exit");
    button.addEventListener("click", onClick);
    toolbar.append(button);
    buttons.push(button);
    return button;
  }

  if (toolbar && documentRoot?.body) {
    toolbar.id = "immersive-toolbar";
    toolbar.style.cssText =
      "position:fixed;right:12px;top:8px;z-index:110;display:flex;gap:6px;align-items:center;flex-wrap:wrap;max-width:calc(100vw - 24px);background:#091723;padding:6px;border:1px solid #4e788f;border-radius:8px;font:12px system-ui;color:#d9efff";
    const vr = makeButton("Enter VR", () => start("immersive-vr"));
    const ar = makeButton("Enter AR", () => start("immersive-ar"));
    const leave = makeButton("Exit XR", () => session?.end());
    leave.hidden = true;

    if (status) {
      status.setAttribute("role", "status");
      status.textContent = "Same world · XR ready";
      toolbar.append(status);
    }
    documentRoot.body.append(toolbar);
    toolbar._xrButtons = { vr, ar, leave };
  }

  function setButtonState(active) {
    const controlsGroup = toolbar?._xrButtons;
    if (!controlsGroup) return;
    const supported = mode => capabilities?.modes?.[mode]?.supported === false ? false : true;
    [
      [controlsGroup.vr, "immersive-vr"],
      [controlsGroup.ar, "immersive-ar"],
    ].forEach(([button, mode]) => {
      if (!button) return;
      const permitted = permittedModes.includes(mode);
      button.disabled = active || starting || !permitted || !supported(mode);
      button.setAttribute("aria-disabled", String(button.disabled));
      button.title = !permitted
        ? `${modeLabel(mode)} deferred until VR acceptance`
        : button.disabled && capabilities?.modes?.[mode]?.reason
          ? `${modeLabel(mode)} unavailable · ${capabilities.modes[mode].reason}`
          : `${modeLabel(mode)} · same local world`;
    });
    controlsGroup.leave.hidden = !active;
    controlsGroup.leave.setAttribute("aria-disabled", String(!active));
    toolbar.setAttribute("data-xr-state", active ? "active" : capabilities ? (capabilities.availableModes?.some(mode => permittedModes.includes(mode)) ? "ready" : "unsupported") : "checking");
  }

  function visibleTarget(object) {
    let current = object;
    while (current) {
      if (!current.visible) return false;
      current = current.parent;
    }
    return true;
  }

  function selectFromController(controller) {
    if (!controller || !Array.isArray(targets)) return null;
    controller.updateWorldMatrix?.(true, false);
    rotation.identity().extractRotation(controller.matrixWorld);

    ray.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    ray.ray.direction.set(0, 0, -1).applyMatrix4(rotation);

    const intersections = ray.intersectObjects(targets, false);
    const hit = intersections.find((entry) => visibleTarget(entry.object));
    if (!hit) return null;

    onSelect?.(hit.object, {
      source: "xr",
      mode: activeMode,
      inputType: controller.userData?.inputType ?? "xr-pointer",
      distance: hit.distance,
      handTracking: controller.userData?.handTracking === true,
      simulation: true,
      localOnly: true,
    });
    return hit.object;
  }

  function wireController(index) {
    const controller = renderer.xr.getController(index);
    controller.userData.inputType = "xr-pointer";
    controller.userData.handTracking = false;

    const linePoints = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -1),
    ];
    const geometry = new THREE.BufferGeometry().setFromPoints(linePoints);
    const material = new THREE.LineBasicMaterial({ color: 0xee455c });
    const line = new THREE.Line(geometry, material);
    line.scale.z = 25;
    controller.add(line);
    scene.add(controller);
    controllerRigs.push(controller);

    const onSelectStart = () => selectFromController(controller);
    const onSelect = () => selectFromController(controller);
    controller.addEventListener("selectstart", onSelectStart);
    controller.addEventListener("select", onSelect);

    controller._maTumboCleanup = () => {
      controller.removeEventListener("selectstart", onSelectStart);
      controller.removeEventListener("select", onSelect);
      controller.parent?.remove(controller);
      geometry.dispose?.();
      material.dispose?.();
    };

    return controller;
  }

  wireController(0);
  wireController(1);

  async function supports(mode) {
    if (destroyed || !navigatorRoot?.xr?.requestSession) return false;
    if (typeof navigatorRoot.xr.isSessionSupported !== "function") return true;
    try {
      return await navigatorRoot.xr.isSessionSupported(mode);
    } catch {
      return false;
    }
  }

  async function refreshCapabilities() {
    if (capabilityPromise) return capabilityPromise;
    capabilityPromise = detectXrCapabilities(navigatorRoot, globalThis)
      .then((result) => {
        capabilities = result;
        setButtonState(Boolean(session));
        if (!session && !starting) {
          emitStatus(result.availableModes?.some(mode => permittedModes.includes(mode)) ? "ready" : "unsupported", capabilityMessage(result, permittedModes));
        }
        return result;
      })
      .catch(() => {
        capabilities = Object.freeze({ webxr: false, availableModes: [], modes: {} });
        setButtonState(Boolean(session));
        if (!session && !starting) emitStatus("unsupported", capabilityMessage(capabilities, permittedModes));
        return capabilities;
      });
    return capabilityPromise;
  }

  function setReferenceSpace() {
    try {
      renderer.xr.setReferenceSpaceType("local-floor");
      return "local-floor";
    } catch {
      renderer.xr.setReferenceSpaceType("local");
      return "local";
    }
  }

  function notifyPresentation(snapshot) {
    presentationAppliedRevision=snapshot?.viewRevision??null;
    const detail=Object.freeze({source:IMMERSIVE_SESSION_SOURCE,active:Boolean(session),mode:activeMode,viewRevision:snapshot?.viewRevision??null});
    try{onPresentationSnapshot?.(snapshot,detail);}catch(error){try{emitStatus("presentation-observer-error",safeText(error?.message,"XR presentation observer failed"));}catch{}}
    for(const observer of [...presentationObservers]){try{observer(snapshot,detail);}catch{}}
  }
  function applyPresentationSnapshot(snapshot){
    const next=validatePresentationSnapshot(snapshot);presentationSnapshot=next;
    if(!session)return Object.freeze({queued:true,active:false,viewRevision:next.viewRevision});
    notifyPresentation(next);return Object.freeze({queued:false,applied:true,active:true,viewRevision:next.viewRevision});
  }
  function clearPresentationSnapshot(){
    presentationSnapshot=null;
    if(session)notifyPresentation(null);else presentationAppliedRevision=null;
    return Object.freeze({cleared:true,active:Boolean(session)});
  }
  function subscribePresentation(observer){
    if(typeof observer!=="function")throw new TypeError("XR presentation observer callback required");
    presentationObservers.add(observer);
    if(session&&presentationSnapshot){try{observer(presentationSnapshot,Object.freeze({active:true,mode:activeMode,viewRevision:presentationSnapshot.viewRevision}));}catch{}}
    return ()=>presentationObservers.delete(observer);
  }
  function getPresentationSnapshot(){
    return Object.freeze({snapshot:presentationSnapshot,applied:Boolean(session&&presentationSnapshot&&
      presentationAppliedRevision===presentationSnapshot.viewRevision),viewRevision:presentationSnapshot?.viewRevision??null});
  }

  async function start(mode = "immersive-vr") {
    if (destroyed || session || starting) return false;
    if (mode !== "immersive-vr" && mode !== "immersive-ar") {
      throw new TypeError("XR mode must be immersive-vr or immersive-ar");
    }
    if (!permittedModes.includes(mode)) {
      emitStatus("deferred", `${modeLabel(mode)} deferred until VR acceptance · desktop field retained`);
      return false;
    }
    // requestSession must be called while the initiating click still has
    // transient user activation; capability probes are advisory only.
    if(capabilities?.modes?.[mode]?.supported===false||typeof navigatorRoot?.xr?.requestSession!=="function"){
      emitStatus("unsupported", `${modeLabel(mode)} unavailable · desktop field retained`);
      return false;
    }
    starting = true;
    activeMode = mode;
    const attempt = ++startGeneration;
    setButtonState(false);
    emitStatus("checking", "Checking " + modeLabel(mode) + " support…");


    visualStateBeforeSession = {
      background: scene.background,
      clearAlpha: typeof renderer.getClearAlpha === "function" ? renderer.getClearAlpha() : 1,
    };
    emitStatus("starting", "Starting " + (mode === "immersive-ar" ? "AR" : "VR") + " session…");

    try {
      const requestOptions = { optionalFeatures: [...XR_SESSION_OPTIONS.optionalFeatures] };
      if (documentRoot?.body) requestOptions.domOverlay = { root: documentRoot.body };
      // Deliberately before the first await in start(): preserve transient activation.
      const requestPromise = navigatorRoot.xr.requestSession(mode, requestOptions);
      const nextSession = await requestPromise;
      if (!nextSession) throw new Error("XR_SESSION_UNAVAILABLE");
      if (destroyed || attempt !== startGeneration) {
        try { await nextSession.end?.(); } catch {}
        return false;
      }
      session = nextSession;

      if (mode === "immersive-ar") {
        scene.background = null;
        renderer.setClearAlpha(0);
      }

      setReferenceSpace();
      await renderer.xr.setSession(nextSession);
      if (destroyed || attempt !== startGeneration) {
        try { await nextSession.end?.(); } catch {}
        return false;
      }
      controlsEnabledBeforeSession = controls?.enabled ?? null;
      if (controls) controls.enabled = false;

      nextSession.addEventListener("end", reset, { once: true });

      controllerRigs.forEach((controller) => {
        const hasHand = Array.from(nextSession.inputSources ?? []).some((input) => input?.hand);
        controller.userData.handTracking = hasHand;
      });

      starting = false;
      setButtonState(true);
      const sessionInfo = inspectXrSession(nextSession);
      emitStatus(
        "active",
        `${modeLabel(mode)} active · ${sessionInfo.handTracking ? "point + pinch" : "trigger / gaze"} · same world retained`,
      );
      try{await onSessionStarted?.(Object.freeze({session:nextSession,mode,presentation:presentationSnapshot}));}
      catch(error){emitStatus("presentation-sync-pending", `${modeLabel(mode)} active · presentation sync pending`);}
      return true;
    } catch (error) {
      if (destroyed || attempt !== startGeneration) return false;
      try {
        await session?.end?.();
      } catch {
        // Keep the fallback path deterministic when XR rejects startup.
      }
      reset();
      const name = safeText(error?.name, "unavailable");
      const denied = name === "NotAllowedError" || name === "SecurityError";
      emitStatus("error", `${modeLabel(mode)} ${denied ? "permission denied" : "not started"} · desktop field retained`);
      return false;
    }
  }

  function reset() {
    const endedSession=session,endedMode=activeMode;
    session = null;
    activeMode = null;
    starting = false;
    if (visualStateBeforeSession) {
      scene.background = visualStateBeforeSession.background;
      renderer.setClearAlpha(visualStateBeforeSession.clearAlpha);
      visualStateBeforeSession = null;
    }
    if (controls && controlsEnabledBeforeSession !== null) controls.enabled = controlsEnabledBeforeSession;
    controlsEnabledBeforeSession = null;
    setButtonState(false);
    if(endedSession){try{onSessionEnded?.(Object.freeze({session:endedSession,mode:endedMode,presentation:presentationSnapshot}));}catch{}}
    presentationAppliedRevision=null;
    emitStatus("desktop", "Desktop · same world retained");
  }

  function getSnapshot() {
    return Object.freeze({
      source: IMMERSIVE_SESSION_SOURCE,
      active: Boolean(session),
      starting,
      mode: activeMode,
      webxr: Boolean(navigatorRoot?.xr?.requestSession),
      controllerCount: controllerRigs.length,
      requestedFeatures: [...XR_SESSION_OPTIONS.optionalFeatures],
      allowedModes: [...permittedModes],
      simulation: true,
      localOnly: true,
      externalNetwork: false,
      externalExecution: false,
      capabilities,
      presentationRevision:presentationSnapshot?.viewRevision??null,
      presentationApplied:Boolean(session&&presentationSnapshot&&presentationAppliedRevision===presentationSnapshot.viewRevision),
    });
  }

  async function suspend() {
    if (destroyed) return;
    // Invalidate permission/startup work without destroying the reusable XR UI.
    startGeneration += 1;
    const endingSession = session;
    starting = false;
    try { await endingSession?.end?.(); } catch { /* best effort browser cleanup */ }
    if (session === endingSession) reset();
  }

  async function destroy() {
    if (destroyed) return;
    destroyed = true;
    startGeneration += 1;

    try {
      await session?.end?.();
    } catch {
      // Best effort session cleanup.
    }

    reset();
    controllerRigs.splice(0).forEach((controller) => controller._maTumboCleanup?.());
    toolbar?.remove?.();
  }

  emitStatus("ready", navigatorRoot?.xr?.requestSession
    ? "XR checking · same local world retained"
    : "XR unavailable · desktop field retained");
  setButtonState(false);
  refreshCapabilities();

  return Object.freeze({
    start,
    supports,
    reset,
    suspend,
    destroy,
    get active() {
      return Boolean(session);
    },
    get mode() {
      return activeMode;
    },
    get session() {
      return session;
    },
    getSnapshot,
    applyPresentationSnapshot,
    clearPresentationSnapshot,
    subscribePresentation,
    getPresentationSnapshot,
  });
}

export default createImmersiveSession;
