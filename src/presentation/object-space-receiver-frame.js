const freeze = value => Object.freeze(value);

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim() || value.length > 512) {
    throw new TypeError("OBJECT_SPACE_RECEIVER_" + label.toUpperCase() + "_REQUIRED");
  }
  return value;
}

export function validateObjectSpaceReceiverSession(session, expectedReceiverId) {
  const transport = expectedReceiverId === "cast-receiver"
    ? "cast"
    : expectedReceiverId === "presentation-projector"
      ? "presentation"
      : null;
  if (!transport || !session || typeof session !== "object") {
    throw new TypeError("OBJECT_SPACE_RECEIVER_SESSION_INVALID");
  }
  if (session.transport !== transport || session.receiverId !== expectedReceiverId
    || session.authenticated !== true || session.readOnly !== true) {
    throw new Error("OBJECT_SPACE_RECEIVER_TRANSPORT_AUTHENTICATION_REQUIRED");
  }
  const sessionId = requiredText(session.sessionId, "session_id");
  const presenterId = requiredText(session.presenterId, "presenter_id");
  const normalized = {
    transport,
    receiverId: expectedReceiverId,
    sessionId,
    presenterId,
    authenticated: true,
    readOnly: true,
  };
  if (transport === "cast") {
    normalized.senderId = requiredText(session.senderId, "cast_sender_id");
  } else {
    normalized.connectionId = requiredText(session.connectionId, "presentation_connection_id");
    if (normalized.connectionId !== sessionId) {
      throw new Error("OBJECT_SPACE_PRESENTATION_CONNECTION_SESSION_MISMATCH");
    }
  }
  return freeze(normalized);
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

export function createObjectSpaceReceiverFrame({
  globalRoot = globalThis.window,
  frame,
  fallback,
  receiverId,
  worldUrl = null,
  onStatus = () => {},
  worldReadyTimeoutMs = 45000,
  applicationTimeoutMs = 8000,
} = {}) {
  if (!globalRoot?.addEventListener || !frame?.contentWindow || !fallback
    || !["cast-receiver", "presentation-projector"].includes(receiverId)) {
    throw new TypeError("OBJECT_SPACE_RECEIVER_FRAME_HOST_REQUIRED");
  }
  const origin = globalRoot.location?.origin;
  const pageUrl = globalRoot.location?.href;
  if (!origin || !pageUrl) throw new Error("OBJECT_SPACE_RECEIVER_SAME_ORIGIN_REQUIRED");

  let session = null;
  let latestSnapshot = null;
  let worldReady = false;
  let started = false;
  let appliedRevision = null;
  let disposed = false;
  let pendingApplication = null;
  if (!Number.isFinite(worldReadyTimeoutMs) || worldReadyTimeoutMs <= 0) {
    throw new TypeError("OBJECT_SPACE_RECEIVER_WORLD_READY_TIMEOUT_INVALID");
  }
  if (!Number.isFinite(applicationTimeoutMs) || applicationTimeoutMs <= 0) {
    throw new TypeError("OBJECT_SPACE_RECEIVER_APPLICATION_TIMEOUT_INVALID");
  }

  function settleApplication(error = null) {
    const pending = pendingApplication;
    if (!pending) return;
    pendingApplication = null;
    clearTimeout(pending.timer);
    if (error) pending.reject(error);
    else pending.resolve(freeze({ applied: true, viewRevision: latestSnapshot.viewRevision,
      contentDigest: latestSnapshot.contentDigest }));
  }

  function resolvedWorldUrl() {
    if (worldUrl) return worldUrl;
    const url = new URL("./index.html", pageUrl);
    url.searchParams.set("feature", "reality-lens");
    url.searchParams.set("object-space-receiver", "1");
    url.searchParams.set("receiver-id", receiverId);
    return url.toString();
  }

  function startWorld() {
    if (started) return;
    started = true;
    frame.hidden = false;
    if (frame.style) {
      frame.style.visibility = "hidden";
      frame.style.pointerEvents = "none";
    }
    frame.src = resolvedWorldUrl();
    onStatus({ state: "world-loading", receiverId });
  }

  function sendSession() {
    if (!session || !frame.contentWindow) return false;
    frame.contentWindow.postMessage({
      type: "matumbo:receiver-session",
      receiverId,
      session,
    }, origin);
    return true;
  }

  function startApplicationTimer() {
    const pending = pendingApplication;
    if (!pending || pending.applicationStarted) return;
    pending.applicationStarted = true;
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      if (pendingApplication === pending) settleApplication(new Error("OBJECT_SPACE_RECEIVER_APPLICATION_TIMEOUT"));
    }, applicationTimeoutMs);
  }

  function sendSnapshot() {
    if (!worldReady || !session || !latestSnapshot || !frame.contentWindow) return false;
    // Cold world boot has its own bound. Once authenticated readiness permits
    // delivery, duplicate ready events must never restart application time.
    startApplicationTimer();
    frame.contentWindow.postMessage({
      type: "matumbo:receiver-snapshot",
      receiverId,
      sessionId: session.sessionId,
      session,
      snapshot: latestSnapshot,
    }, origin);
    onStatus({ state: "snapshot-sent", revision: latestSnapshot.viewRevision });
    return true;
  }

  function handleMessage(event) {
    if (disposed || event.source !== frame.contentWindow || event.origin !== origin) return;
    const message = event.data;
    if (!message || typeof message.type !== "string" || message.receiverId !== receiverId) return;

    if (message.type === "matumbo:receiver-world-request") {
      sendSession();
      return;
    }
    if (message.sessionId !== session?.sessionId) return;

    if (message.type === "matumbo:receiver-world-waiting") {
      onStatus({ state: "world-waiting", reason: String(message.reason ?? "OBJECT_SPACE_RUNTIME_NOT_PUBLISHED") });
      return;
    }
    if (message.type === "matumbo:receiver-world-failed") {
      worldReady = false;
      settleApplication(new Error("OBJECT_SPACE_RECEIVER_WORLD_FAILED"));
      if (frame.style) {
        frame.style.visibility = "hidden";
        frame.style.pointerEvents = "none";
      }
      fallback.hidden = false;
      onStatus({ state: "fallback", reason: String(message.reason ?? "RECEIVER_WORLD_BOOT_FAILED") });
      return;
    }
    if (message.type === "matumbo:receiver-world-ready") {
      if (worldReady) return;
      worldReady = true;
      onStatus({
        state: "world-ready",
        renderer: message.renderer ?? "three-webgl",
        runtime: message.runtime ?? "object-space-runtime",
      });
      sendSnapshot();
      return;
    }
    if (message.type === "matumbo:receiver-snapshot-applied") {
      if (!latestSnapshot || message.revision !== latestSnapshot.viewRevision
        || message.contentDigest !== latestSnapshot.contentDigest) return;
      appliedRevision = message.revision;
      frame.hidden = false;
      if (frame.style) {
        frame.style.visibility = "visible";
        frame.style.pointerEvents = "auto";
        frame.style.zIndex = "3";
      }
      fallback.hidden = true;
      settleApplication();
      onStatus({ state: "world-applied", revision: appliedRevision });
      return;
    }
    if (message.type === "matumbo:receiver-snapshot-rejected") {
      if (!latestSnapshot || message.revision !== latestSnapshot.viewRevision) return;
      settleApplication(new Error("OBJECT_SPACE_RECEIVER_SNAPSHOT_REJECTED"));
      frame.hidden = false;
      if (frame.style) {
        frame.style.visibility = "hidden";
        frame.style.pointerEvents = "none";
      }
      fallback.hidden = false;
      onStatus({
        state: "fallback",
        revision: message.revision ?? latestSnapshot?.viewRevision ?? null,
        reason: String(message.reason ?? "RECEIVER_WORLD_REJECTED_SNAPSHOT"),
      });
    }
  }

  globalRoot.addEventListener("message", handleMessage);

  function present(snapshot, receiverSession, pending = null) {
      if (disposed) throw new Error("OBJECT_SPACE_RECEIVER_FRAME_DISPOSED");
      const nextSession = validateObjectSpaceReceiverSession(receiverSession, receiverId);
      if (!snapshot || snapshot.receiverId !== receiverId || snapshot.sessionId !== nextSession.sessionId
        || snapshot.presenterId !== nextSession.presenterId
        || snapshot.viewContext?.receiverId !== receiverId
        || snapshot.viewContext?.sessionId !== nextSession.sessionId
        || snapshot.viewContext?.presenterId !== nextSession.presenterId) {
        throw new Error("OBJECT_SPACE_RECEIVER_SNAPSHOT_SESSION_BINDING_MISMATCH");
      }
      if (session && !sameSession(session, nextSession)) {
        throw new Error("OBJECT_SPACE_RECEIVER_SESSION_REBIND_REQUIRES_NEW_RECEIVER");
      }
      settleApplication(new Error("OBJECT_SPACE_RECEIVER_SNAPSHOT_SUPERSEDED"));
      const alreadyVisible = appliedRevision !== null && fallback.hidden;
      session = nextSession;
      latestSnapshot = snapshot;
      appliedRevision = null;
      pendingApplication = pending;
      if (pending && !worldReady) pending.timer = setTimeout(() => {
        if (pendingApplication === pending) settleApplication(new Error("OBJECT_SPACE_RECEIVER_WORLD_READY_TIMEOUT"));
      }, worldReadyTimeoutMs);
      // Retain the last accepted view while a newer revision is applying.
      // An explicit rejection still hides it and exposes the fallback.
      fallback.hidden = alreadyVisible;
      frame.hidden = false;
      if (frame.style && !alreadyVisible) {
        frame.style.visibility = "hidden";
        frame.style.pointerEvents = "none";
      }
      startWorld();
      sendSnapshot();
      return true;
  }

  return Object.freeze({
    present,
    presentAndWait(snapshot, receiverSession) {
      return new Promise((resolve, reject) => {
        try { present(snapshot, receiverSession, { resolve, reject, timer: null, applicationStarted: false }); }
        catch (error) { reject(error); }
      });
    },
    getSnapshot() {
      return freeze({
        receiverId,
        authenticated: Boolean(session),
        sessionId: session?.sessionId ?? null,
        worldReady,
        latestRevision: latestSnapshot?.viewRevision ?? null,
        appliedRevision,
        fallbackVisible: !fallback.hidden,
      });
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      settleApplication(new Error("OBJECT_SPACE_RECEIVER_FRAME_DISPOSED"));
      globalRoot.removeEventListener("message", handleMessage);
    },
  });
}
