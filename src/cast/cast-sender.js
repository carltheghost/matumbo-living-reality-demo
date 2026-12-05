import {
  CAST_NAMESPACE, createCastMessage, parseCastMessage,
} from "./cast-protocol.js";

const SENDER_SDK_URL = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
const SESSION_STATES = Object.freeze({
  IDLE: "idle", LOADING: "loading-sdk", READY: "ready",
  CONNECTING: "connecting", HANDSHAKING: "handshaking",
  AUTHENTICATED: "authenticated", DISCONNECTED: "disconnected", ERROR: "error",
});

function safeCall(callback, value) {
  try { callback?.(value); } catch { /* observer failures cannot break Cast lifecycle */ }
}

function requireId(value, label) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
    throw new TypeError(label + " must be a bounded identifier");
  }
  return value;
}

function loadSenderSdk(windowRoot, documentRoot) {
  if (windowRoot.cast?.framework?.CastContext) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const previous = windowRoot.__onGCastApiAvailable;
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      windowRoot.__onGCastApiAvailable = previous ?? null;
      error ? reject(error) : resolve();
    };
    windowRoot.__onGCastApiAvailable = (available) => {
      try { previous?.(available); } catch { /* do not inherit external callback failure */ }
      if (available && windowRoot.cast?.framework?.CastContext) finish();
      else finish(new Error("GOOGLE_CAST_SDK_UNAVAILABLE"));
    };
    const existing = documentRoot.querySelector?.('script[data-matumbo-cast-sender="true"]');
    if (existing) {
      existing.addEventListener("error", () => finish(new Error("GOOGLE_CAST_SDK_LOAD_FAILED")), { once: true });
      return;
    }
    const script = documentRoot.createElement("script");
    script.src = SENDER_SDK_URL;
    script.async = true;
    script.dataset.matumboCastSender = "true";
    script.onerror = () => finish(new Error("GOOGLE_CAST_SDK_LOAD_FAILED"));
    documentRoot.head.append(script);
  });
}

/**
 * Google Cast sender adapter.
 *
 * Discovery and receiver selection are owned exclusively by Google's Cast SDK.
 * The owner supplies the evolving M1 SessionContract factory and a canonical
 * world snapshot provider. Pairing material is sent only over the selected
 * Cast SDK custom-message channel and is never persisted.
 */
export function createCastSender({
  windowRoot = globalThis.window,
  documentRoot = globalThis.document,
  navigatorRoot = globalThis.navigator,
  cryptoProvider = globalThis.crypto,
  createSessionContract,
  viewContextApi = null,
  objectIndexProvider = null,
  ownerIdentity,
  receiverApplicationId,
  worldProvider,
  onState = null,
  onCommandResult = null,
  onError = null,
  now = () => Date.now(),
} = {}) {
  if (!windowRoot || !documentRoot || !navigatorRoot) throw new TypeError("Browser roots are required");
  if (typeof createSessionContract !== "function") throw new TypeError("M1 createSessionContract dependency is required");
  requireId(ownerIdentity, "ownerIdentity");
  if (typeof receiverApplicationId !== "string" || !/^[A-F0-9]{8}$/i.test(receiverApplicationId)) {
    throw new TypeError("A registered Google Cast receiver application ID is required");
  }
  if (typeof worldProvider !== "function") throw new TypeError("worldProvider is required");

  let state = SESSION_STATES.IDLE;
  let castContext = null;
  let castSession = null;
  let contract = null;
  let issued = null;
  let activeChallenge = null;
  let ownerProofSent = false;
  let acknowledgmentVerified = false;
  let currentViewContext = null;
  let viewUpdateQueue = Promise.resolve();
  let receiverId = null;
  let helloResolve = null;
  let helloTimer = null;
  let expiryTimer = null;
  let destroyed = false;
  let listenerInstalled = false;

  function setState(next, detail = null) {
    state = next;
    safeCall(onState, Object.freeze({ state, detail, receiverId, sessionId: issued?.session?.sessionId ?? null }));
  }

  function send(type, payload = {}) {
    if (!castSession) throw new Error("CAST_SESSION_NOT_CONNECTED");
    return castSession.sendMessage(CAST_NAMESPACE, createCastMessage(type, payload));
  }

  function clearEphemeral(reason = "disconnected") {
    if (helloTimer) clearTimeout(helloTimer);
    if (expiryTimer) clearTimeout(expiryTimer);
    helloTimer = null;
    expiryTimer = null;
    helloResolve = null;
    if (issued?.session?.sessionId && contract?.revokeSession) {
      try { contract.revokeSession(issued.session.sessionId, reason); } catch { /* already expired/revoked */ }
    }
    issued = null;
    activeChallenge = null;
    ownerProofSent = false;
    acknowledgmentVerified = false;
    currentViewContext = null;
    viewUpdateQueue = Promise.resolve();
    receiverId = null;
    contract = null;
    if (castSession && listenerInstalled) {
      try { castSession.removeMessageListener?.(CAST_NAMESPACE, handleMessage); } catch { /* SDK teardown */ }
    }
    listenerInstalled = false;
  }

  function handleDisconnected(detail = "Cast session ended") {
    clearEphemeral("cast-disconnected");
    castSession = null;
    setState(SESSION_STATES.DISCONNECTED, detail);
  }

  async function sendCommand(command) {
    try {
      await send("COMMAND", { command });
      return command.sequence;
    } catch (error) {
      await disconnect();
      throw error;
    }
  }

  async function sendOwnerProof() {
    const proof = await contract.createHandshakeProof(issued.session.sessionId, activeChallenge);
    // A receiver response can arrive before the transport send promise settles.
    // Mark the dispatched phase before yielding so its acknowledgment is valid.
    ownerProofSent = true;
    await send("OWNER_PROOF", { proof });
  }

  async function publishInitialSnapshot() {
    const snapshot = await worldProvider({ phase: "presentation", session: issued.session, receiverId });
    if (!snapshot || snapshot.worldId !== issued.session.worldId
        || snapshot.worldVersion !== issued.session.worldVersion) {
      throw new Error("CAST_WORLD_SNAPSHOT_BINDING_MISMATCH");
    }
    if (viewContextApi?.validateViewContextSnapshot && !snapshot.viewContext) {
      throw new Error("CAST_VIEW_CONTEXT_REQUIRED: do not send the full canonical world graph");
    }
    let viewSnapshot = snapshot.viewContext ?? snapshot;
    if (viewContextApi?.validateViewContextSnapshot) {
      const objectIndex = await objectIndexProvider?.(issued.session.worldVersion);
      viewSnapshot = viewContextApi.validateViewContextSnapshot(viewSnapshot, objectIndex ?? {});
      if (viewSnapshot.worldId !== issued.session.worldId
          || viewSnapshot.worldVersion !== issued.session.worldVersion
          || viewSnapshot.sessionId !== issued.session.sessionId) {
        throw new Error("VIEW_CONTEXT_SESSION_BINDING_MISMATCH");
      }
    }
    const command = await contract.createCommand(issued.session.sessionId, {
      commandId: "snapshot-" + (cryptoProvider.randomUUID?.() ?? String(now())),
      action: "view.snapshot",
      payload: { snapshot: viewSnapshot },
    });
    await sendCommand(command);
    currentViewContext = viewSnapshot;
  }

  async function handleMessage(_namespace, rawMessage) {
    try {
      const message = parseCastMessage(rawMessage);
      const payload = message.payload;
      switch (message.type) {
        case "HELLO": {
          if (state !== SESSION_STATES.CONNECTING) return;
          receiverId = requireId(payload.receiverId, "receiverId");
          if (helloResolve) helloResolve(receiverId);
          break;
        }
        case "SESSION_ACCEPTED":
          if (state !== SESSION_STATES.HANDSHAKING || !issued || activeChallenge
              || payload.sessionId !== issued.session.sessionId) throw new Error("CAST_SESSION_ACCEPT_MISMATCH");
          activeChallenge = contract.createHandshakeChallenge(issued.session.sessionId);
          await send("CHALLENGE", { challenge: activeChallenge });
          break;
        case "RECEIVER_PROOF":
          if (!issued || !activeChallenge || ownerProofSent
              || payload.sessionId !== issued.session.sessionId) throw new Error("CAST_PROOF_SESSION_MISMATCH");
          await contract.verifyHandshakeProof(issued.session.sessionId, activeChallenge, payload.proof);
          await sendOwnerProof();
          break;
        case "RECEIVER_ACKNOWLEDGMENT":
          if (!issued || !ownerProofSent || acknowledgmentVerified
              || payload.sessionId !== issued.session.sessionId) throw new Error("CAST_ACK_SESSION_MISMATCH");
          await contract.verifyHandshakeAcknowledgment(issued.session.sessionId, activeChallenge, payload.acknowledgment);
          acknowledgmentVerified = true;
          await send("OWNER_ACKNOWLEDGED", { sessionId: issued.session.sessionId });
          setState(SESSION_STATES.AUTHENTICATED, "Transport authenticated; Lens Stage connection is completed in M3");
          expiryTimer = setTimeout(() => { void disconnect(); }, Math.max(0, issued.session.expiresAt - now()));
          await publishInitialSnapshot();
          break;
        case "COMMAND_RESULT":
          safeCall(onCommandResult, payload);
          break;
        case "ERROR":
          safeCall(onError, new Error(String(payload.code ?? "CAST_RECEIVER_ERROR")));
          break;
        default:
          break;
      }
    } catch (error) {
      safeCall(onError, error);
      setState(SESSION_STATES.ERROR, error?.message ?? "CAST_MESSAGE_FAILED");
      if (issued && castSession) await disconnect();
    }
  }

  async function initialize() {
    if (destroyed) throw new Error("CAST_SENDER_DESTROYED");
    if (state === SESSION_STATES.READY || state === SESSION_STATES.AUTHENTICATED) return true;
    setState(SESSION_STATES.LOADING);
    try {
      await loadSenderSdk(windowRoot, documentRoot);
      castContext = windowRoot.cast.framework.CastContext.getInstance();
      castContext.setOptions({
        receiverApplicationId,
        autoJoinPolicy: windowRoot.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
      });
      castContext.addEventListener(
        windowRoot.cast.framework.CastContextEventType.SESSION_STATE_CHANGED,
        (event) => {
          if (event.sessionState === windowRoot.cast.framework.SessionState.SESSION_ENDED) {
            handleDisconnected("Cast session ended");
          }
        },
      );
      setState(SESSION_STATES.READY);
      return true;
    } catch (error) {
      setState(SESSION_STATES.ERROR, error?.message ?? "CAST_SDK_INIT_FAILED");
      safeCall(onError, error);
      throw error;
    }
  }

  async function connect() {
    if (destroyed) throw new Error("CAST_SENDER_DESTROYED");
    if (!castContext) throw new Error("CAST_SDK_NOT_INITIALIZED: call initialize before the user gesture");
    if (navigatorRoot.userActivation && !navigatorRoot.userActivation.isActive) {
      throw new Error("CAST_CONNECT_REQUIRES_USER_GESTURE");
    }
    if ([SESSION_STATES.CONNECTING, SESSION_STATES.HANDSHAKING, SESSION_STATES.AUTHENTICATED].includes(state)) {
      throw new Error("CAST_SESSION_ALREADY_ACTIVE");
    }
    setState(SESSION_STATES.CONNECTING);
    try {
      // requestSession is invoked directly from the owner's user gesture.
      await castContext.requestSession();
      castSession = castContext.getCurrentSession();
      if (!castSession) throw new Error("CAST_SESSION_NOT_CREATED");
      castSession.addMessageListener(CAST_NAMESPACE, handleMessage);
      listenerInstalled = true;
      const hello = new Promise((resolve, reject) => {
        helloResolve = resolve;
        helloTimer = setTimeout(() => reject(new Error("CAST_RECEIVER_HELLO_TIMEOUT")), 12000);
      });
      await send("HELLO_REQUEST", {});
      const selectedReceiverId = await hello;
      if (helloTimer) clearTimeout(helloTimer);
      helloTimer = null;
      helloResolve = null;
      const world = await worldProvider({ phase: "session-issue", receiverId: selectedReceiverId });
      requireId(world?.worldId, "worldId");
      requireId(world?.worldVersion, "worldVersion");
      contract = createSessionContract({
        endpointRole: "owner", identity: ownerIdentity, cryptoProvider, now,
      });
      const grant = await contract.issueSession({
        worldId: world.worldId,
        worldVersion: world.worldVersion,
        receiverId: selectedReceiverId,
        endpoint: "google-cast",
        binding: { method: "cast-platform", assurance: "platform-session" },
        role: "presenter",
        permissions: { controlView: true, select: true, inspect: true },
      });
      issued = { session: grant.session };
      setState(SESSION_STATES.HANDSHAKING);
      let pairingSecret = grant.pairingSecret;
      await send("SESSION_OFFER", { session: issued.session, pairingSecret });
      pairingSecret = null;
      return true;
    } catch (error) {
      const session = castSession;
      clearEphemeral("cast-connect-failed");
      castSession = null;
      try { await session?.endSession?.(true); } catch { /* best-effort platform teardown */ }
      setState(SESSION_STATES.ERROR, error?.message ?? "CAST_CONNECT_FAILED");
      safeCall(onError, error);
      throw error;
    }
  }

  function enqueueViewUpdate(operation) {
    const task = viewUpdateQueue.then(operation);
    viewUpdateQueue = task.catch(() => {});
    return task;
  }

  function sendViewUpdate(update) {
    return enqueueViewUpdate(async () => {
      if (state !== SESSION_STATES.AUTHENTICATED || !issued) throw new Error("CAST_SESSION_NOT_AUTHENTICATED");
      let next = update;
      if (viewContextApi?.applyViewContextUpdate) {
        if (!currentViewContext) throw new Error("VIEW_CONTEXT_SNAPSHOT_REQUIRED");
        const objectIndex = await objectIndexProvider?.(issued.session.worldVersion);
        next = viewContextApi.applyViewContextUpdate(currentViewContext, update, objectIndex ?? {});
      }
      const command = await contract.createCommand(issued.session.sessionId, {
        commandId: cryptoProvider.randomUUID?.() ?? ("view-" + String(now())),
        action: "view.update",
        payload: { update: next },
      });
      await sendCommand(command);
      if (viewContextApi?.applyViewContextUpdate) currentViewContext = next;
      return command.sequence;
    });
  }

  function selectObject(selectedObjectId) {
    return enqueueViewUpdate(async () => {
      if (state !== SESSION_STATES.AUTHENTICATED || !issued) throw new Error("CAST_SESSION_NOT_AUTHENTICATED");
      let update = null;
      let next = null;
      if (viewContextApi?.createViewContextUpdate && viewContextApi?.applyViewContextUpdate) {
        if (!currentViewContext) throw new Error("VIEW_CONTEXT_SNAPSHOT_REQUIRED");
        const objectIndex = await objectIndexProvider?.(issued.session.worldVersion);
        update = viewContextApi.createViewContextUpdate(currentViewContext, { selectedObjectId }, objectIndex ?? {});
        next = viewContextApi.applyViewContextUpdate(currentViewContext, update, objectIndex ?? {});
      }
      const command = await contract.createCommand(issued.session.sessionId, {
        commandId: cryptoProvider.randomUUID?.() ?? ("select-" + String(now())),
        action: "view.select",
        payload: { selectedObjectId, update },
      });
      await sendCommand(command);
      if (next) currentViewContext = next;
      return command.sequence;
    });
  }

  async function disconnect() {
    if (issued && contract && castSession) {
      try {
        const notice = await contract.createRevocationNotice(issued.session.sessionId, "owner-disconnected");
        await send("REVOKE", { notice });
      } catch { /* the Cast channel may already be gone; local revoke still applies */ }
    }
    const session = castSession;
    clearEphemeral("owner-disconnected");
    castSession = null;
    if (session) {
      try { await session.endSession(true); } catch { /* platform session already ended */ }
    }
    setState(SESSION_STATES.DISCONNECTED, "Disconnected; a new explicit pairing is required");
  }

  async function destroy() {
    if (destroyed) return;
    await disconnect();
    destroyed = true;
    castContext = null;
  }

  return Object.freeze({
    initialize, connect, disconnect, destroy, sendViewUpdate, selectObject,
    get state() { return state; },
    getSnapshot() {
      return Object.freeze({ state, receiverId, sessionId: issued?.session?.sessionId ?? null, authenticated: state === SESSION_STATES.AUTHENTICATED });
    },
  });
}

export { SESSION_STATES as CAST_SENDER_STATES };
