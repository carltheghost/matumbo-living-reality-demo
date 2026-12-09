/**
 * Platform endpoint adapters for the canonical ObjectSpace presentation.
 * Google Cast and Presentation API are real browser/platform integrations.
 * QR relay requires an authenticated hosted relay client; no PC listener is
 * opened and this module deliberately does not invent a relay service.
 */
const freeze=v=>Object.freeze(v);

function bindSnapshotToReceiver(snapshot, sessionId, receiverId) {
  const presenterId = snapshot.presenterId ?? snapshot.viewContext?.presenterId ?? "phone";
  const viewContext = snapshot.viewContext && typeof snapshot.viewContext === "object"
    ? freeze({ ...snapshot.viewContext, sessionId, presenterId, receiverId })
    : snapshot.viewContext;
  return freeze({ ...snapshot, sessionId, presenterId, receiverId, ...(viewContext ? { viewContext } : {}) });
}

export function createGoogleCastSenderAdapter({
  applicationId, namespace = 'urn:x-cast:com.matumbo.objectspace.v1',
  castRoot = globalThis.cast, onStatus = () => {}, receiverId = 'cast-receiver',
  acknowledgementTimeoutMs = 60000, connectTimeoutMs = 15000, disconnectTimeoutMs = 15000,
} = {}) {
  if (typeof applicationId !== 'string' || !applicationId.trim()) throw new TypeError('Registered Google Cast application ID required');
  const framework = castRoot?.framework, context = framework?.CastContext?.getInstance?.();
  const eventType = framework?.CastContextEventType?.SESSION_STATE_CHANGED;
  if (!context || !eventType || typeof context.addEventListener !== 'function' || typeof context.removeEventListener !== 'function') {
    throw new Error('GOOGLE_CAST_SDK_LIFECYCLE_UNAVAILABLE');
  }
  if (![acknowledgementTimeoutMs, connectTimeoutMs, disconnectTimeoutMs].every(value => Number.isFinite(value) && value > 0)) {
    throw new TypeError('GOOGLE_CAST_TIMEOUT_INVALID');
  }
  context.setOptions({ receiverApplicationId: applicationId, autoJoinPolicy: framework.AutoJoinPolicy?.ORIGIN_SCOPED });
  const states = framework.SessionState;
  if (!states?.SESSION_STARTED || !states?.SESSION_RESUMED || !states?.SESSION_ENDED || !states?.NO_SESSION) {
    throw new Error('GOOGLE_CAST_SESSION_STATES_UNAVAILABLE');
  }
  let session = null, sessionId = null, generation = 0, pending = null, pendingAck = null;
  let phase = 'idle', worldSynced = false, appliedRevision = null, appliedDigest = null;
  let removeListeners = null, cancelConnectWait = null, stoppingSession = null, closing = null, stopUnconfirmed = false, ambiguousStop = false;
  const observers = new Set();
  const activeState = target => [states.SESSION_STARTED, states.SESSION_RESUMED].includes(target?.getSessionState?.());
  const connected = () => Boolean(session && sessionId && context.getCurrentSession() === session
    && activeState(session) && String(session.getSessionId?.() ?? '') === sessionId);
  const getSnapshot = () => freeze({ connected: connected(), sessionId: connected() ? sessionId : null, receiverId,
    phase, worldSynced: connected() && worldSynced, appliedRevision, appliedDigest,
    pending: Boolean(pending || pendingAck), stopUnconfirmed });
  function report(value) {
    phase = value.state;
    const status = freeze({ ...getSnapshot(), ...value });
    for (const observer of [onStatus, ...observers]) try { observer(status); } catch {}
  }
  function finishAck(error) {
    const waiting = pendingAck; if (!waiting) return;
    pendingAck = null; clearTimeout(waiting.timer); worldSynced = !error;
    if (error) { report({ state: 'sync-failed', reason: error.message }); waiting.reject(error); return; }
    appliedRevision = waiting.snapshot.viewRevision; appliedDigest = waiting.snapshot.contentDigest;
    const receipt = freeze({ applied: true, sessionId, receiverId, presenterId: waiting.snapshot.presenterId,
      viewRevision: appliedRevision, contentDigest: appliedDigest });
    report({ state: 'world-synced', viewRevision: appliedRevision }); waiting.resolve(receipt);
  }
  function clear() {
    finishAck(new Error('GOOGLE_CAST_RECEIVER_DISCONNECTED'));
    try { removeListeners?.(); } catch {} removeListeners = null;
    session = null; sessionId = null; worldSynced = false; appliedRevision = null; appliedDigest = null;
  }
  function receive(messageNamespace, data, target, attempt) {
    if (messageNamespace !== namespace || session !== target || attempt !== generation || !connected() || !pendingAck) return;
    let message;
    try { if (typeof data === 'string' && data.length > 4096) return; message = typeof data === 'string' ? JSON.parse(data) : data; } catch { return; }
    const snapshot = pendingAck.snapshot;
    if (!message || !['matumbo:presentation-applied', 'matumbo:presentation-rejected'].includes(message.type)
      || message.sessionId !== sessionId || message.receiverId !== receiverId || message.presenterId !== snapshot.presenterId
      || message.viewRevision !== snapshot.viewRevision || message.contentDigest !== snapshot.contentDigest) return;
    finishAck(message.type === 'matumbo:presentation-applied' ? null : new Error('GOOGLE_CAST_WORLD_APPLICATION_REJECTED'));
  }
  function attach(target, attempt) {
    if (!target || !['getSessionId', 'getSessionState', 'addMessageListener', 'removeMessageListener', 'sendMessage'].every(name => typeof target[name] === 'function')) {
      throw new Error('GOOGLE_CAST_SESSION_UNUSABLE');
    }
    const id = String(target.getSessionId() ?? '');
    if (!id || !activeState(target) || context.getCurrentSession() !== target) throw new Error('GOOGLE_CAST_SESSION_NOT_ESTABLISHED');
    session = target; sessionId = id;
    const message = (channel, data) => receive(channel, data, target, attempt);
    const changed = () => {
      if (session !== target || attempt !== generation || connected()) return;
      clear(); report({ state: 'disconnected' });
    };
    removeListeners = () => { target.removeMessageListener(namespace, message); context.removeEventListener(eventType, changed); };
    target.addMessageListener(namespace, message); context.addEventListener(eventType, changed);
    report({ state: 'connected', sessionId });
  }
  async function closeTarget(target) {
    if (!target) return;
    if (closing?.target === target) return closing.promise;
    stoppingSession = target;
    const ended = () => context.getCurrentSession() !== target
      || [states.SESSION_ENDED, states.NO_SESSION].includes(target.getSessionState?.());
    if (ended()) { stoppingSession = null; stopUnconfirmed = false; return; }
    const closingTask = new Promise((resolve, reject) => {
      let timer, done = false;
      const finish = error => { if (done) return; done = true; clearTimeout(timer); context.removeEventListener(eventType, changed); error ? reject(error) : resolve(); };
      const changed = () => { if (ended()) finish(); };
      context.addEventListener(eventType, changed);
      timer = setTimeout(() => finish(new Error('GOOGLE_CAST_STOP_UNCONFIRMED')), disconnectTimeoutMs);
      try {
        const stopping = typeof target.endSession === 'function' ? target.endSession(true)
          : context.getCurrentSession() === target && typeof context.endCurrentSession === 'function' ? context.endCurrentSession(true)
          : Promise.reject(new Error('GOOGLE_CAST_STOP_UNAVAILABLE'));
        Promise.resolve(stopping).then(changed, finish); changed();
      } catch (error) { finish(error); }
    });
    const closingToken = { target, promise: closingTask }; closing = closingToken;
    try { await closingTask; if (stoppingSession === target) stoppingSession = null; stopUnconfirmed = false; }
    catch (error) { stopUnconfirmed = true; report({ state: 'stop-unconfirmed', reason: 'GOOGLE_CAST_STOP_UNCONFIRMED' }); throw error; }
    finally { if (closing === closingToken) closing = null; }
  }
  function connect() {
    if (stopUnconfirmed || stoppingSession) return Promise.reject(new Error('GOOGLE_CAST_STOP_UNCONFIRMED'));
    if (connected()) return Promise.resolve(true);
    if (pending) return pending;
    clear(); const attempt = ++generation;
    let requested, ownedTarget = context.getCurrentSession();
    // Capture the SDK event's exact session while the chooser is pending.
    // A later current session can belong to another platform interaction.
    const observed = event => {
      const candidate = event?.session;
      if (!ownedTarget && candidate && [states.SESSION_STARTING, states.SESSION_STARTED, states.SESSION_RESUMED]
        .includes(event.sessionState ?? candidate.getSessionState?.())) ownedTarget = candidate;
    };
    context.addEventListener(eventType, observed);
    // The real chooser starts in the explicit user-activation turn.
    try { requested = ownedTarget ?? context.requestSession(); }
    catch (error) { context.removeEventListener(eventType, observed); report({ state: 'failed', reason: 'GOOGLE_CAST_SESSION_REQUEST_FAILED' }); return Promise.reject(error); }
    let target = ownedTarget;
    const task = Promise.resolve(requested).then(async () => {
      target = ownedTarget ?? (attempt === generation ? context.getCurrentSession() : null);
      if (attempt !== generation) {
        if (!target && context.getCurrentSession()) {
          ambiguousStop = true; stopUnconfirmed = true;
          report({ state: 'stop-unconfirmed', reason: 'GOOGLE_CAST_CANCELED_SESSION_NOT_IDENTIFIED' });
        }
        throw new Error('GOOGLE_CAST_CONNECT_CANCELED');
      }
      if (target && context.getCurrentSession() !== target) throw new Error('GOOGLE_CAST_SESSION_REPLACED');
      if (!activeState(target)) await new Promise((resolve, reject) => {
        let timer, done = false;
        const finish = error => { if (done) return; done = true; clearTimeout(timer); context.removeEventListener(eventType, changed); if (cancelConnectWait === finish) cancelConnectWait = null; error ? reject(error) : resolve(); };
        const changed = () => {
          const current = context.getCurrentSession();
          if (!target) target = ownedTarget ?? current;
          if (target && current !== target) { finish(new Error('GOOGLE_CAST_SESSION_REPLACED')); return; }
          if (attempt !== generation) finish(new Error('GOOGLE_CAST_CONNECT_CANCELED'));
          else if (activeState(target)) finish();
          else if ([states.SESSION_ENDED, states.SESSION_START_FAILED, states.NO_SESSION].includes(context.getSessionState?.())) finish(new Error('GOOGLE_CAST_SESSION_NOT_ESTABLISHED'));
        };
        cancelConnectWait = finish; context.addEventListener(eventType, changed);
        timer = setTimeout(() => finish(new Error('GOOGLE_CAST_CONNECT_TIMEOUT')), connectTimeoutMs); changed();
      });
      if (attempt !== generation) throw new Error('GOOGLE_CAST_CONNECT_CANCELED');
      attach(target, attempt);
      if (attempt !== generation || !connected()) throw new Error('GOOGLE_CAST_RECEIVER_DISCONNECTED');
      return true;
    }).catch(async error => {
      if (session === target) clear();
      try { await closeTarget(target); } catch (closeError) { error.cleanupError = String(closeError?.message ?? closeError); }
      if (attempt === generation) report({ state: stopUnconfirmed ? 'stop-unconfirmed' : 'failed', reason: error.message });
      throw error;
    }).finally(() => { context.removeEventListener(eventType, observed); if (pending === task) { pending = null; report({ state: phase }); } });
    pending = task; report({ state: 'connecting' }); return task;
  }
  async function send(snapshot, type) {
    if (!connected()) throw new Error('GOOGLE_CAST_RECEIVER_DISCONNECTED');
    if (snapshot?.sessionId !== sessionId || snapshot.receiverId !== receiverId
      || snapshot.viewContext?.sessionId !== sessionId || snapshot.viewContext?.receiverId !== receiverId
      || snapshot.viewContext?.presenterId !== snapshot.presenterId) throw new Error('GOOGLE_CAST_RECEIVER_BINDING_MISMATCH');
    if (!Number.isSafeInteger(snapshot.viewRevision) || snapshot.viewRevision < 0 || typeof snapshot.contentDigest !== 'string' || !snapshot.contentDigest) {
      throw new Error('GOOGLE_CAST_SNAPSHOT_IDENTITY_REQUIRED');
    }
    if (pendingAck) throw new Error('GOOGLE_CAST_UPDATE_PENDING');
    worldSynced = false; const target = session, attempt = generation;
    return new Promise((resolve, reject) => {
      const waiting = { snapshot, resolve, reject, timer: null }; pendingAck = waiting;
      waiting.timer = setTimeout(() => { if (pendingAck === waiting) finishAck(new Error('GOOGLE_CAST_ACKNOWLEDGEMENT_TIMEOUT')); }, acknowledgementTimeoutMs);
      report({ state: 'synchronizing', viewRevision: snapshot.viewRevision });
      if (pendingAck !== waiting) return;
      if (attempt !== generation || session !== target || !connected()) { finishAck(new Error('GOOGLE_CAST_RECEIVER_DISCONNECTED')); return; }
      try { Promise.resolve(target.sendMessage(namespace, { type, snapshot })).catch(() => { if (pendingAck === waiting && attempt === generation && session === target) finishAck(new Error('GOOGLE_CAST_SNAPSHOT_SEND_FAILED')); }); }
      catch { if (pendingAck === waiting && attempt === generation && session === target) finishAck(new Error('GOOGLE_CAST_SNAPSHOT_SEND_FAILED')); }
    });
  }
  return freeze({ id: receiverId, requiresExplicitConnection: true,
    async bindSnapshot(snapshot) { if (!connected()) throw new Error('GOOGLE_CAST_RECEIVER_DISCONNECTED'); return bindSnapshotToReceiver(snapshot, sessionId, receiverId); },
    async verifyBinding(_base, bound) { return Boolean(connected() && sessionId === bound?.sessionId && bound.receiverId === receiverId); },
    publishSnapshot: snapshot => send(snapshot, 'snapshot'), publishUpdate: snapshot => send(snapshot, 'update'),
    async disconnect() {
      ++generation; cancelConnectWait?.(new Error('GOOGLE_CAST_CONNECT_CANCELED'));
      const target = session ?? stoppingSession; clear(); report({ state: 'disconnecting' });
      try {
        if (ambiguousStop && context.getCurrentSession()) throw new Error('GOOGLE_CAST_STOP_UNCONFIRMED');
        await closeTarget(target); ambiguousStop = false; stopUnconfirmed = false; report({ state: 'disconnected' });
      }
      catch (error) { stopUnconfirmed = true; report({ state: 'stop-unconfirmed', reason: 'GOOGLE_CAST_STOP_UNCONFIRMED' }); throw error; }
    },
    reconnect: connect, connect, getSnapshot,
    subscribeStatus(listener) { if (typeof listener !== 'function') throw new TypeError('GOOGLE_CAST_STATUS_LISTENER_REQUIRED'); observers.add(listener); return () => observers.delete(listener); },
  });
}

export function createGoogleCastReceiverAdapter({
  receiverContext=globalThis.cast?.framework?.CastReceiverContext?.getInstance?.(),
  namespace="urn:x-cast:com.matumbo.objectspace.v1",validateSnapshot,onSnapshot=()=>{},onStatus=()=>{},
}={}) {
  if(!receiverContext||typeof receiverContext.addCustomMessageListener!=="function"
    ||typeof receiverContext.sendCustomMessage!=="function"||typeof validateSnapshot!=="function") {
    throw new TypeError("Google Cast receiver context, message sender and snapshot validator required");
  }
  let started=false,closed=false,pinnedSenderId=null,pinnedSessionId=null,messageQueue=Promise.resolve();
  const report=value=>{if(!closed)try{onStatus(value);}catch{}};
  function authenticatedSender(senderId){
    if(!senderId)throw new Error("CAST_AUTHENTICATED_SENDER_ID_REQUIRED");
    if(typeof receiverContext.getSenders!=="function")throw new Error("CAST_RECEIVER_SENDER_DIRECTORY_UNAVAILABLE");
    const senders=receiverContext.getSenders();
    if(!Array.isArray(senders))throw new Error("CAST_RECEIVER_SENDER_DIRECTORY_UNAVAILABLE");
    const sender=senders.find(value=>(value?.senderId??value?.id)===senderId);
    if(!sender)throw new Error("CAST_SENDER_NOT_IN_AUTHENTICATED_RECEIVER_SESSION");
    return sender;
  }
  function canReply(senderId,sessionId){
    if(closed||pinnedSenderId!==senderId||pinnedSessionId!==sessionId)return false;
    try{return Boolean(authenticatedSender(senderId));}catch{return false;}
  }
  function reply(type,snapshot,senderId){
    receiverContext.sendCustomMessage(namespace,senderId,{type,sessionId:snapshot.sessionId,
      receiverId:snapshot.receiverId,presenterId:snapshot.presenterId,
      viewRevision:snapshot.viewRevision,contentDigest:snapshot.contentDigest});
  }
  async function receive(event){
    if(closed)return false;
    const message=event?.data;
    if(!message||!["snapshot","update"].includes(message.type))return false;
    const senderId=typeof event?.senderId==="string"?event.senderId:"";
    let boundSnapshot=null;
    try {
      const sender=authenticatedSender(senderId);
      const sessionId=typeof message.snapshot?.sessionId==="string"?message.snapshot.sessionId:"";
      if(!sessionId)throw new Error("CAST_PRESENTATION_SESSION_ID_REQUIRED");
      if(pinnedSenderId&&(pinnedSenderId!==senderId||pinnedSessionId!==sessionId)) {
        throw new Error("CAST_RECEIVER_SESSION_REBIND_REQUIRES_NEW_RECEIVER");
      }
      const snapshot=await validateSnapshot(message.snapshot,{
        transport:"cast",senderId,sessionId,authenticatedSender:sender,receiverContext,
      });
      if(closed)return false;
      authenticatedSender(senderId);
      if(snapshot?.sessionId!==sessionId||snapshot?.receiverId!=="cast-receiver"
        ||snapshot?.viewContext?.sessionId!==sessionId
        ||snapshot?.viewContext?.receiverId!=="cast-receiver"
        ||snapshot?.viewContext?.presenterId!==snapshot?.presenterId) {
        throw new Error("CAST_RECEIVER_SNAPSHOT_SESSION_BINDING_MISMATCH");
      }
      if(typeof snapshot.presenterId!=="string"||!snapshot.presenterId
        ||!Number.isSafeInteger(snapshot.viewRevision)||snapshot.viewRevision<0
        ||typeof snapshot.contentDigest!=="string"||!snapshot.contentDigest) {
        throw new Error("CAST_SNAPSHOT_IDENTITY_REQUIRED");
      }
      pinnedSenderId=senderId;pinnedSessionId=sessionId;boundSnapshot=snapshot;
      const receipt=await onSnapshot(snapshot,{senderId,sessionId,transport:"cast",authenticated:true,type:message.type});
      if(!canReply(senderId,sessionId))return false;
      // A transport send or fallback render is not an application receipt.
      if(receipt?.applied!==true||receipt.viewRevision!==snapshot.viewRevision||receipt.contentDigest!==snapshot.contentDigest) {
        throw new Error("CAST_WORLD_APPLICATION_NOT_CONFIRMED");
      }
      reply("matumbo:presentation-applied",snapshot,senderId);
      report({state:"snapshot-accepted",revision:snapshot.viewRevision,senderId,sessionId});
      report({state:"world-applied",revision:snapshot.viewRevision,senderId,sessionId});
      return true;
    } catch(error) {
      report({state:"rejected",reason:String(error?.message??error)});
      if(boundSnapshot&&canReply(senderId,boundSnapshot.sessionId))try{
        reply("matumbo:presentation-rejected",boundSnapshot,senderId);
      }catch{}
      return false;
    }
  }
  // Serial validation/application keeps the original sender/session pin stable
  // and prevents a newer view from superseding an unacknowledged frame request.
  const listener=event=>{
    if(closed)return Promise.resolve(false);
    messageQueue=messageQueue.then(()=>receive(event)).catch(()=>false);
    return messageQueue;
  };
  function start(){
    if(started||closed)return;
    receiverContext.addCustomMessageListener(namespace,listener);
    receiverContext.start();started=true;report({state:"receiver-ready"});
  }
  function destroy(){
    if(closed)return;closed=true;
    try{receiverContext.removeCustomMessageListener?.(namespace,listener);}catch{}
    try{receiverContext.stop?.();}catch{}
    pinnedSenderId=null;pinnedSessionId=null;
  }
  return Object.freeze({
    start,destroy,
    getSnapshot:()=>freeze({started,closed,namespace,senderId:pinnedSenderId,sessionId:pinnedSessionId}),
  });
}

export function createPresentationApiSenderAdapter({
  url,PresentationRequestRoot=globalThis.PresentationRequest,id="presentation-projector",onStatus=()=>{},
  // Covers bounded cold receiver boot (45s), application (8s) and transport.
  connectTimeoutMs=15000,acknowledgementTimeoutMs=60000,
}={}) {
  let receiverUrl;
  try { receiverUrl=new URL(url); } catch {}
  if(receiverUrl?.protocol!=="https:"||receiverUrl.username||receiverUrl.password
    ||typeof PresentationRequestRoot!=="function")throw new Error("PRESENTATION_API_OR_SECURE_RECEIVER_URL_UNAVAILABLE");
  if(![connectTimeoutMs,acknowledgementTimeoutMs].every(value=>Number.isFinite(value)&&value>0))throw new TypeError("PRESENTATION_TIMEOUT_INVALID");
  let connection=null,sessionId=null,pending=null,generation=0,disposeListeners=null,cancelWait=null;
  let phase="idle",pendingAck=null,worldSynced=false,appliedRevision=null,appliedDigest=null,stopUnconfirmed=false;
  const observers=new Set();
  const connected=()=>Boolean(connection?.state==="connected"&&sessionId&&String(connection.id??"")===sessionId);
  const getSnapshot=()=>freeze({connected:connected(),sessionId:connected()?sessionId:null,receiverId:id,
    phase,worldSynced:connected()&&worldSynced,appliedRevision,appliedDigest,pending:Boolean(pending),stopUnconfirmed});
  function report(value){
    phase=value.state;
    const status=freeze({...getSnapshot(),...value});
    for(const observer of [onStatus,...observers])try{observer(status);}catch{/* UI observers cannot corrupt transport state. */}
  }
  function terminate(conn){
    if(!conn||conn.state==="terminated")return true;
    try { if(typeof conn.terminate==="function"){conn.terminate();return true;} } catch {}
    try { conn.close?.(); } catch {}
    stopUnconfirmed=true;
    return false;
  }
  function finishAck(error){
    const waiting=pendingAck;if(!waiting)return;
    pendingAck=null;clearTimeout(waiting.timer);worldSynced=!error;
    if(error){report({state:"sync-failed",reason:error.message});waiting.reject(error);return;}
    appliedRevision=waiting.snapshot.viewRevision;appliedDigest=waiting.snapshot.contentDigest;
    const receipt=freeze({applied:true,viewRevision:appliedRevision,contentDigest:appliedDigest,sessionId,receiverId:id});
    report({state:"world-synced",viewRevision:appliedRevision});waiting.resolve(receipt);
  }
  function clear({end=false}={}){
    const old=connection;
    finishAck(new Error("PRESENTATION_RECEIVER_DISCONNECTED"));
    connection=null;sessionId=null;worldSynced=false;appliedRevision=null;appliedDigest=null;
    disposeListeners?.();disposeListeners=null;
    if(end)terminate(old);
  }
  function receive(event,conn,attempt){
    if(connection!==conn||attempt!==generation||!connected()||!pendingAck)return;
    let message;
    try { if(typeof event?.data==="string"&&event.data.length>4096)return;message=typeof event?.data==="string"?JSON.parse(event.data):event?.data; } catch {return;}
    const snapshot=pendingAck.snapshot;
    if(!message||!["matumbo:presentation-applied","matumbo:presentation-rejected"].includes(message.type)
      ||message.sessionId!==sessionId||message.receiverId!==id||message.presenterId!==snapshot.presenterId
      ||message.viewRevision!==snapshot.viewRevision||message.contentDigest!==snapshot.contentDigest)return;
    finishAck(message.type==="matumbo:presentation-applied"?null:new Error("PRESENTATION_WORLD_APPLICATION_REJECTED"));
  }
  function connect(){
    if(stopUnconfirmed)return Promise.reject(new Error("PRESENTATION_STOP_UNCONFIRMED"));
    if(connected())return Promise.resolve(true);
    if(pending)return pending;
    clear({end:true});
    if(stopUnconfirmed){report({state:"stop-unconfirmed"});return Promise.reject(new Error("PRESENTATION_STOP_UNCONFIRMED"));}
    const attempt=++generation;
    let started;
    // Keep the platform picker inside the explicit button activation.
    try{started=new PresentationRequestRoot([receiverUrl.href]).start();}
    catch(error){report({state:"failed",reason:"PRESENTATION_START_FAILED"});return Promise.reject(error);}
    const task=Promise.resolve(started).then(async conn=>{
      if(attempt!==generation){terminate(conn);if(stopUnconfirmed)report({state:"stop-unconfirmed"});throw new Error("PRESENTATION_CONNECT_CANCELED");}
      if(!conn?.id||typeof conn.addEventListener!=="function"||typeof conn.send!=="function"){
        terminate(conn);throw new Error("PRESENTATION_CONNECTION_UNUSABLE");
      }
      connection=conn;
      const disconnected=()=>{
        if(connection!==conn||attempt!==generation)return;
        cancelWait?.(new Error("PRESENTATION_RECEIVER_DISCONNECTED"));
        clear();report({state:"disconnected"});
      };
      const message=event=>receive(event,conn,attempt);
      conn.addEventListener("close",disconnected);conn.addEventListener("terminate",disconnected);conn.addEventListener("message",message);
      disposeListeners=()=>{
        conn.removeEventListener?.("close",disconnected);conn.removeEventListener?.("terminate",disconnected);conn.removeEventListener?.("message",message);
      };
      if(conn.state==="connecting")await new Promise((resolve,reject)=>{
        let timer,settled=false;
        const finish=error=>{
          if(settled)return;settled=true;clearTimeout(timer);conn.removeEventListener?.("connect",onConnect);
          if(cancelWait===finish)cancelWait=null;error?reject(error):resolve();
        };
        const onConnect=()=>{if(conn.state==="connected")finish();};
        cancelWait=finish;conn.addEventListener("connect",onConnect);
        timer=setTimeout(()=>finish(new Error("PRESENTATION_CONNECT_TIMEOUT")),connectTimeoutMs);
        if(conn.state==="connected")finish();else if(conn.state!=="connecting")finish(new Error("PRESENTATION_RECEIVER_DISCONNECTED"));
      });
      if(attempt!==generation||connection!==conn||conn.state!=="connected")throw new Error("PRESENTATION_RECEIVER_DISCONNECTED");
      sessionId=String(conn.id);report({state:"connected",sessionId});return true;
    }).catch(error=>{
      if(attempt===generation){clear({end:true});report({state:stopUnconfirmed?"stop-unconfirmed":"failed",reason:"PRESENTATION_CONNECTION_FAILED"});}
      throw error;
    }).finally(()=>{if(pending===task){pending=null;report({state:phase});}});
    pending=task;report({state:"connecting"});return task;
  }
  async function send(snapshot){
    if(!connected())throw new Error("PRESENTATION_RECEIVER_DISCONNECTED");
    if(snapshot?.sessionId!==sessionId||snapshot?.receiverId!==id||snapshot?.viewContext?.sessionId!==sessionId
      ||snapshot?.viewContext?.receiverId!==id||snapshot?.viewContext?.presenterId!==snapshot.presenterId)
      throw new Error("PRESENTATION_RECEIVER_BINDING_MISMATCH");
    if(!Number.isSafeInteger(snapshot.viewRevision)||snapshot.viewRevision<0||typeof snapshot.contentDigest!=="string"||!snapshot.contentDigest)
      throw new Error("PRESENTATION_SNAPSHOT_IDENTITY_REQUIRED");
    if(pendingAck)throw new Error("PRESENTATION_UPDATE_PENDING");
    worldSynced=false;
    return new Promise((resolve,reject)=>{
      const waiting={snapshot,resolve,reject,timer:null};pendingAck=waiting;
      waiting.timer=setTimeout(()=>{if(pendingAck===waiting)finishAck(new Error("PRESENTATION_ACKNOWLEDGEMENT_TIMEOUT"));},acknowledgementTimeoutMs);
      report({state:"synchronizing",viewRevision:snapshot.viewRevision});
      try{connection.send(JSON.stringify(snapshot));}catch{finishAck(new Error("PRESENTATION_SNAPSHOT_SEND_FAILED"));}
    });
  }
  return Object.freeze({
    id,
    requiresExplicitConnection:true,
    // Background world changes must never open a browser chooser.
    async bindSnapshot(snapshot){if(!connected())throw new Error("PRESENTATION_RECEIVER_DISCONNECTED");return bindSnapshotToReceiver(snapshot,sessionId,id);},
    async verifyBinding(_base,bound){return Boolean(connected()&&sessionId===bound?.sessionId&&bound.receiverId===id);},
    publishSnapshot:send,publishUpdate:send,
    async disconnect(){++generation;cancelWait?.(new Error("PRESENTATION_CONNECT_CANCELED"));clear({end:true});report({state:stopUnconfirmed?"stop-unconfirmed":"disconnected"});},
    reconnect:connect,connect,getSnapshot,
    subscribeStatus(listener){if(typeof listener!=="function")throw new TypeError("PRESENTATION_STATUS_LISTENER_REQUIRED");observers.add(listener);return()=>observers.delete(listener);},
  });
}

export async function createPresentationApiReceiverAdapter({
  navigatorRoot=globalThis.navigator,validateSnapshot,onSnapshot=()=>{},onStatus=()=>{},
}={}) {
  if(!navigatorRoot?.presentation?.receiver?.connectionList||typeof validateSnapshot!=="function") {
    throw new Error("PRESENTATION_RECEIVER_CONTEXT_UNAVAILABLE");
  }
  const list=await navigatorRoot.presentation.receiver.connectionList;
  const connections=new Map();
  let pinnedConnection=null,disposed=false,messageQueue=Promise.resolve();
  const report=value=>{try{onStatus(value);}catch{}};
  const handle=connection=>{
    if(disposed||!connection||typeof connection.addEventListener!=="function"||connections.has(connection))return;
    const receive=async event=>{
      if(disposed||!connections.has(connection))return;
      let snapshot=null;
      try {
        if(connection.state!=="connected")throw new Error("PRESENTATION_RECEIVER_CONNECTION_NOT_CONNECTED");
        const connectionId=String(connection.id??"");
        if(!connectionId)throw new Error("PRESENTATION_RECEIVER_CONNECTION_ID_REQUIRED");
        if(pinnedConnection&&pinnedConnection!==connection) {
          throw new Error("PRESENTATION_RECEIVER_SESSION_REBIND_REQUIRES_NEW_RECEIVER");
        }
        const raw=typeof event.data==="string"?JSON.parse(event.data):event.data;
        snapshot=await validateSnapshot(raw,{
          transport:"presentation",connectionId,sessionId:connectionId,connection,
        });
        if(disposed||!connections.has(connection)||connection.state!=="connected")return;
        if(snapshot?.sessionId!==connectionId||snapshot?.receiverId!=="presentation-projector"
          ||snapshot?.viewContext?.sessionId!==connectionId
          ||snapshot?.viewContext?.receiverId!=="presentation-projector") {
          throw new Error("PRESENTATION_RECEIVER_SNAPSHOT_SESSION_BINDING_MISMATCH");
        }
        pinnedConnection=connection;
        const receipt=await onSnapshot(snapshot,{
          connectionId,sessionId:connectionId,transport:"presentation",authenticated:true,connection,
        });
        if(disposed||!connections.has(connection)||connection.state!=="connected"||pinnedConnection!==connection)return;
        report({state:"snapshot-accepted",revision:snapshot.viewRevision,connectionId});
        // Receipt means the canonical renderer applied this exact snapshot;
        // acceptance by the transport alone is deliberately insufficient.
        if(receipt?.applied===true&&receipt.viewRevision===snapshot.viewRevision&&receipt.contentDigest===snapshot.contentDigest){
          connection.send?.(JSON.stringify({type:"matumbo:presentation-applied",sessionId:connectionId,
            receiverId:snapshot.receiverId,presenterId:snapshot.presenterId,viewRevision:snapshot.viewRevision,contentDigest:snapshot.contentDigest}));
          report({state:"world-applied",revision:snapshot.viewRevision,connectionId});
        }
      } catch(error) {
        if(disposed)return;
        report({state:"rejected",reason:String(error?.message??error)});
        if(snapshot&&pinnedConnection===connection&&connection.state==="connected")try{
          connection.send?.(JSON.stringify({type:"matumbo:presentation-rejected",sessionId:snapshot.sessionId,
            receiverId:snapshot.receiverId,presenterId:snapshot.presenterId,viewRevision:snapshot.viewRevision,contentDigest:snapshot.contentDigest}));
        }catch{}
      }
    };
    const message=event=>{messageQueue=messageQueue.then(()=>receive(event)).catch(()=>{});return messageQueue;};
    const close=()=>{
      connections.get(connection)?.();
      connections.delete(connection);
      if(pinnedConnection===connection)pinnedConnection=null;
    };
    connection.addEventListener("message",message);connection.addEventListener("close",close);connection.addEventListener("terminate",close);
    connections.set(connection,()=>{
      connection.removeEventListener?.("message",message);connection.removeEventListener?.("close",close);connection.removeEventListener?.("terminate",close);
    });
  };
  list.connections.forEach(handle);
  const available=event=>handle(event.connection);
  list.addEventListener("connectionavailable",available);
  return Object.freeze({
    destroy(){if(disposed)return;disposed=true;list.removeEventListener?.("connectionavailable",available);for(const [connection,remove] of connections){remove();try{connection.terminate?.();}catch{}}connections.clear();pinnedConnection=null;},
    getSnapshot:()=>freeze({connectionCount:connections.size,sessionId:pinnedConnection?.id??null,disposed}),
  });
}

/** QR is a pairing format, not a relay. Require a real hosted authenticated client. */
export function createQrRelayEndpointAdapter({relayClient,id="qr-browser-receiver"}={}) {
  if(!relayClient||typeof relayClient.connectWithOneTimeTicket!=="function"
    ||typeof relayClient.publishSnapshot!=="function"||typeof relayClient.publishUpdate!=="function") {
    throw new Error("QR_RELAY_BACKEND_NOT_IMPLEMENTED: supply a hosted, authenticated relay client; no PC listener is permitted");
  }
  let session=null,ticket=null;
  return Object.freeze({
    id,
    requiresExplicitConnection:true,
    async connect(){if(session)return true;const pairing=await relayClient.createOneTimePairing({ttlSeconds:90,uses:1});ticket=pairing.ticket;session=await relayClient.connectWithOneTimeTicket(ticket);return pairing;},
    async bindSnapshot(snapshot){if(!session)throw new Error("QR_RELAY_DISCONNECTED");const bound=await session.bind(snapshot);return freeze(bound);},
    async verifyBinding(_base,bound){return session?.verifyBinding?await session.verifyBinding(bound):false;},
    publishSnapshot:snapshot=>relayClient.publishSnapshot(session,snapshot),
    publishUpdate:update=>relayClient.publishUpdate(session,update),
    async disconnect(){await session?.close?.();session=null;ticket=null;},
    async reconnect(){return this.connect();},
    getSnapshot:()=>freeze({connected:Boolean(session)}),
  });
}

export {createXrObserverAdapter} from "./object-space-presentation.js";

/** Compact controls in the existing HUD. Each platform chooser is explicit. */
export function mountOneTapPresentationControl({
  container,castAdapter,presentationAdapter,qrAdapter=null,onStatus=()=>{},onConnected=async()=>{},
  onDisconnected=async(_path,adapter)=>adapter.disconnect?.(),onControlHands=null,onBack=null,
}={}) {
  if(!container?.ownerDocument||![castAdapter,presentationAdapter,qrAdapter].some(adapter=>typeof adapter?.connect==="function"))throw new TypeError("At least one real presentation endpoint adapter required");
  const document=container.ownerDocument;
  const button=document.createElement("button"),stop=document.createElement("button"),label=document.createElement("span");
  const routes=[...(castAdapter?[["cast",castAdapter,"Google Cast"]]:[]),
    ...(presentationAdapter?[["presentation",presentationAdapter,"Browser display"]]:[]),
    ...(qrAdapter?[["qr-relay",qrAdapter,"Paired receiver"]]:[])];
  const selector=routes.length>1?document.createElement("select"):null;
  if(selector){
    selector.setAttribute("aria-label","Display connection method");
    for(const [name,,title] of routes){const option=document.createElement("option");option.value=name;option.textContent=title;selector.append?.(option);}
    selector.value=routes[0][0];
  }
  button.type=stop.type="button";button.textContent="Present world";button.setAttribute("aria-label","Present world on TV or projector");
  stop.textContent="Stop display";stop.setAttribute("aria-label","Stop display connection");
  label.setAttribute("role","status");label.setAttribute("aria-live","polite");
  const hands=typeof onControlHands==="function"?document.createElement("button"):null;
  const back=typeof onBack==="function"?document.createElement("button"):null;
  if(hands){hands.type="button";hands.textContent="Control display with hands";hands.setAttribute("aria-pressed","false");}
  if(back){back.type="button";back.textContent="Back one level";}
  let selected=routes[0],busy=false,disposed=false,epoch=0,handsActive=false,manualConnected=false;
  let activation=null,disconnecting=false,localStopUnconfirmed=false;
  const report=value=>{try{onStatus(value);}catch{}};
  function stopHands(){if(!handsActive)return;handsActive=false;try{onControlHands?.(false);}catch{};}
  function refresh(status=null){
    if(disposed)return;
    const current=status??selected[1].getSnapshot?.()??{connected:manualConnected};
    const connected=current.connected===true,cancelPending=Boolean(activation&&activation.attempt!==epoch);
    const unconfirmed=localStopUnconfirmed||current.stopUnconfirmed===true;
    const usable=connected&&!cancelPending&&!disconnecting&&!unconfirmed;
    if(!usable)stopHands();
    button.disabled=Boolean(activation||disconnecting||unconfirmed||busy||current.pending||connected&&current.worldSynced!==false);
    button.textContent=cancelPending||disconnecting?"Stopping…":busy?"Connecting…":connected&&current.worldSynced===false?"Sync display":"Present world";
    stop.disabled=disconnecting||cancelPending&&!unconfirmed||!(busy||current.pending||connected||unconfirmed);
    if(selector)selector.disabled=Boolean(activation||disconnecting||unconfirmed||busy||current.pending||connected);
    if(hands){hands.disabled=!usable;hands.textContent=handsActive?"Stop hand control":"Control display with hands";hands.setAttribute("aria-pressed",String(handsActive));}
    if(back)back.disabled=!usable;
    label.textContent=localStopUnconfirmed?"Display stop unconfirmed · retry Stop display or finish in platform controls."
      :current.stopUnconfirmed?"Stop the display in browser controls, then reopen this page."
      :cancelPending?"Display request canceled · waiting for its connection and cleanup to finish."
      :disconnecting?"Disconnecting display…"
      :current.worldSynced?"World synchronized on display"
      :current.phase==="synchronizing"?"Applying world on display…"
      :connected?"Display connected · select an object to synchronize"
      :busy?"Choose a display. Cancel returns here.":"Display not connected";
  }
  const unsubscribers=routes.map(([name,adapter])=>adapter.subscribeStatus?.(status=>{
    if(selected[0]!==name||disposed)return;
    if(status.state==="disconnected"||status.state==="failed"||status.state==="stop-unconfirmed")manualConnected=false;
    refresh(status);report({path:name,...status});
  })).filter(Boolean);
  selector?.addEventListener("change",()=>{
    if(disposed||selector.disabled){selector.value=selected[0];return;}
    selected=routes.find(route=>route[0]===selector.value)??routes[0];manualConnected=false;refresh();
  });
  function failedStop(path){localStopUnconfirmed=true;if(!disposed)report({state:"stop-unconfirmed",path});}
  function checkStopped(path,adapter){const state=adapter.getSnapshot?.();if(state?.connected||state?.stopUnconfirmed)failedStop(path);}
  button.addEventListener("click",async()=>{
    if(button.disabled||busy||disposed||activation||disconnecting)return;
    const attempt=++epoch,[name,adapter]=selected,request={attempt,name,adapter};
    activation=request;busy=true;refresh();
    try{
      await adapter.connect();
      if(disposed||attempt!==epoch)return;
      manualConnected=true;
      await onConnected(name,adapter);
      if(disposed||attempt!==epoch)return;
      report({state:"connected",path:name,worldSynced:adapter.getSnapshot?.().worldSynced===true});
    }catch{
      if(!disposed&&attempt===epoch)report({state:"connection-failed",path:name});
    }finally{
      // Retain this exact activation until late cleanup settles. Otherwise an
      // old Cast/QR completion could remain active or close a newer connection.
      if(disposed||attempt!==epoch){
        try{await adapter.disconnect?.();checkStopped(name,adapter);}catch{failedStop(name);}
      }
      if(activation===request)activation=null;
      if(!disposed){busy=false;refresh();}
    }
  });
  stop.addEventListener("click",async()=>{
    if(disposed||disconnecting||stop.disabled)return;
    const [name,adapter]=selected;
    ++epoch;busy=false;manualConnected=false;localStopUnconfirmed=false;stopHands();disconnecting=true;refresh();
    try{await onDisconnected(name,adapter);checkStopped(name,adapter);}catch{failedStop(name);}
    finally{disconnecting=false;refresh();}
  });
  hands?.addEventListener("click",()=>{
    if(disposed||hands.disabled)return;
    try{handsActive=onControlHands(!handsActive)===true;}catch{handsActive=false;}
    refresh();
    if(handsActive)label.textContent="Hand control ready · start the existing hands camera";
  });
  back?.addEventListener("click",async()=>{if(disposed||back.disabled)return;back.disabled=true;try{await onBack();}catch{report({state:"back-unavailable"});}finally{refresh();}});
  const elements=[selector,button,stop,hands,back,label].filter(Boolean);
  // The existing HUD is a pass-through layer; only its actual controls take
  // pointer/touch input, leaving the canvas available between them.
  for(const element of elements)if(element.style)element.style.pointerEvents=element===label?"none":"auto";
  container.append(...elements);refresh();
  return Object.freeze({element:button,stopElement:stop,statusElement:label,selectorElement:selector,
    handsElement:hands,backElement:back,
    attachTo(nextContainer){
      if(disposed)return false;
      if(nextContainer?.ownerDocument!==document||typeof nextContainer?.append!=="function")throw new TypeError("Presentation controls require a container in the same document");
      if(nextContainer===container)return true;
      // Move the original nodes: pending actions, focus targets and listeners
      // keep their identity when the existing Hands panel becomes available.
      for(const element of elements)element.remove();
      nextContainer.append(...elements);container=nextContainer;return true;
    },
    destroy(){
      if(disposed)return;disposed=true;++epoch;stopHands();
      // Invalidate a queued activation before the publisher can drain it, or
      // settle an activation already waiting for its application receipt.
      // Completed sessions may belong to the existing runtime handoff owner.
      const request=activation;
      if(request)try{
        Promise.resolve(onDisconnected(request.name,request.adapter)).catch(()=>failedStop(request.name));
      }catch{failedStop(request.name);}
      for(const unsubscribe of unsubscribers)unsubscribe();
      for(const element of elements)element.remove();
    },
  });
}
