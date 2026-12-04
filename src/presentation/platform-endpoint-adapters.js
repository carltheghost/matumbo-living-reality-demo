/**
 * Platform endpoint adapters for the canonical ObjectSpace presentation.
 * Google Cast and Presentation API are real browser/platform integrations.
 * QR relay requires an authenticated hosted relay client; no PC listener is
 * opened and this module deliberately does not invent a relay service.
 */
const freeze=v=>Object.freeze(v);
function createEndpointIdentity(id){return {id,sessionId:null,receiverId:id};}

function bindSnapshotToReceiver(snapshot, sessionId, receiverId) {
  const presenterId = snapshot.presenterId ?? snapshot.viewContext?.presenterId ?? "phone";
  const viewContext = snapshot.viewContext && typeof snapshot.viewContext === "object"
    ? freeze({ ...snapshot.viewContext, sessionId, presenterId, receiverId })
    : snapshot.viewContext;
  return freeze({ ...snapshot, sessionId, presenterId, receiverId, ...(viewContext ? { viewContext } : {}) });
}

export function createGoogleCastSenderAdapter({
  applicationId,namespace="urn:x-cast:com.matumbo.objectspace.v1",
  castRoot=globalThis.cast,onStatus=()=>{},receiverId="cast-receiver",
}={}) {
  if(typeof applicationId!=="string"||!applicationId.trim())throw new TypeError("Registered Google Cast application ID required");
  const framework=castRoot?.framework;
  if(!framework?.CastContext||!framework?.SessionState)throw new Error("GOOGLE_CAST_SDK_UNAVAILABLE");
  const context=framework.CastContext.getInstance();
  context.setOptions({receiverApplicationId:applicationId,autoJoinPolicy:framework.AutoJoinPolicy?.ORIGIN_SCOPED});
  let session=null,sessionId=null,connected=false;
  const identity=createEndpointIdentity(receiverId);
  async function connect(){
    if(connected&&session)return true;
    session=context.getCurrentSession();
    if(!session){await context.requestSession();session=context.getCurrentSession();}
    if(!session)throw new Error("GOOGLE_CAST_SESSION_NOT_ESTABLISHED");
    sessionId=String(session.getSessionId?.()??"");
    if(!sessionId)throw new Error("GOOGLE_CAST_SESSION_ID_MISSING");
    connected=true;onStatus({state:"connected",sessionId});return true;
  }
  async function send(payload){
    if(!connected||!session)throw new Error("GOOGLE_CAST_DISCONNECTED");
    await session.sendMessage(namespace,payload);
  }
  return Object.freeze({
    id:identity.id,
    async bindSnapshot(snapshot){
      if(!connected)await connect();
      return bindSnapshotToReceiver(snapshot,sessionId,receiverId);
    },
    async verifyBinding(_base,bound){return Boolean(connected&&session&&String(session.getSessionId?.()??"")===bound.sessionId&&bound.receiverId===receiverId);},
    publishSnapshot:snapshot=>send({type:"snapshot",snapshot}),
    publishUpdate:snapshot=>send({type:"update",snapshot}),
    async disconnect(){connected=false;session=null;sessionId=null;await context.endCurrentSession?.(true);onStatus({state:"disconnected"});},
    async reconnect(){return connect();},
    connect,
    getSnapshot:()=>freeze({connected,sessionId,receiverId}),
  });
}

export function createGoogleCastReceiverAdapter({
  receiverContext=globalThis.cast?.framework?.CastReceiverContext?.getInstance?.(),
  namespace="urn:x-cast:com.matumbo.objectspace.v1",validateSnapshot,onSnapshot=()=>{},onStatus=()=>{},
}={}) {
  if(!receiverContext||typeof receiverContext.addCustomMessageListener!=="function"||typeof validateSnapshot!=="function") {
    throw new TypeError("Google Cast receiver context and snapshot validator required");
  }
  let started=false,closed=false,pinnedSenderId=null,pinnedSessionId=null;
  const listener=async event=>{
    if(closed)return;
    const message=event?.data;
    if(!message||!["snapshot","update"].includes(message.type))return;
    try {
      const senderId=typeof event?.senderId==="string"?event.senderId:"";
      if(!senderId)throw new Error("CAST_AUTHENTICATED_SENDER_ID_REQUIRED");
      if(typeof receiverContext.getSenders!=="function")throw new Error("CAST_RECEIVER_SENDER_DIRECTORY_UNAVAILABLE");
      const senders=receiverContext.getSenders();
      if(!Array.isArray(senders))throw new Error("CAST_RECEIVER_SENDER_DIRECTORY_UNAVAILABLE");
      const authenticatedSender=senders.find(sender=>(sender?.senderId??sender?.id)===senderId);
      if(!authenticatedSender)throw new Error("CAST_SENDER_NOT_IN_AUTHENTICATED_RECEIVER_SESSION");
      const sessionId=typeof message.snapshot?.sessionId==="string"?message.snapshot.sessionId:"";
      if(!sessionId)throw new Error("CAST_PRESENTATION_SESSION_ID_REQUIRED");
      if(pinnedSenderId&&(pinnedSenderId!==senderId||pinnedSessionId!==sessionId)) {
        throw new Error("CAST_RECEIVER_SESSION_REBIND_REQUIRES_NEW_RECEIVER");
      }
      const snapshot=await validateSnapshot(message.snapshot,{
        transport:"cast",senderId,sessionId,authenticatedSender,receiverContext,
      });
      if(snapshot?.sessionId!==sessionId||snapshot?.receiverId!=="cast-receiver"
        ||snapshot?.viewContext?.sessionId!==sessionId
        ||snapshot?.viewContext?.receiverId!=="cast-receiver") {
        throw new Error("CAST_RECEIVER_SNAPSHOT_SESSION_BINDING_MISMATCH");
      }
      pinnedSenderId=senderId;
      pinnedSessionId=sessionId;
      await onSnapshot(snapshot,{senderId,sessionId,transport:"cast",authenticated:true,type:message.type});
      onStatus({state:"snapshot-accepted",revision:snapshot.viewRevision,senderId,sessionId});
    } catch(error) {
      onStatus({state:"rejected",reason:String(error?.message??error)});
    }
  };
  function start(){
    if(started)return;
    receiverContext.addCustomMessageListener(namespace,listener);
    receiverContext.start();started=true;onStatus({state:"receiver-ready"});
  }
  function destroy(){
    if(closed)return;closed=true;
    receiverContext.removeCustomMessageListener?.(namespace);
    receiverContext.stop?.();
    pinnedSenderId=null;pinnedSessionId=null;
  }
  return Object.freeze({
    start,destroy,
    getSnapshot:()=>freeze({started,closed,namespace,senderId:pinnedSenderId,sessionId:pinnedSessionId}),
  });
}

export function createPresentationApiSenderAdapter({url,PresentationRequestRoot=globalThis.PresentationRequest,id="presentation-projector",onStatus=()=>{}}={}) {
  if(typeof url!=="string"||!url.startsWith("https://")||typeof PresentationRequestRoot!=="function")throw new Error("PRESENTATION_API_OR_SECURE_RECEIVER_URL_UNAVAILABLE");
  let request=null,connection=null,sessionId=null;
  async function connect(){
    if(connection?.state==="connected")return true;
    request=new PresentationRequestRoot([url]);
    connection=await request.start();
    sessionId=String(connection.id??"");
    if(!sessionId)throw new Error("PRESENTATION_SESSION_ID_MISSING");
    onStatus({state:"connected",sessionId});return true;
  }
  async function send(snapshot){
    if(!connection||connection.state!=="connected")throw new Error("PRESENTATION_RECEIVER_DISCONNECTED");
    connection.send(JSON.stringify(snapshot));
  }
  return Object.freeze({
    id,
    async bindSnapshot(snapshot){if(!connection||connection.state!=="connected")await connect();return bindSnapshotToReceiver(snapshot,sessionId,id);},
    async verifyBinding(_base,bound){return Boolean(connection?.state==="connected"&&String(connection.id??"")===bound.sessionId&&bound.receiverId===id);},
    publishSnapshot:send,publishUpdate:send,
    async disconnect(){connection?.terminate?.();connection=null;sessionId=null;onStatus({state:"disconnected"});},
    reconnect:connect,connect,
    getSnapshot:()=>freeze({connected:connection?.state==="connected",sessionId,receiverId:id}),
  });
}

export async function createPresentationApiReceiverAdapter({
  navigatorRoot=globalThis.navigator,validateSnapshot,onSnapshot=()=>{},onStatus=()=>{},
}={}) {
  if(!navigatorRoot?.presentation?.receiver?.connectionList||typeof validateSnapshot!=="function") {
    throw new Error("PRESENTATION_RECEIVER_CONTEXT_UNAVAILABLE");
  }
  const list=await navigatorRoot.presentation.receiver.connectionList;
  const connections=new Set();
  let pinnedConnectionId=null;
  const handle=connection=>{
    if(!connection||typeof connection.addEventListener!=="function")return;
    connections.add(connection);
    connection.addEventListener("message",async event=>{
      try {
        if(connection.state!=="connected")throw new Error("PRESENTATION_RECEIVER_CONNECTION_NOT_CONNECTED");
        const connectionId=String(connection.id??"");
        if(!connectionId)throw new Error("PRESENTATION_RECEIVER_CONNECTION_ID_REQUIRED");
        if(pinnedConnectionId&&pinnedConnectionId!==connectionId) {
          throw new Error("PRESENTATION_RECEIVER_SESSION_REBIND_REQUIRES_NEW_RECEIVER");
        }
        const raw=typeof event.data==="string"?JSON.parse(event.data):event.data;
        const snapshot=await validateSnapshot(raw,{
          transport:"presentation",connectionId,sessionId:connectionId,connection,
        });
        if(snapshot?.sessionId!==connectionId||snapshot?.receiverId!=="presentation-projector"
          ||snapshot?.viewContext?.sessionId!==connectionId
          ||snapshot?.viewContext?.receiverId!=="presentation-projector") {
          throw new Error("PRESENTATION_RECEIVER_SNAPSHOT_SESSION_BINDING_MISMATCH");
        }
        pinnedConnectionId=connectionId;
        await onSnapshot(snapshot,{
          connectionId,sessionId:connectionId,transport:"presentation",authenticated:true,connection,
        });
        onStatus({state:"snapshot-accepted",revision:snapshot.viewRevision,connectionId});
      } catch(error) {
        onStatus({state:"rejected",reason:String(error?.message??error)});
      }
    });
    connection.addEventListener("close",()=>{
      connections.delete(connection);
      if(pinnedConnectionId===String(connection.id??""))pinnedConnectionId=null;
    });
  };
  list.connections.forEach(handle);
  list.addEventListener("connectionavailable",event=>handle(event.connection));
  return Object.freeze({
    destroy(){for(const connection of connections)connection.terminate?.();connections.clear();pinnedConnectionId=null;},
    getSnapshot:()=>freeze({connectionCount:connections.size,sessionId:pinnedConnectionId}),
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
    async connect(){if(session)return true;const pairing=await relayClient.createOneTimePairing({ttlSeconds:90,uses:1});ticket=pairing.ticket;session=await relayClient.connectWithOneTimeTicket(ticket);return pairing;},
    async bindSnapshot(snapshot){if(!session)await this.connect();const bound=await session.bind(snapshot);return freeze(bound);},
    async verifyBinding(_base,bound){return session?.verifyBinding?await session.verifyBinding(bound):false;},
    publishSnapshot:snapshot=>relayClient.publishSnapshot(session,snapshot),
    publishUpdate:update=>relayClient.publishUpdate(session,update),
    async disconnect(){await session?.close?.();session=null;ticket=null;},
    async reconnect(){return this.connect();},
  });
}

/** XR adapter presents the same local ViewContext in the existing immersive renderer. */
export function createXrObserverAdapter({immersiveSession,applySnapshot,id="local-xr-observer"}={}) {
  if(!immersiveSession||typeof immersiveSession.start!=="function"||typeof applySnapshot!=="function")throw new TypeError("Existing immersive session and XR view adapter required");
  let lastSnapshot=null;
  return Object.freeze({
    id,
    async bindSnapshot(snapshot){lastSnapshot=snapshot;return bindSnapshotToReceiver(snapshot,snapshot.sessionId,id);},
    async verifyBinding(_base,bound){return bound.receiverId===id&&bound.sessionId===_base.sessionId&&Boolean(immersiveSession.active);},
    async publishSnapshot(snapshot){lastSnapshot=snapshot;await applySnapshot(snapshot);},
    async publishUpdate(snapshot){lastSnapshot=snapshot;await applySnapshot(snapshot);},
    async connect(){return immersiveSession.start("immersive-vr");},
    async disconnect(){if(immersiveSession.active)await immersiveSession.session?.end?.();},
    getSnapshot:()=>freeze({active:Boolean(immersiveSession.active),viewRevision:lastSnapshot?.viewRevision??null,localOnly:true}),
  });
}


/** One visible tap: try Cast first, then browser Presentation, then hosted QR relay. */
export function mountOneTapPresentationControl({
  container,castAdapter,presentationAdapter,qrAdapter=null,onStatus=()=>{},onConnected=async()=>{},
}={}) {
  if(!container?.ownerDocument||![castAdapter,presentationAdapter,qrAdapter].some(adapter=>typeof adapter?.connect==="function"))throw new TypeError("At least one real presentation endpoint adapter required");
  const button=container.ownerDocument.createElement("button");
  button.type="button";button.textContent="Present world";button.setAttribute("aria-label","Present world on TV or projector");
  button.addEventListener("click",async()=>{
    button.disabled=true;button.textContent="Connecting…";
    const attempts=[
      ...(castAdapter?[["cast",castAdapter]]:[]),
      ...(presentationAdapter?[["presentation",presentationAdapter]]:[]),
      ...(qrAdapter?[["qr-relay",qrAdapter]]:[]),
    ];
    const failures=[];
    for(const [name,adapter] of attempts){
      try{
        await adapter.connect();
        await onConnected(name);
        onStatus({state:"connected",path:name});
        button.textContent=name==="cast"?"Connected to Cast":name==="presentation"?"Connected to display":"QR receiver connected";
        return;
      }catch(error){failures.push({path:name,error:String(error?.message??error)});}
    }
    onStatus({state:"fallback-unavailable",failures});
    button.textContent="Present on this device";
    // The canonical phone world remains active; no mirroring or false cast claim.
  });
  container.append(button);
  return Object.freeze({element:button,destroy(){button.remove();}});
}
