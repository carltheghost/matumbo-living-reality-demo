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
  const contract = createSessionContract({
    endpointRole: "receiver", identity: receiverId, cryptoProvider, now,
  });
  let session = null;
  let senderId = null;
  let authenticated = false;
  let started = false;
  let closed = false;

  function setState(state, detail = null) {
    safeCall(onState, Object.freeze({ state, detail, receiverId, sessionId: session?.sessionId ?? null }));
    try { context.setApplicationState?.("maTumbo Lens · " + state); } catch { /* state label is non-authoritative */ }
  }

  function send(type, payload = {}) {
    if (!senderId) throw new Error("CAST_SENDER_NOT_BOUND");
    context.sendCustomMessage(CAST_NAMESPACE, senderId, createCastMessage(type, payload));
  }

  async function detach(reason = "disconnected") {
    authenticated = false;
    try { await rendererAdapter?.detach?.({ reason, session }); } catch { /* renderer teardown must not retain auth */ }
    session = null;
    senderId = null;
    setState("disconnected", reason);
  }

  async function handleMessage(event) {
    if (closed) return;
    try {
      const message = parseCastMessage(event?.data);
      const payload = message.payload;
      if (message.type === "SESSION_OFFER") {
        if (senderId && senderId !== event.senderId) throw new Error("CAST_RECEIVER_ALREADY_BOUND");
        if (session) throw new Error("CAST_SESSION_ALREADY_BOUND");
        senderId = event.senderId;
        const accepted = await contract.acceptSession({
          session: payload.session,
          pairingSecret: payload.pairingSecret,
        });
        if (accepted.endpoint !== "google-cast" || accepted.receiverId !== receiverId) {
          throw new Error("CAST_RECEIVER_SESSION_BINDING_MISMATCH");
        }
        session = accepted;
        send("SESSION_ACCEPTED", { sessionId: session.sessionId });
        setState("handshaking");
        return;
      }
      if (!senderId || event.senderId !== senderId) throw new Error("CAST_SENDER_ID_MISMATCH");
      if (message.type === "CHALLENGE") {
        if (!session) throw new Error("CAST_SESSION_NOT_BOUND");
        const proof = await contract.createHandshakeProof(session.sessionId, payload.challenge);
        send("RECEIVER_PROOF", { sessionId: session.sessionId, proof });
        return;
      }
      if (message.type === "OWNER_PROOF") {
        if (!session) throw new Error("CAST_SESSION_NOT_BOUND");
        await contract.verifyHandshakeProof(session.sessionId, payload.challenge ?? lastChallenge, payload.proof);
        const renderGrant = contract.assertCanRender(session.sessionId);
        authenticated = true;
        await rendererAdapter?.attach?.({
          session: renderGrant,
          receiverId,
          mode: "presenter",
          readOnly: true,
        });
        send("AUTHENTICATED", { sessionId: session.sessionId, receiverId });
        setState("authenticated");
        return;
      }
      if (message.type === "COMMAND") {
        if (!authenticated || !session) throw new Error("HANDSHAKE_REQUIRED");
        const receipt = await contract.authorizeCommand(payload.command);
        const command = payload.command;
        if (command.action === "view.snapshot") {
          await rendererAdapter?.acceptSnapshot?.(command.payload?.snapshot, receipt);
        } else if (command.action === "view.update") {
          await rendererAdapter?.applyViewUpdate?.(command.payload?.update, receipt);
        } else if (command.action === "view.select") {
          await rendererAdapter?.selectObject?.(command.payload?.selectedObjectId, receipt);
        } else if (command.action === "view.inspect") {
          await rendererAdapter?.inspectObject?.(command.payload, receipt);
        }
        send("COMMAND_RESULT", { ...receipt, applied: true });
        return;
      }
      if (message.type === "REVOKE") {
        if (!session) throw new Error("CAST_SESSION_NOT_BOUND");
        await contract.applyRevocationNotice(payload.notice);
        await detach("owner-revoked");
        send("REVOKED", { sessionId: payload.notice.sessionId });
      }
    } catch (error) {
      safeCall(onError, error);
      try { send("ERROR", { code: String(error?.message ?? "CAST_RECEIVER_ERROR").slice(0, 96) }); } catch { /* no bound sender */ }
      if (/SESSION_EXPIRED|SESSION_REVOKED|HANDSHAKE|BINDING|MISMATCH|AUTHENTICATION/.test(String(error?.message))) {
        await detach(error.message);
      }
    }
  }

  // The challenge is retained only in memory and is bound to the one sender.
  let lastChallenge = null;
  const receive = async (event) => {
    if (event?.data?.type === "matumbo.cast-message/v1" && event.data.type === "CHALLENGE") {
      lastChallenge = event.data.payload?.challenge ?? null;
    } else if (typeof event?.data === "string") {
      try {
        const parsed = parseCastMessage(event.data);
        if (parsed.type === "CHALLENGE") lastChallenge = parsed.payload.challenge;
      } catch { /* main handler reports malformed messages */ }
    }
    return handleMessage(event);
  };

  function start() {
    if (started) return false;
    if (closed) throw new Error("CAST_RECEIVER_CLOSED");
    context.addCustomMessageListener(CAST_NAMESPACE, receive);
    const eventType = globalThis.cast?.framework?.system?.EventType?.SENDER_DISCONNECTED;
    if (eventType) context.addEventListener?.(eventType, () => detach("sender-disconnected"));
    context.start();
    started = true;
    context.sendCustomMessage(CAST_NAMESPACE, undefined, createCastMessage("HELLO", {
      receiverId, receiverVersion: 1,
    }));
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
      authenticated, started, closed,
    }),
  });
}
