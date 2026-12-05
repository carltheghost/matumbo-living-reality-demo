/**
 * QR relay SessionContract bridge. This uses the same M1 grant, handshake,
 * ViewContext and Lens Stage adapter contracts as Google Cast; only transport
 * framing differs. The relay never sees these payloads in plaintext.
 */
import { createEphemeralEndpointId } from "../cast/cast-protocol.js";

export function createQrRelayPresenter({
  transport, createSessionContract, ownerIdentity, room, worldProvider,
  cryptoProvider = globalThis.crypto, viewContextApi = null, objectIndexProvider = null,
  onState = null, onError = null, now = () => Date.now(),
} = {}) {
  if (!transport?.send || !transport?.subscribe || typeof createSessionContract !== "function") {
    throw new TypeError("QR presenter requires relay transport and SessionContract");
  }
  let state = "waiting-for-tv";
  let contract = null;
  let grant = null;
  let challenge = null;
  let receiverId = null;
  let context = null;
  let closed = false;
  let queue = Promise.resolve();

  const publish = (next, detail = null) => {
    state = next;
    try { onState?.({ state, detail, receiverId, sessionId: grant?.session?.sessionId ?? null }); } catch {}
  };
  const send = (type, payload) => transport.send(type, payload);
  const fail = (error) => {
    try { onError?.(error); } catch {}
    publish("error", String(error?.message ?? error));
  };

  const unsubscribe = transport.subscribe((message) => {
    queue = queue.then(async () => {
      if (closed) return;
      const payload = message.payload ?? {};
      if (message.type === "receiver.hello") {
        if (grant) throw new Error("QR_RECEIVER_ALREADY_PAIRED");
        receiverId = payload.receiverId;
        if (typeof receiverId !== "string" || !receiverId) throw new Error("QR_RECEIVER_ID_INVALID");
        const world = await worldProvider({ phase: "session-issue", receiverId });
        contract = createSessionContract({ endpointRole: "owner", identity: ownerIdentity, cryptoProvider, now });
        grant = await contract.issueSession({
          worldId: world.worldId, worldVersion: world.worldVersion, receiverId,
          endpoint: "presentation-api",
          binding: { method: "qr-relay", assurance: "ephemeral-key-possession", relayAudience: room },
          role: "presenter", permissions: { controlView: true, select: true, inspect: true },
        });
        await send("session.offer", { session: grant.session, pairingSecret: grant.pairingSecret });
        publish("handshaking");
      } else if (message.type === "session.accepted") {
        if (!grant || payload.sessionId !== grant.session.sessionId || challenge) throw new Error("QR_SESSION_ACCEPT_MISMATCH");
        challenge = contract.createHandshakeChallenge(grant.session.sessionId);
        await send("session.challenge", { sessionId: grant.session.sessionId, challenge });
      } else if (message.type === "receiver.proof") {
        if (!grant || !challenge) throw new Error("QR_PROOF_WITHOUT_CHALLENGE");
        await contract.verifyHandshakeProof(grant.session.sessionId, challenge, payload.proof);
        const proof = await contract.createHandshakeProof(grant.session.sessionId, challenge);
        await send("owner.proof", { sessionId: grant.session.sessionId, proof });
      } else if (message.type === "receiver.ack") {
        if (!grant || !challenge) throw new Error("QR_ACK_WITHOUT_CHALLENGE");
        await contract.verifyHandshakeAcknowledgment(grant.session.sessionId, challenge, payload.acknowledgment);
        await send("owner.acknowledged", { sessionId: grant.session.sessionId });
        publish("authenticated");
        const initial = await worldProvider({ phase: "presentation", session: grant.session, receiverId });
        let snapshot = initial.viewContext ?? initial;
        if (viewContextApi?.validateViewContextSnapshot) {
          const index = await objectIndexProvider?.(grant.session.worldVersion);
          snapshot = viewContextApi.validateViewContextSnapshot(snapshot, index ?? {});
        }
        if (snapshot.worldId !== grant.session.worldId || snapshot.worldVersion !== grant.session.worldVersion
            || snapshot.sessionId !== grant.session.sessionId) throw new Error("QR_VIEW_CONTEXT_BINDING_MISMATCH");
        context = snapshot;
        const command = await contract.createCommand(grant.session.sessionId, {
          commandId: cryptoProvider.randomUUID?.() ?? ("snapshot-" + now()),
          action: "view.snapshot", payload: { snapshot },
        });
        await send("presentation.command", { command });
      } else if (message.type === "command.result") {
        // The TV confirms whether the canonical Lens Stage adapter accepted the command.
        try { onState?.({ state, detail: payload }); } catch {}
      } else if (message.type === "relay.closed") {
        close("peer-disconnected");
      }
    }).catch(fail);
  });

  async function connect() {
    await transport.connect();
    publish("waiting-for-tv");
  }

  function enqueue(operation) {
    const task = queue.then(operation);
    queue = task.catch(fail);
    return task;
  }

  function selectObject(selectedObjectId) {
    return enqueue(async () => {
      if (state !== "authenticated" || !grant) throw new Error("QR_SESSION_NOT_AUTHENTICATED");
      let update = null;
      if (viewContextApi?.createViewContextUpdate) {
        const index = await objectIndexProvider?.(grant.session.worldVersion);
        update = viewContextApi.createViewContextUpdate(context, { selectedObjectId }, index ?? {});
      }
      const command = await contract.createCommand(grant.session.sessionId, {
        commandId: cryptoProvider.randomUUID?.() ?? ("select-" + now()),
        action: "view.select", payload: { selectedObjectId, update },
      });
      await send("presentation.command", { command });
      if (update && viewContextApi?.applyViewContextUpdate) {
        const index = await objectIndexProvider?.(grant.session.worldVersion);
        context = viewContextApi.applyViewContextUpdate(context, update, index ?? {});
      }
      return command.sequence;
    });
  }

  function updateView(update) {
    return enqueue(async () => {
      if (state !== "authenticated" || !grant) throw new Error("QR_SESSION_NOT_AUTHENTICATED");
      let next = update;
      if (viewContextApi?.applyViewContextUpdate) {
        const index = await objectIndexProvider?.(grant.session.worldVersion);
        next = viewContextApi.applyViewContextUpdate(context, update, index ?? {});
      }
      const command = await contract.createCommand(grant.session.sessionId, {
        commandId: cryptoProvider.randomUUID?.() ?? ("view-" + now()),
        action: "view.update", payload: { update: next },
      });
      await send("presentation.command", { command });
      if (viewContextApi?.applyViewContextUpdate) context = next;
      return command.sequence;
    });
  }

  async function close(reason = "presenter-closed") {
    if (closed) return;
    closed = true;
    unsubscribe();
    if (grant && contract) {
      try {
        const notice = await contract.createRevocationNotice(grant.session.sessionId, reason);
        await send("session.revoke", { notice });
        contract.revokeSession(grant.session.sessionId, reason);
      } catch {}
    }
    transport.close(reason);
    grant = null;
    context = null;
    publish("closed", reason);
  }

  return Object.freeze({ connect, updateView, selectObject, close, getSnapshot: () => ({ state, receiverId, sessionId: grant?.session?.sessionId ?? null }) });
}

export function createQrRelayReceiver({
  transport, createSessionContract, room, rendererAdapter,
  cryptoProvider = globalThis.crypto, viewContextApi = null, objectIndexProvider = null,
  onState = null, onError = null, now = () => Date.now(),
} = {}) {
  if (!transport?.send || !transport?.subscribe || typeof createSessionContract !== "function") {
    throw new TypeError("QR receiver requires relay transport and SessionContract");
  }
  if (!rendererAdapter?.attach || !rendererAdapter?.acceptSnapshot) {
    throw new TypeError("The canonical Lens Stage adapter is required");
  }
  const receiverId = createEphemeralEndpointId("relay", cryptoProvider);
  let contract = null;
  let session = null;
  let challenge = null;
  let context = null;
  let authenticated = false;
  let expiryTimer = null;
  let closed = false;
  let queue = Promise.resolve();

  const publish = (state, detail = null) => { try { onState?.({ state, detail, receiverId, sessionId: session?.sessionId ?? null }); } catch {} };
  const fail = async (error) => {
    try { onError?.(error); } catch {}
    publish("error", String(error?.message ?? error));
    if (!authenticated) await detach("pairing-failed");
  };
  const send = (type, payload) => transport.send(type, payload);

  const unsubscribe = transport.subscribe((message) => {
    queue = queue.then(async () => {
      if (closed) return;
      const payload = message.payload ?? {};
      if (message.type === "session.offer") {
        if (session) throw new Error("QR_SESSION_ALREADY_BOUND");
        contract = createSessionContract({ endpointRole: "receiver", identity: receiverId, cryptoProvider, now });
        session = await contract.acceptSession({ session: payload.session, pairingSecret: payload.pairingSecret });
        expiryTimer = setTimeout(() => { void detach("session-expired"); }, Math.max(0, session.expiresAt - now()));
        if (session.endpoint !== "presentation-api" || session.receiverId !== receiverId
            || session.binding?.method !== "qr-relay" || session.binding?.assurance !== "ephemeral-key-possession"
            || session.binding?.relayAudience !== room) throw new Error("QR_SESSION_BINDING_MISMATCH");
        await send("session.accepted", { sessionId: session.sessionId });
        publish("handshaking");
      } else if (message.type === "session.challenge") {
        if (!session || payload.sessionId !== session.sessionId || challenge) throw new Error("QR_CHALLENGE_INVALID");
        challenge = payload.challenge;
        const proof = await contract.createHandshakeProof(session.sessionId, challenge);
        await send("receiver.proof", { sessionId: session.sessionId, proof });
      } else if (message.type === "owner.proof") {
        if (!session || !challenge) throw new Error("QR_OWNER_PROOF_WITHOUT_CHALLENGE");
        await contract.verifyHandshakeProof(session.sessionId, challenge, payload.proof);
        const grant = contract.assertCanRender(session.sessionId);
        const acknowledgment = await contract.createHandshakeAcknowledgment(session.sessionId, challenge);
        await rendererAdapter.attach({ session: grant, receiverId, mode: "presenter", readOnly: true });
        await send("receiver.ack", { sessionId: session.sessionId, acknowledgment });
      } else if (message.type === "owner.acknowledged") {
        if (!session || payload.sessionId !== session.sessionId) throw new Error("QR_OWNER_ACK_MISMATCH");
        authenticated = true;
        publish("authenticated");
      } else if (message.type === "presentation.command") {
        if (!authenticated || !session) throw new Error("QR_HANDSHAKE_REQUIRED");
        const receipt = await contract.authorizeCommand(payload.command);
        const command = payload.command;
        if (command.action === "view.snapshot") {
          let snapshot = command.payload.snapshot;
          if (viewContextApi?.validateViewContextSnapshot) {
            const index = await objectIndexProvider?.(session.worldVersion);
            snapshot = viewContextApi.validateViewContextSnapshot(snapshot, index ?? {});
          }
          if (snapshot.worldId !== session.worldId || snapshot.worldVersion !== session.worldVersion
              || snapshot.sessionId !== session.sessionId) throw new Error("QR_VIEW_CONTEXT_BINDING_MISMATCH");
          await rendererAdapter.acceptSnapshot(snapshot, receipt);
          context = snapshot;
        } else if (command.action === "view.update") {
          let update = command.payload.update;
          if (viewContextApi?.applyViewContextUpdate) {
            const index = await objectIndexProvider?.(session.worldVersion);
            update = viewContextApi.applyViewContextUpdate(context, update, index ?? {});
          }
          await rendererAdapter.applyViewUpdate?.(update, receipt);
          if (viewContextApi?.applyViewContextUpdate) context = update;
        } else if (command.action === "view.select") {
          let update = command.payload.update ?? null;
          if (viewContextApi?.createViewContextUpdate && viewContextApi?.applyViewContextUpdate) {
            const index = await objectIndexProvider?.(session.worldVersion);
            update ??= viewContextApi.createViewContextUpdate(context, {
              selectedObjectId: command.payload.selectedObjectId ?? null,
            }, index ?? {});
            update = viewContextApi.applyViewContextUpdate(context, update, index ?? {});
          }
          await rendererAdapter.selectObject?.(command.payload.selectedObjectId, receipt, update);
          if (update && viewContextApi?.applyViewContextUpdate) context = update;
        }
        await send("command.result", { commandId: receipt.commandId, authorized: true, presentationReady: true });
      } else if (message.type === "session.revoke") {
        await contract.applyRevocationNotice(payload.notice);
        await detach("presenter-revoked");
      }
    }).catch(fail);
  });

  async function connect() {
    await transport.connect();
    await send("receiver.hello", { receiverId });
    publish("waiting-for-presenter");
  }

  async function detach(reason = "disconnected") {
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
    authenticated = false;
    try { await rendererAdapter.detach?.({ reason, session }); } catch {}
    session = null;
    context = null;
    contract = null;
    publish("disconnected", reason);
  }

  async function close(reason = "receiver-closed") {
    if (closed) return;
    closed = true;
    unsubscribe();
    await detach(reason);
    transport.close(reason);
  }

  return Object.freeze({ connect, close, getSnapshot: () => ({ receiverId, sessionId: session?.sessionId ?? null, authenticated, closed }) });
}
