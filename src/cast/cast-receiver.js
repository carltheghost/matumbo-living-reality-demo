import {
  CAST_NAMESPACE, createCastMessage, parseCastMessage, createEphemeralEndpointId,
} from "./cast-protocol.js";

function safeCall(callback, value) {
  try { callback?.(value); } catch { /* receiver observers are isolated */ }
}

/**
 * Google Cast Web Receiver adapter.
 *
 * The receiver is hosted separately over HTTPS. It has no PC listener, custom
 * discovery, persistence, owner credential, or world mutation capability.
 * The renderer adapter is injected by M3; M2B only owns authenticated session
 * admission and the lifecycle boundary around that renderer.
 */
export function createCastReceiver({
  context,
  createSessionContract,
  viewContextApi = null,
  objectIndexProvider = null,
  cryptoProvider = globalThis.crypto,
  rendererAdapter = null,
  onState = null,
  onError = null,
  now = () => Date.now(),
} = {}) {
  if (!context?.addCustomMessageListener || !context?.sendCustomMessage || !context?.start) {
    throw new TypeError("Google CastReceiverContext is required");
  }
  if (typeof createSessionContract !== "function") throw new TypeError("M1 createSessionContract dependency is required");
  if (!cryptoProvider?.getRandomValues) throw new Error("Web Crypto is required");
  const receiverId = createEphemeralEndpointId("cast", cryptoProvider);
  let contract = null;
  let currentViewContext = null;
  let commandQueue = Promise.resolve();
  let lastChallenge = null;
  let ownerProofVerified = false;
  let acknowledgmentSent = false;
  let session = null;
  let senderId = null;
  let helloSenderId = null;
  let authenticated = false;
  let expiryTimer = null;
  let started = false;
  let closed = false;

  function presentationReady() {
    return typeof rendererAdapter?.attach === "function"
      && typeof rendererAdapter?.acceptSnapshot === "function";
  }

  function setState(state, detail = null) {
    safeCall(onState, Object.freeze({
      state, detail, receiverId, sessionId: session?.sessionId ?? null,
      presentationReady: presentationReady(),
    }));
    try { context.setApplicationState?.("maTumbo Lens · " + state); } catch { /* state label is non-authoritative */ }
  }

  function send(type, payload = {}) {
    if (!senderId) throw new Error("CAST_SENDER_NOT_BOUND");
    context.sendCustomMessage(CAST_NAMESPACE, senderId, createCastMessage(type, payload));
  }

  async function detach(reason = "disconnected") {
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
    authenticated = false;
    try { await rendererAdapter?.detach?.({ reason, session }); } catch { /* renderer teardown must not retain auth */ }
    session = null;
    senderId = null;
    helloSenderId = null;
    currentViewContext = null;
    commandQueue = Promise.resolve();
    lastChallenge = null;
    ownerProofVerified = false;
    acknowledgmentSent = false;
    contract = null;
    setState("disconnected", reason);
  }

  async function handleMessage(event) {
    if (closed) return;
    try {
      const message = parseCastMessage(event?.data);
      const payload = message.payload;
      if (message.type === "HELLO_REQUEST") {
        if (!session) helloSenderId = event.senderId;
        context.sendCustomMessage(CAST_NAMESPACE, event.senderId, createCastMessage("HELLO", {
          receiverId, receiverVersion: 1,
        }));
        return;
      }
      if (message.type === "SESSION_OFFER") {
        if (!helloSenderId || helloSenderId !== event.senderId) throw new Error("CAST_HELLO_SENDER_NOT_SELECTED");
        if (senderId && senderId !== event.senderId) throw new Error("CAST_RECEIVER_ALREADY_BOUND");
        if (session) throw new Error("CAST_SESSION_ALREADY_BOUND");
        senderId = event.senderId;
        contract = createSessionContract({ endpointRole: "receiver", identity: receiverId, cryptoProvider, now });
        const accepted = await contract.acceptSession({
          session: payload.session,
          pairingSecret: payload.pairingSecret,
        });
        if (accepted.endpoint !== "google-cast" || accepted.receiverId !== receiverId
            || accepted.binding?.method !== "cast-platform"
            || accepted.binding?.assurance !== "platform-session") {
          throw new Error("CAST_RECEIVER_SESSION_BINDING_MISMATCH");
        }
        session = accepted;
        expiryTimer = setTimeout(() => { void detach("session-expired"); }, Math.max(0, session.expiresAt - now()));
        send("SESSION_ACCEPTED", { sessionId: session.sessionId });
        setState("handshaking");
        return;
      }
      if (!senderId || event.senderId !== senderId) throw new Error("CAST_SENDER_ID_MISMATCH");
      if (message.type === "CHALLENGE") {
        if (!session || lastChallenge) throw new Error("CAST_CHALLENGE_REPLAY_REJECTED");
        lastChallenge = payload.challenge;
        const proof = await contract.createHandshakeProof(session.sessionId, payload.challenge);
        send("RECEIVER_PROOF", { sessionId: session.sessionId, proof });
        return;
      }
      if (message.type === "OWNER_PROOF") {
        if (!session || !lastChallenge || ownerProofVerified) throw new Error("CAST_OWNER_PROOF_REPLAY_REJECTED");
        await contract.verifyHandshakeProof(session.sessionId, payload.challenge ?? lastChallenge, payload.proof);
        const renderGrant = contract.assertCanRender(session.sessionId);
        ownerProofVerified = true;
        const acknowledgment = await contract.createHandshakeAcknowledgment(session.sessionId, lastChallenge);
        await rendererAdapter?.attach?.({
          session: renderGrant,
          receiverId,
          mode: "presenter",
          readOnly: true,
        });
        authenticated = true;
        send("RECEIVER_ACKNOWLEDGMENT", { sessionId: session.sessionId, acknowledgment });
        acknowledgmentSent = true;
        setState("receiver-proof-verified-awaiting-owner-ack");
        return;
      }
      if (message.type === "OWNER_ACKNOWLEDGED") {
        if (!session || payload.sessionId !== session.sessionId || !authenticated || !acknowledgmentSent) {
          throw new Error("CAST_OWNER_ACKNOWLEDGMENT_MISMATCH");
        }
        setState("authenticated");
        return;
      }
      if (message.type === "COMMAND") {
        if (!authenticated || !session) throw new Error("HANDSHAKE_REQUIRED");
        const task = commandQueue.then(async () => {
        const receipt = await contract.authorizeCommand(payload.command);
        const command = payload.command;
        if (command.action === "view.snapshot") {
          let snapshot = command.payload?.snapshot;
          if (viewContextApi?.validateViewContextSnapshot) {
            const objectIndex = await objectIndexProvider?.(session.worldVersion);
            snapshot = viewContextApi.validateViewContextSnapshot(snapshot, objectIndex ?? {});
            if (snapshot.worldId !== session.worldId || snapshot.worldVersion !== session.worldVersion
                || snapshot.sessionId !== session.sessionId) {
              throw new Error("VIEW_CONTEXT_SESSION_BINDING_MISMATCH");
            }
          }
          await rendererAdapter?.acceptSnapshot?.(snapshot, receipt);
          currentViewContext = snapshot;
        } else if (command.action === "view.update") {
          let next = command.payload?.update;
          if (viewContextApi?.applyViewContextUpdate) {
            if (!currentViewContext) throw new Error("VIEW_CONTEXT_SNAPSHOT_REQUIRED");
            const objectIndex = await objectIndexProvider?.(session.worldVersion);
            next = viewContextApi.applyViewContextUpdate(currentViewContext, next, objectIndex ?? {});
          }
          await rendererAdapter?.applyViewUpdate?.(next, receipt);
          if (viewContextApi?.applyViewContextUpdate) currentViewContext = next;
        } else if (command.action === "view.select") {
          let next = command.payload?.update ?? null;
          if (viewContextApi?.createViewContextUpdate && viewContextApi?.applyViewContextUpdate) {
            if (!currentViewContext) throw new Error("VIEW_CONTEXT_SNAPSHOT_REQUIRED");
            const objectIndex = await objectIndexProvider?.(session.worldVersion);
            next ??= viewContextApi.createViewContextUpdate(currentViewContext, {
              selectedObjectId: command.payload?.selectedObjectId ?? null,
            }, objectIndex ?? {});
            next = viewContextApi.applyViewContextUpdate(currentViewContext, next, objectIndex ?? {});
          }
          await rendererAdapter?.selectObject?.(command.payload?.selectedObjectId, receipt, next);
          if (viewContextApi?.applyViewContextUpdate) currentViewContext = next;
        } else if (command.action === "view.inspect") {
          await rendererAdapter?.inspectObject?.(command.payload, receipt);
        }
        send("COMMAND_RESULT", {
          ...receipt,
          applied: presentationReady(),
          presentationReady: presentationReady(),
          reason: presentationReady() ? null : "lens-stage-not-mounted-m3",
        });
        });
        commandQueue = task.catch(() => {});
        await task;
        return;
      }
      if (message.type === "REVOKE") {
        if (!session) throw new Error("CAST_SESSION_NOT_BOUND");
        await contract.applyRevocationNotice(payload.notice);
        send("REVOKED", { sessionId: payload.notice.sessionId });
        await detach("owner-revoked");
      }
    } catch (error) {
      safeCall(onError, error);
      try { send("ERROR", { code: String(error?.message ?? "CAST_RECEIVER_ERROR").slice(0, 96) }); } catch { /* no bound sender */ }
      if (session && !acknowledgmentSent
          || /SESSION_EXPIRED|SESSION_REVOKED|HANDSHAKE|BINDING|MISMATCH|AUTHENTICATION|REPLAY_REJECTED/.test(String(error?.message))) {
        await detach(error.message);
      }
    }
  }

  // Challenge and proof flags are receiver-instance-local and cleared on detach.
  const receive = (event) => handleMessage(event);

  function start() {
    if (started) return false;
    if (closed) throw new Error("CAST_RECEIVER_CLOSED");
    context.addCustomMessageListener(CAST_NAMESPACE, receive);
    const eventType = globalThis.cast?.framework?.system?.EventType?.SENDER_DISCONNECTED;
    if (eventType) context.addEventListener?.(eventType, () => detach("sender-disconnected"));
    context.start();
    started = true;
    setState("ready-for-pairing");
    return true;
  }

  async function destroy() {
    if (closed) return;
    closed = true;
    await detach("receiver-destroyed");
    try { context.removeCustomMessageListener?.(CAST_NAMESPACE, receive); } catch { /* SDK teardown */ }
  }

  return Object.freeze({
    start, destroy,
    getSnapshot: () => Object.freeze({
      receiverId, sessionId: session?.sessionId ?? null,
      authenticated, started, closed, presentationReady: presentationReady(),
    }),
  });
}
