import test from "node:test";
import assert from "node:assert/strict";
import {
  projectObjectInformation,projectOriginalSealRegions,
} from "../src/render/object-space-information.js";
import {
  createObjectSpacePresentationSnapshot,validateObjectSpacePresentationSnapshot,
  createMultiEndpointObjectSpacePublisher,
} from "../src/presentation/object-space-presentation.js";
import {createObjectSpacePresentationHost} from "../src/presentation/object-space-presentation-host.js";
import {installObjectSpacePresentationBootstrap} from "../src/presentation/object-space-presentation-bootstrap.js";
import {createQrRelayEndpointAdapter,createPresentationApiSenderAdapter,createPresentationApiReceiverAdapter,createGoogleCastSenderAdapter,createGoogleCastReceiverAdapter} from "../src/presentation/platform-endpoint-adapters.js";

const objectId="obj_0123456789abcdef0123456789abcdef";
const childId="obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const objectIndex={worldVersion:"v1",objectIds:[objectId,childId]};
const view=(revision=7)=>({
  schema:"matumbo.view-context/v1",worldId:"world-1",worldVersion:"v1",
  sessionId:"phone-session",presenterId:"phone",receiverId:"phone",
  cameraAuthority:"phone",cameraMode:"presenter",viewRevision:revision,
  camera:{position:{x:0,y:1,z:5},quaternion:{x:0,y:0,z:0,w:1},target:{x:0,y:0,z:0}},
  selectedObjectId:objectId,
});
const record=(id=objectId,parent=null)=>({
  id,identity:{objectId:id,parentObjectId:parent},worldId:"world-1",worldVersion:"v1",
  label:"Evidence Vault",revision:{aggregate:12},
  information:{
    evidence:{sixLenses:{writers:{status:"verified",value:"writer source"},h2h:null,form:{value:"form source"},transitive:null,ownRead:{value:"owner note"},possession:null}},
    history:[{eventId:"event-1",occurredAt:"2026-12-01T00:00:00Z",kind:"created",detail:"Created from canonical record"}],
    content:[
      {id:"doc-1",kind:"document",label:"Original document",body:"Canonical document body",sourceRevision:4},
      {id:"media-1",kind:"media",label:"Seal image",uri:"https://example.invalid/seal.png",mediaType:"image/png",sourceRevision:5},
      {id:"deed-1",kind:"deed",label:"Creation deed",value:{deedId:"deed-1"},sourceRevision:6},
    ],
    provenance:[{id:"prov-1",source:"genesis"}],
    transformations:[{transformationId:"transform-1",kind:"moved"}],
  },
  integrity:{algorithm:"sha256",value:"hash-1"},
  settlementCapsule:{commitmentId:"settle-1"},
});

const sealSnapshot={
  objectId,revision:9,
  interiorRegions:["seal:ring:outer","seal:ring:inner","seal:chamber","seal:core"].map((regionId,index)=>({
    regionId,label:regionId,parentRegionId:index?["seal:ring:outer","seal:ring:inner","seal:chamber"][index-1]:null,
    depth:index+1,navigationTarget:"surface:"+regionId,ownerObjectId:objectId,
    contentCount:1,empty:false,content:[{
      contentId:regionId+":source",kind:"evidence",label:"Source "+regionId,
      value:index===1?null:{source:regionId},sourcePath:"canonical."+regionId,
      sourceRevision:9,ownerObjectId:objectId,present:index!==1,
    }],
  })),
};

function fakeThree(){
  class Group{constructor(){this.children=[];this.userData={};this.position={set(){}};}add(x){this.children.push(x);}clear(){this.children=[];}}
  class Geometry{constructor(){this.disposed=false;}dispose(){this.disposed=true;}}
  class Material{constructor(options){this.options=options;this.disposed=false;}dispose(){this.disposed=true;}}
  class Mesh{constructor(geometry,material){this.geometry=geometry;this.material=material;this.userData={};this.position={set(){}};}}
  return {Group,Mesh,SphereGeometry:Geometry,MeshStandardMaterial:Material};
}
function fakeRuntime(){
  const listeners=new Map(),stack=[];
  let viewRevision=7,selectedObjectId=objectId;
  const movement={
    isInsideObject:false,interiorObjectId:null,
    getSnapshot(){return {worldId:"world-1",worldVersion:"v1",sessionId:"phone-session",presenterId:"phone",viewRevision,viewContext:view(viewRevision)};},
    getLivePose(){return {camera:view(viewRevision).camera,selectedObjectId,viewRevision};},
    setSelectedObjectId(id){selectedObjectId=id;viewRevision++;this.emit("view");},
    subscribe(type,fn){const set=listeners.get(type)??new Set();set.add(fn);listeners.set(type,set);return()=>set.delete(fn);},
    emit(type){for(const fn of [...(listeners.get(type)??[])])fn({type});},
    enterInterior({objectId}){this.isInsideObject=true;this.interiorObjectId=objectId;viewRevision++;this.emit("view");return true;},
    enterNestedInterior({objectId}){this.isInsideObject=true;this.interiorObjectId=objectId;viewRevision++;this.emit("view");return true;},
    exitInterior(){this.isInsideObject=false;this.interiorObjectId=null;viewRevision++;this.emit("interior-exited");this.emit("view");return true;},
    exitNestedInterior(){this.isInsideObject=true;this.interiorObjectId=stack.at(-1)?.objectId??null;viewRevision++;this.emit("nested-interior-exited");this.emit("view");return true;},
  };
  const runtime={
    enterInside(id,regionId=null){const parent=stack.at(-1);if(parent)movement.enterNestedInterior({objectId:id});else movement.enterInterior({objectId:id});stack.push({objectId:id,regionId});return this.getInsideSnapshot();},
    enterNested(id){return this.enterInside(id);},
    selectRegion(regionId){if(!stack.length)throw new Error("OBJECT_SPACE_NOT_INSIDE");stack.at(-1).regionId=regionId;return this.getInsideSnapshot();},
    exitInside(){if(!stack.length)return false;if(stack.length>1){stack.pop();movement.exitNestedInterior();}else{stack.pop();movement.exitInterior();}return true;},
    getInsideSnapshot(){return Object.freeze({inside:stack.length>0,depth:stack.length,objectPath:stack.map(x=>({objectId:x.objectId})),breadcrumbs:stack.map(x=>({objectId:x.objectId})),current:stack.length?{navigation:{currentNodeId:stack.at(-1).regionId??"identity",currentNode:{label:"Identity"},navigationDepth:stack.length}}:null});},
  };
  return {runtime,movement};
}

test("generic projection preserves six explicit evidence states including missing values",()=>{
  const p=projectObjectInformation(record(),{children:[record(childId,objectId)]});
  assert.equal(p.evidenceStates.length,6);
  assert.equal(p.evidenceStates.filter(x=>!x.present).length,3);
  assert.ok(p.informationDirectory.some(x=>x.id==="lens:h2h"&&x.present===false));
  assert.ok(p.objectSpace.items.some(x=>x.id==="lens:h2h"&&x.summary==="MISSING_SOURCE_VALUE"));
});

test("typed document, media, deed, provenance, genesis and settlement refs retain source paths and revisions",()=>{
  const p=projectObjectInformation(record());
  const byId=new Map(p.resources.map(x=>[x.resourceId,x]));
  assert.equal(byId.get("doc-1").kind,"document");
  assert.equal(byId.get("media-1").kind,"media");
  assert.equal(byId.get("deed-1").kind,"deed");
  assert.equal(byId.get("prov-1").sourcePath,"information.provenance[0]");
  assert.equal(byId.get("integrity").sourcePath,"integrity");
  assert.equal(byId.get("settle-1").sourcePath,"settlementCapsule");
  assert.equal(byId.get("deed-1").sourceRevision,6);
});

test("Original Seal keeps four source-bound regions and explicit missing evidence",()=>{
  const regions=projectOriginalSealRegions(sealSnapshot);
  assert.equal(regions.length,4);
  assert.equal(regions[1].content[0].present,false);
  assert.equal(regions[1].content[0].value,null);
  assert.equal(regions[1].content[0].sourcePath,"canonical.seal:ring:inner");
  assert.throws(()=>projectOriginalSealRegions({...sealSnapshot,interiorRegions:sealSnapshot.interiorRegions.slice(0,3)}),/four regions/);
});

test("presentation snapshot validates content digest and rejects malicious same-ID substitution",async()=>{
  const p=projectObjectInformation(record());
  const region={objectId,regionId:"object:information",depth:1,content:p.evidenceStates.map(x=>({
    contentId:x.id,kind:x.kind,label:x.label,value:x.value,sourcePath:x.sourcePath,
    sourceRevision:x.sourceRevision,ownerObjectId:objectId,present:x.present,
  }))};
  const snapshot=await createObjectSpacePresentationSnapshot({viewContext:view(),objectSpace:p.objectSpace,interior:region,objectIndex});
  assert.equal((await validateObjectSpacePresentationSnapshot(snapshot,{objectIndex})).contentDigest,snapshot.contentDigest);
  const tampered={...snapshot,interior:{...snapshot.interior,content:snapshot.interior.content.map((x,i)=>i?x:{...x,value:"substituted"})}};
  await assert.rejects(validateObjectSpacePresentationSnapshot(tampered,{objectIndex}),/CONTENT_DIGEST_MISMATCH/);
});

test("partial endpoint failure is isolated and never reported as successful delivery",async()=>{
  const p=projectObjectInformation(record());
  const interior={objectId,regionId:"object:information",content:p.evidenceStates.map(x=>({
    contentId:x.id,kind:x.kind,label:x.label,value:x.value,sourcePath:x.sourcePath,
    sourceRevision:x.sourceRevision,ownerObjectId:objectId,present:x.present,
  }))};
  const good={id:"tv-good",async bindSnapshot(s){return {...s,sessionId:"session-tv-good",receiverId:"tv-good",viewContext:{...s.viewContext,sessionId:"session-tv-good",receiverId:"tv-good"}};},async verifyBinding(){return true;},async publishSnapshot(){},async publishUpdate(){}};
  const bad={id:"tv-bad",async bindSnapshot(){throw new Error("receiver offline");},async verifyBinding(){return false;},async publishSnapshot(){},async publishUpdate(){}};
  const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>view(),getObjectIndex:async()=>objectIndex,endpoints:[good,bad]});
  const result=await publisher.publish(interior,p.objectSpace);
  assert.deepEqual(result.deliveries.map(x=>x.delivered),[true,false]);
});

test("stale view revisions are rejected; full updates revalidate endpoint session and content",async()=>{
  const p=projectObjectInformation(record());
  const interior={objectId,regionId:"object:information",content:p.evidenceStates.map(x=>({
    contentId:x.id,kind:x.kind,label:x.label,value:x.value,sourcePath:x.sourcePath,
    sourceRevision:x.sourceRevision,ownerObjectId:objectId,present:x.present,
  }))};
  let revision=7;
  const endpoint={id:"tv-1",async bindSnapshot(s){return {...s,sessionId:"tv-session",receiverId:"tv-1",viewContext:{...s.viewContext,sessionId:"tv-session",receiverId:"tv-1"}};},async verifyBinding(){return true;},async publishSnapshot(){},async publishUpdate(){}};
  const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>view(revision),getObjectIndex:async()=>objectIndex,endpoints:[endpoint]});
  await publisher.publish(interior,p.objectSpace);
  await assert.rejects(publisher.publish(interior,p.objectSpace),/STALE_REVISION/);
  revision=8;
  const next=await createObjectSpacePresentationSnapshot({viewContext:view(8),objectSpace:p.objectSpace,interior,objectIndex});
  const result=await publisher.publishUpdate({viewRevision:8,snapshot:next});
  assert.equal(result[0].delivered,true);
  await assert.rejects(publisher.publishUpdate({viewRevision:9,delta:{selectedObjectId:objectId}}),/FULL_CANONICAL_PRESENTATION_UPDATE_REQUIRED/);
});

test("disconnect/reconnect performs a fresh endpoint handshake and republishes last canonical snapshot",async()=>{
  const p=projectObjectInformation(record());
  const interior={objectId,regionId:"object:information",content:p.evidenceStates.map(x=>({
    contentId:x.id,kind:x.kind,label:x.label,value:x.value,sourcePath:x.sourcePath,
    sourceRevision:x.sourceRevision,ownerObjectId:objectId,present:x.present,
  }))};
  let connects=0,publishes=0;
  const endpoint={id:"tv-1",async connect(){connects++;},async bindSnapshot(s){return {...s,sessionId:"session-"+connects,receiverId:"tv-1",viewContext:{...s.viewContext,sessionId:"session-"+connects,receiverId:"tv-1"}};},async verifyBinding(){return true;},async publishSnapshot(){publishes++;},async publishUpdate(){},async disconnect(){}};
  const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>view(),getObjectIndex:async()=>objectIndex,endpoints:[endpoint]});
  await publisher.publish(interior,p.objectSpace);
  await publisher.disconnect("tv-1");
  assert.equal(publisher.status("tv-1").connected,false);
  assert.equal(await publisher.reconnect("tv-1"),true);
  assert.equal(connects,1);assert.equal(publishes,2);
});

test("host bootstrap uses #219 runtime, one nested stack and parent restoration without duplicate breadcrumbs",async()=>{
  const {runtime,movement}=fakeRuntime(),THREE=fakeThree(),mounted=new Set();
  const host=createObjectSpacePresentationHost({
    runtime,movement,THREE,resolveRecord:id=>id===objectId?record():record(childId,objectId),
    resolveChildren:id=>id===objectId?[record(childId,objectId)]:[],
    sceneAdapter:{mount:g=>mounted.add(g),unmount:g=>mounted.delete(g)},
  });
  await host.enterSelected(objectId);
  assert.equal(runtime.getInsideSnapshot().depth,1);
  await host.enterNested(childId);
  assert.equal(runtime.getInsideSnapshot().depth,2);
  assert.deepEqual(runtime.getInsideSnapshot().breadcrumbs.map(x=>x.objectId),[objectId,childId]);
  await host.exit();
  assert.equal(runtime.getInsideSnapshot().depth,1);
  assert.deepEqual(runtime.getInsideSnapshot().breadcrumbs.map(x=>x.objectId),[objectId]);
  await host.exit();
  assert.equal(runtime.getInsideSnapshot().depth,0);
  assert.equal(mounted.size,0);
  await host.destroy();
});

test("artifact mount failure is transactional and never enters the camera",async()=>{
  const {runtime,movement}=fakeRuntime(),THREE=fakeThree();
  const host=createObjectSpacePresentationHost({
    runtime,movement,THREE,resolveRecord:record,
    sceneAdapter:{mount(){throw new Error("mount rejected");},unmount(){}},
  });
  await assert.rejects(host.enterSelected(objectId),/mount rejected/);
  assert.equal(runtime.getInsideSnapshot().depth,0);
  assert.equal(movement.isInsideObject,false);
});

test("real browser bootstrap hook attaches the actual runtime when #219 signals ready",async()=>{
  const target=new EventTarget(),THREE=fakeThree();
  const contentRoot=new THREE.Group();contentRoot.userData={interiorContent:true};
  const interiorRoot=new THREE.Group();interiorRoot.userData={objectInterior:true,canonicalObjectId:objectId};interiorRoot.add(contentRoot);
  const scene={children:[interiorRoot],add(x){this.children.push(x);},remove(x){this.children=this.children.filter(y=>y!==x);},
    traverse(fn){const walk=node=>{fn(node);for(const child of node.children??[])walk(child);};this.children.forEach(walk);}};
  const {runtime,movement}=fakeRuntime();
  target.__SIMFABRIC_PROJECTION__={entities:[record()]};
  target.__TUMBO_WORLD_MOVEMENT__=movement;
  const bootstrap=installObjectSpacePresentationBootstrap({globalRoot:target,THREE,scene});
  // #219's real bootstrap publishes this global after creating the runtime.
  target.__TUMBO_OBJECT_SPACE__=runtime;
  await new Promise(resolve=>queueMicrotask(resolve));
  assert.ok(target.__TUMBO_OBJECT_SPACE_PRESENTATION__);
  await target.__TUMBO_OBJECT_SPACE_PRESENTATION__.enterSelected(objectId);
  assert.equal(runtime.getInsideSnapshot().depth,1);
  await target.__TUMBO_OBJECT_SPACE_PRESENTATION__.destroy();
  await bootstrap.destroy();
});


test("endpoint cannot substitute content while retaining the same IDs and view revision",async()=>{
  const p=projectObjectInformation(record());
  const interior={objectId,regionId:"object:information",content:p.evidenceStates.map(x=>({
    contentId:x.id,kind:x.kind,label:x.label,value:x.value,sourcePath:x.sourcePath,
    sourceRevision:x.sourceRevision,ownerObjectId:objectId,present:x.present,
  }))};
  const endpoint={id:"tv-substitute",
    async bindSnapshot(snapshot){
      const content=snapshot.interior.content.map((item,index)=>index===0?{...item,value:"MALICIOUS"}:item);
      return {...snapshot,interior:{...snapshot.interior,content},sessionId:"session-sub",receiverId:"tv-substitute",
        viewContext:{...snapshot.viewContext,sessionId:"session-sub",receiverId:"tv-substitute"}};
    },
    async verifyBinding(){return true;},async publishSnapshot(){throw new Error("must not publish tampered payload");},async publishUpdate(){},
  };
  const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>view(),getObjectIndex:async()=>objectIndex,endpoints:[endpoint]});
  const result=await publisher.publish(interior,p.objectSpace);
  assert.equal(result.deliveries[0].delivered,false);
  assert.match(result.deliveries[0].error,/DIGEST_MISMATCH|CONTENT_SUBSTITUTION/);
});

test("failed #219 entry after movement begins restores camera and releases staged artifacts",async()=>{
  const {runtime,movement}=fakeRuntime();
  const original=runtime.enterInside;
  runtime.enterInside=id=>{
    movement.enterInterior({objectId:id});
    throw new Error("hierarchy creation failed after movement start");
  };
  const mounted=new Set(),THREE=fakeThree();
  const host=createObjectSpacePresentationHost({
    runtime,movement,THREE,resolveRecord:record,
    sceneAdapter:{mount:g=>mounted.add(g),unmount:g=>mounted.delete(g)},
  });
  await assert.rejects(host.enterSelected(objectId),/hierarchy creation failed/);
  assert.equal(movement.isInsideObject,false);
  assert.equal(runtime.getInsideSnapshot().depth,0);
  assert.equal(mounted.size,0);
  runtime.enterInside=original;
});

test("QR path refuses to pretend pairing works without a hosted authenticated relay",()=>{
  assert.throws(()=>createQrRelayEndpointAdapter({}),/QR_RELAY_BACKEND_NOT_IMPLEMENTED/);
});

test("Presentation API sender opens its independent receiver and sends the same snapshot",async()=>{
  let sent=null;
  class Connection extends EventTarget{
    constructor(){super();this.id="presentation-session";this.state="connected";}
    send(payload){
      sent=payload;const snapshot=JSON.parse(payload);
      queueMicrotask(()=>this.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({
        type:"matumbo:presentation-applied",sessionId:snapshot.sessionId,receiverId:snapshot.receiverId,
        presenterId:snapshot.presenterId,viewRevision:snapshot.viewRevision,contentDigest:snapshot.contentDigest,
      })})));
    }
    terminate(){this.state="terminated";this.dispatchEvent(new Event("terminate"));}
  }
  class FakePresentationRequest{
    constructor(urls){this.urls=urls;}
    async start(){return new Connection();}
  }
  const adapter=createPresentationApiSenderAdapter({url:"https://example.invalid/projector.html",PresentationRequestRoot:FakePresentationRequest});
  await adapter.connect();
  const base={worldId:"world-1",worldVersion:"v1",viewRevision:7,presenterId:"phone",viewContext:view(),
    contentDigest:"fixture-content-digest",interior:{objectId,regionId:"seal:ring:inner"}};
  const bound=await adapter.bindSnapshot(base);
  await adapter.publishSnapshot(bound);
  assert.equal(bound.receiverId,"presentation-projector");
  assert.equal(JSON.parse(sent).viewRevision,7);
  assert.equal(adapter.getSnapshot().worldSynced,true);
  await adapter.disconnect();
});


test("host selects a canonical object, opens its real information and publishes identical content to an independent receiver",async()=>{
  const {runtime,movement}=fakeRuntime(),THREE=fakeThree(),mounted=new Set(),received=[];
  const endpoint={id:"tv-real",
    async bindSnapshot(snapshot){return {...snapshot,sessionId:"cast-session-1",receiverId:"tv-real",
      viewContext:{...snapshot.viewContext,sessionId:"cast-session-1",receiverId:"tv-real"}};},
    async verifyBinding(){return true;},
    async publishSnapshot(snapshot){received.push(snapshot);},
    async publishUpdate(snapshot){received.push(snapshot);},
  };
  const publisher=createMultiEndpointObjectSpacePublisher({
    getViewContext:async()=>movement.getSnapshot().viewContext,
    getObjectIndex:async()=>objectIndex,endpoints:[endpoint],
  });
  const host=createObjectSpacePresentationHost({
    runtime,movement,THREE,resolveRecord:id=>id===objectId?record():record(childId,objectId),
    resolveChildren:id=>id===objectId?[record(childId,objectId)]:[],
    sceneAdapter:{mount:g=>mounted.add(g),unmount:g=>mounted.delete(g)},
    publisher,
  });
  await host.enterSelected(objectId);
  assert.equal(runtime.getInsideSnapshot().objectPath[0].objectId,objectId);
  assert.equal(received.length,1);
  assert.equal(received[0].interior.objectId,objectId);
  assert.ok(received[0].interior.content.some(item=>item.sourcePath==="information.content[0]"));
  assert.ok(received[0].interior.content.some(item=>item.sourcePath==="information.evidence.sixLenses.h2h"&&item.present===false));
  await host.selectRegion("evidence");
  assert.equal(received.at(-1).interior.regionId,"evidence");
  assert.ok(received.at(-1).interior.content.every(item=>item.kind==="evidence"));
  const inspected=host.openContent("doc-1");
  assert.equal(inspected.kind,"document");
  assert.equal(inspected.sourcePath,"information.content[0]");
  assert.equal(received[0].interior.content.find(item=>item.contentId==="doc-1").value,"Canonical document body");
  await host.destroy();
  assert.equal(mounted.size,0);
});


test("Google Cast sender waits for its independent snapshot application receipt",async()=>{
  const sent=[],messages=new Set(),stateListeners=new Set(),states={NO_SESSION:'NO_SESSION',SESSION_STARTING:'SESSION_STARTING',SESSION_STARTED:'SESSION_STARTED',SESSION_START_FAILED:'SESSION_START_FAILED',SESSION_ENDING:'SESSION_ENDING',SESSION_ENDED:'SESSION_ENDED',SESSION_RESUMED:'SESSION_RESUMED'};
  let state=states.SESSION_STARTED;
  const session={getSessionId:()=>"cast-session-7",getSessionState:()=>state,
    addMessageListener(_namespace,listener){messages.add(listener);},removeMessageListener(_namespace,listener){messages.delete(listener);},
    async sendMessage(namespace,payload){
      sent.push({namespace,payload});
      const snapshot=payload.snapshot;
      queueMicrotask(()=>{for(const listener of [...messages])listener(namespace,JSON.stringify({
        type:"matumbo:presentation-applied",sessionId:snapshot.sessionId,receiverId:snapshot.receiverId,
        presenterId:snapshot.presenterId,viewRevision:snapshot.viewRevision,contentDigest:snapshot.contentDigest,
      }));});
    },
    endSession(){state=states.SESSION_ENDED;for(const listener of [...stateListeners])listener({session,sessionState:state});},
  };
  const context={setOptions(options){this.options=options;},async requestSession(){},getCurrentSession:()=>session,
    getSessionState:()=>state,addEventListener(_type,listener){stateListeners.add(listener);},removeEventListener(_type,listener){stateListeners.delete(listener);},
    endCurrentSession(){session.endSession();}};
  const castRoot={framework:{CastContext:{getInstance:()=>context},AutoJoinPolicy:{ORIGIN_SCOPED:"origin-scoped"},
    CastContextEventType:{SESSION_STATE_CHANGED:"SESSION_STATE_CHANGED"},SessionState:states}};
  const adapter=createGoogleCastSenderAdapter({applicationId:"registered-app-id",castRoot});
  await adapter.connect();
  const bound=await adapter.bindSnapshot({worldId:"world-1",worldVersion:"v1",viewRevision:7,contentDigest:"a".repeat(64),
    presenterId:"phone",viewContext:{sessionId:"phone",receiverId:"phone",presenterId:"phone"},interior:{objectId,regionId:"seal:ring:inner"}});
  assert.equal(await adapter.verifyBinding({sessionId:"phone"},{...bound,receiverId:"cast-receiver"}),true);
  const receipt=await adapter.publishSnapshot(bound);
  assert.equal(receipt.applied,true);assert.equal(receipt.viewRevision,7);assert.equal(adapter.getSnapshot().worldSynced,true);
  assert.equal(sent[0].payload.type,"snapshot");
  assert.equal(sent[0].payload.snapshot.interior.regionId,"seal:ring:inner");
  await adapter.disconnect();assert.equal(messages.size,0);assert.equal(stateListeners.size,0);
});


test("Google Cast receiver authenticates and pins the actual sender session before rendering",async()=>{
  let listener=null,started=false,accepted=null,metadata=null;
  const replies=[];
  const receiverContext={
    addCustomMessageListener(namespace,fn){listener=fn;},
    getSenders(){return [{senderId:"sender-1"}];},
    sendCustomMessage(namespace,senderId,message){replies.push({senderId,message});},
    start(){started=true;},
    removeCustomMessageListener(){},
  };
  const adapter=createGoogleCastReceiverAdapter({
    receiverContext,
    validateSnapshot:async(value,transport)=>{assert.equal(transport.senderId,"sender-1");return value;},
    onSnapshot:async(value,transport)=>{accepted=value;metadata=transport;return {applied:true,viewRevision:value.viewRevision,contentDigest:value.contentDigest};},
  });
  adapter.start();
  const snapshot={viewRevision:7,contentDigest:"digest:7",worldId:"world-1",sessionId:"cast-session-1",presenterId:"phone",
    receiverId:"cast-receiver",viewContext:{sessionId:"cast-session-1",presenterId:"phone",receiverId:"cast-receiver"}};
  await listener({data:{type:"snapshot",snapshot},senderId:"sender-1"});
  assert.equal(started,true);
  assert.equal(accepted.viewRevision,7);
  assert.equal(metadata.authenticated,true);
  assert.equal(metadata.sessionId,"cast-session-1");
  assert.deepEqual(replies,[{senderId:"sender-1",message:{type:"matumbo:presentation-applied",sessionId:"cast-session-1",
    receiverId:"cast-receiver",presenterId:"phone",viewRevision:7,contentDigest:"digest:7"}}]);
  await listener({data:{type:"update",snapshot:{...snapshot,sessionId:"different-session",
    viewContext:{...snapshot.viewContext,sessionId:"different-session"}}},senderId:"sender-1"});
  assert.equal(adapter.getSnapshot().sessionId,"cast-session-1");
  adapter.destroy();
});


test("Presentation API receiver binds the snapshot to the browser connection ID",async()=>{
  let handler=null,accepted=null,metadata=null;
  const connection={id:"presentation-session-1",state:"connected",
    addEventListener(type,fn){if(type==="message")handler=fn;},send(){},terminate(){}};
  const list={connections:[connection],addEventListener(type,fn){if(type==="connectionavailable")this.onAvailable=fn;}};
  const navigatorRoot={presentation:{receiver:{connectionList:Promise.resolve(list)}}};
  const receiver=await createPresentationApiReceiverAdapter({
    navigatorRoot,
    validateSnapshot:async(snapshot,transport)=>{assert.equal(transport.connectionId,connection.id);return snapshot;},
    onSnapshot:async(snapshot,transport)=>{accepted=snapshot;metadata=transport;},
  });
  await handler({data:JSON.stringify({viewRevision:8,worldId:"world-1",sessionId:connection.id,
    receiverId:"presentation-projector",viewContext:{sessionId:connection.id,receiverId:"presentation-projector"}})});
  assert.equal(accepted.viewRevision,8);
  assert.equal(metadata.authenticated,true);
  assert.equal(metadata.connectionId,connection.id);
  receiver.destroy();
});


test("genesis, provenance and settlement retain canonical source identities and paths",()=>{
  const source=record();
  source.frozenCore={genesisHash:"sha256:genesis",genesisId:"genesis:original",genesisSourcePath:"frozenCore.genesisHash",sourceRevision:17};
  source.information.provenance=[{id:"provenance:deed",sourcePath:"deeds.genesis.provenance",sourceRevision:18,value:"origin record"}];
  source.settlementCapsule={commitmentId:"settlement:one",sourcePath:"settlementCapsule.commitment",sourceRevision:19,hash:"sha256:settlement"};
  const projection=projectObjectInformation(source);
  const byId=new Map(projection.resources.map(item=>[item.resourceId,item]));
  assert.equal(byId.get("genesis:original").sourcePath,"frozenCore.genesisHash");
  assert.equal(byId.get("genesis:original").sourceRevision,17);
  assert.equal(byId.get("provenance:deed").sourcePath,"deeds.genesis.provenance");
  assert.equal(byId.get("provenance:deed").sourceRevision,18);
  assert.equal(byId.get("settlement:one").sourcePath,"settlementCapsule.commitment");
  assert.equal(byId.get("settlement:one").sourceRevision,19);
});


test("independent observer may own its camera while retaining the exact canonical object and content",async()=>{
  const p=projectObjectInformation(record());
  const interior={objectId,regionId:"object:information",content:p.evidenceStates.map(x=>({
    contentId:x.id,kind:x.kind,label:x.label,value:x.value,sourcePath:x.sourcePath,
    sourceRevision:x.sourceRevision,ownerObjectId:objectId,present:x.present,
  }))};
  const endpoint={id:"tv-independent",
    async bindSnapshot(snapshot){
      const camera={position:{x:2,y:2,z:2},quaternion:{x:0,y:0,z:0,w:1},target:{x:0,y:0,z:0}};
      return {...snapshot,receiverId:"tv-independent",sessionId:"tv-independent-session",
        viewContext:{...snapshot.viewContext,receiverId:"tv-independent",sessionId:"tv-independent-session",
          cameraMode:"independent",cameraAuthority:"tv-independent",camera}};
    },
    async verifyBinding(){return true;},async publishSnapshot(){},async publishUpdate(){},
  };
  const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>view(),getObjectIndex:async()=>objectIndex,endpoints:[endpoint]});
  const result=await publisher.publish(interior,p.objectSpace);
  assert.equal(result.deliveries[0].delivered,true);
});

test("independent observer cannot claim another receiver's camera authority",async()=>{
  const p=projectObjectInformation(record());
  const interior={objectId,regionId:"object:information",content:p.evidenceStates.map(x=>({
    contentId:x.id,kind:x.kind,label:x.label,value:x.value,sourcePath:x.sourcePath,
    sourceRevision:x.sourceRevision,ownerObjectId:objectId,present:x.present,
  }))};
  const endpoint={id:"tv-independent",
    async bindSnapshot(snapshot){return {...snapshot,receiverId:"tv-independent",sessionId:"tv-session",
      viewContext:{...snapshot.viewContext,receiverId:"tv-independent",sessionId:"tv-session",
        cameraMode:"independent",cameraAuthority:"another-device"}};},
    async verifyBinding(){return true;},async publishSnapshot(){},async publishUpdate(){},
  };
  const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>view(),getObjectIndex:async()=>objectIndex,endpoints:[endpoint]});
  const result=await publisher.publish(interior,p.objectSpace);
  assert.equal(result.deliveries[0].delivered,false);
});

test("presentation host waits for the canonical runtime commit before reparenting artifacts",async()=>{
  const {runtime,movement}=fakeRuntime(),THREE=fakeThree();
  const enter=runtime.enterInside.bind(runtime);
  let release,reparented=0;
  runtime.enterInside=async id=>{await new Promise(resolve=>{release=resolve;});return enter(id);};
  const host=createObjectSpacePresentationHost({runtime,movement,THREE,resolveRecord:record,
    sceneAdapter:{mount(){},unmount(){},reparent(){reparented++;}}});
  const pending=host.enterSelected(objectId);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(runtime.getInsideSnapshot().depth,0);
  assert.equal(reparented,0);
  release();await pending;
  assert.equal(runtime.getInsideSnapshot().depth,1);
  assert.equal(reparented,1);
  await host.destroy();
});

test("presentation gates delegate to the canonical transaction without an eager registry commit",async()=>{
  const {runtime,movement}=fakeRuntime(),THREE=fakeThree();
  let transactions=0,eagerCommits=0;
  runtime.enterGate=async gateId=>{assert.equal(gateId,"registered-gate");transactions++;return runtime.enterNested(childId);};
  const host=createObjectSpacePresentationHost({runtime,movement,THREE,
    resolveRecord:id=>id===objectId?record():record(childId,objectId),
    resolveChildren:id=>id===objectId?[record(childId,objectId)]:[],
    gateRegistry:{enter(){eagerCommits++;throw new Error("eager commit forbidden");}},
    sceneAdapter:{mount(){},unmount(){}}});
  await host.enterSelected(objectId);await host.enterGate("registered-gate");
  assert.equal(transactions,1);assert.equal(eagerCommits,0);
  assert.deepEqual(runtime.getInsideSnapshot().objectPath.map(item=>item.objectId),[objectId,childId]);
  assert.equal(host.snapshot().mountedObjectId,childId);
  await host.destroy();
});

test("interior exit publishes an authenticated empty snapshot to all bound endpoints",async()=>{
  const p=projectObjectInformation(record());let revision=7,selectedObjectId=objectId;
  const received=[];
  const endpoint={id:"tv-clear",async bindSnapshot(snapshot){return {...snapshot,sessionId:"tv-session",receiverId:this.id,
    viewContext:{...snapshot.viewContext,sessionId:"tv-session",receiverId:this.id}};},
    async verifyBinding(){return true;},async publishSnapshot(snapshot){received.push(snapshot);},async publishUpdate(snapshot){received.push(snapshot);}};
  const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:()=>({...view(revision),selectedObjectId}),getObjectIndex:()=>objectIndex,endpoints:[endpoint]});
  const interior={objectId,regionId:"information",content:p.evidenceStates.map(item=>({contentId:item.id,kind:item.kind,
    sourcePath:item.sourcePath,ownerObjectId:objectId,present:item.present,value:item.value}))};
  await publisher.publish(interior,p.objectSpace);
  revision=8;selectedObjectId=null;
  const cleared=await publisher.clear();
  assert.equal(cleared.deliveries[0].delivered,true);assert.equal(received.length,2);
  assert.equal(received[1].clearInterior,true);assert.equal(received[1].objectSpace,null);assert.equal(received[1].interior,null);
  assert.equal((await validateObjectSpacePresentationSnapshot(received[1],{objectIndex,expectedSessionId:"tv-session",expectedReceiverId:endpoint.id})).viewRevision,8);
  await assert.rejects(validateObjectSpacePresentationSnapshot({...received[1],interior},{objectIndex}),/CLEAR_CONTENT_MUST_BE_EMPTY/);
});

test("a queued XR clear never replays the prior interior when VR starts",async()=>{
  const {createXrObserverAdapter}=await import("../src/presentation/object-space-presentation.js");
  const immersive={active:false,start(){}},applied=[];
  const observer=createXrObserverAdapter({immersiveSession:immersive,applySnapshot:snapshot=>applied.push(snapshot)});
  const p=projectObjectInformation(record());
  const interior={objectId,regionId:"information",content:p.evidenceStates.map(item=>({contentId:item.id,kind:item.kind,
    sourcePath:item.sourcePath,ownerObjectId:objectId,present:item.present,value:item.value}))};
  const snapshot=await createObjectSpacePresentationSnapshot({viewContext:view(),objectSpace:p.objectSpace,interior,objectIndex});
  await observer.publishSnapshot(await observer.bindSnapshot(snapshot));
  const clear=await createObjectSpacePresentationSnapshot({viewContext:{...view(8),selectedObjectId:null},objectSpace:null,interior:null,clearInterior:true,objectIndex});
  const bound=await observer.bindSnapshot(clear);
  assert.equal(await observer.verifyBinding(clear,bound),true);
  await observer.publishUpdate(bound);
  assert.equal(applied.length,0);
  immersive.active=true;await observer.connect();
  assert.deepEqual(applied,[null]);assert.equal(observer.getSnapshot().pending,false);
});
