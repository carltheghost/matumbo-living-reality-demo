import test from "node:test";
import assert from "node:assert/strict";
import {installObjectSpacePresentationBootstrap} from "../src/presentation/object-space-presentation-bootstrap.js";

const objectId="obj_0123456789abcdef0123456789abcdef";
const childId="obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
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
    enterInside(id){const parent=stack.at(-1);if(parent)movement.enterNestedInterior({objectId:id});else movement.enterInterior({objectId:id});stack.push({objectId:id});return this.getInsideSnapshot();},
    enterNested(id){return this.enterInside(id);},
    exitInside(){if(!stack.length)return false;if(stack.length>1){stack.pop();movement.exitNestedInterior();}else{stack.pop();movement.exitInterior();}return true;},
    getInsideSnapshot(){return Object.freeze({inside:stack.length>0,depth:stack.length,objectPath:stack.map(x=>({objectId:x.objectId})),breadcrumbs:stack.map(x=>({objectId:x.objectId})),current:stack.length?{navigation:{currentNodeId:"identity",currentNode:{label:"Identity"},navigationDepth:stack.length}}:null});},
  };
  return {runtime,movement};
}

async function implicitBootstrapFixture(t) {
  const target=new EventTarget(),THREE=fakeThree(),{runtime,movement}=fakeRuntime();
  const roots=[objectId,childId].map(id=>{
    const content=new THREE.Group();content.userData={interiorContent:true};
    const interior=new THREE.Group();interior.userData={objectInterior:true,canonicalObjectId:id};interior.add(content);
    return interior;
  });
  const scene={traverse(fn){const visit=node=>{fn(node);for(const child of node.children??[])visit(child);};roots.forEach(visit);}};
  const publications=[];
  const publisher={publish:async(interior,objectSpace)=>{publications.push({interior,objectSpace});return {deliveries:[]};},clear:async()=>{}};
  const observer={id:"local-xr-observer"};
  const session=()=>({sessionId:"owner-session",principalId:"owner"});
  const gates={enter(){throw Error("not used in this test");}};
  target.__TUMBO_CANONICAL_OBJECT_RECORDS__=[record(),record(childId,objectId)];
  target.__TUMBO_WORLD_MOVEMENT__=movement;
  target.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__=publisher;
  target.__MATUMBO_PRESENTATION_ENDPOINTS__=[observer];
  target.__TUMBO_XR_PRESENTATION_OBSERVER__=observer;
  target.__MATUMBO_GET_SESSION_CONTEXT__=session;
  target.__MATUMBO_INTERIOR_GATE_REGISTRY__=gates;
  let runtimeDetail;
  target.addEventListener("matumbo:object-space-runtime-ready",event=>{runtimeDetail=event.detail;});
  const ready=new Promise(resolve=>target.addEventListener("matumbo:object-space-presentation-ready",resolve,{once:true}));
  const bootstrap=installObjectSpacePresentationBootstrap({globalRoot:target,THREE,scene});
  t.after(()=>bootstrap.destroy());
  // Actual main publishes these globals; it supplies no explicit ready-event detail.
  target.__TUMBO_OBJECT_SPACE__=runtime;
  await ready;
  return {host:bootstrap.host,target,runtime,movement,publications,publisher,observer,session,gates,runtimeDetail};
}

test("implicit production bootstrap retains children declared by canonical identity",async t=>{
  const {host,runtime,runtimeDetail}=await implicitBootstrapFixture(t);
  assert.deepEqual(runtimeDetail.resolveChildren(objectId).map(item=>item.identity.objectId),[childId]);
  await host.enterSelected(objectId);
  await host.enterNested(childId);
  assert.deepEqual(runtime.getInsideSnapshot().objectPath.map(item=>item.objectId),[objectId,childId]);
});

test("implicit production bootstrap reuses the canonical publisher, XR observer and owner providers",async t=>{
  const {host,publications,publisher,observer,session,gates,runtimeDetail}=await implicitBootstrapFixture(t);
  assert.equal(runtimeDetail.publisher,publisher);
  assert.equal(runtimeDetail.endpointAdapters[0],observer);
  assert.equal(runtimeDetail.getSessionContext,session);
  assert.equal(runtimeDetail.gateRegistry,gates);
  assert.deepEqual(runtimeDetail.getObjectIndex(),{worldVersion:"v1",objectIds:new Set([objectId,childId])});
  assert.deepEqual(host.snapshot().endpointIds,["local-xr-observer"]);
  await host.enterSelected(objectId);
  assert.ok(publications.some(publication=>publication.interior.objectId===objectId));
});


async function optionalPresentationFixture(t,{href,endpointId="cast-receiver",explicitUrl=null}={}) {
  const target=new EventTarget(),THREE=fakeThree(),{runtime,movement}=fakeRuntime(),statuses=[];
  const document={createElement:()=>({setAttribute(){},addEventListener(){},remove(){}})};
  const container={ownerDocument:document,append(){}};
  document.body=container;document.querySelector=selector=>selector==="#hud"?container:null;
  target.document=document;target.location={href};target.PresentationRequest=class {};
  const suppliedEndpoint={id:endpointId,async connect(){return true;}};
  target.__TUMBO_CANONICAL_OBJECT_RECORDS__=[record()];
  target.__TUMBO_WORLD_MOVEMENT__=movement;
  target.__MATUMBO_PRESENTATION_ENDPOINTS__=[suppliedEndpoint];
  target.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__={async publish(){},async clear(){}};
  if(explicitUrl!==null)target.__MATUMBO_PRESENTATION_RECEIVER_URL__=explicitUrl;
  let readyDetail;
  target.addEventListener("matumbo:object-space-runtime-ready",event=>{readyDetail=event.detail;});
  const bootstrap=installObjectSpacePresentationBootstrap({globalRoot:target,THREE,scene:{traverse(){}},onStatus:status=>statuses.push(status)});
  t.after(()=>bootstrap.destroy({exitRuntime:false}));
  target.__TUMBO_OBJECT_SPACE__=runtime;
  await new Promise(resolve=>setImmediate(resolve));
  return {target,bootstrap,statuses,suppliedEndpoint,readyDetail};
}

test("HTTP loopback keeps the canonical host and configured endpoints when PresentationRequest is exposed",async t=>{
  for(const endpointId of ["cast-receiver","presentation-projector"]) {
    const f=await optionalPresentationFixture(t,{href:"http://127.0.0.1:8123/index.html",endpointId});
    assert.ok(f.target.__TUMBO_OBJECT_SPACE_PRESENTATION__,JSON.stringify(f.statuses));
    assert.deepEqual(f.bootstrap.host.snapshot().endpointIds,[endpointId]);
    assert.equal(f.readyDetail.endpointAdapters[0],f.suppliedEndpoint);
    assert.equal(f.statuses.at(-1).state,"ready");
  }
});

test("HTTPS bootstrap still discovers a secure Presentation receiver alongside configured endpoints",async t=>{
  const f=await optionalPresentationFixture(t,{href:"https://matumbo.example/world/index.html"});
  assert.ok(f.target.__TUMBO_OBJECT_SPACE_PRESENTATION__,JSON.stringify(f.statuses));
  assert.deepEqual(f.bootstrap.host.snapshot().endpointIds,["cast-receiver","presentation-projector"]);
  assert.equal(f.readyDetail.endpointAdapters[0],f.suppliedEndpoint);
});

test("explicit insecure receiver configuration still fails the adapter HTTPS contract",async t=>{
  const f=await optionalPresentationFixture(t,{href:"http://127.0.0.1:8123/index.html",explicitUrl:"http://127.0.0.1:8123/presentation-receiver.html"});
  assert.equal(f.target.__TUMBO_OBJECT_SPACE_PRESENTATION__,null);
  assert.equal(f.statuses.at(-1).reason,"PRESENTATION_API_OR_SECURE_RECEIVER_URL_UNAVAILABLE");
});
