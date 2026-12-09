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


const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
const readyEvent='matumbo:hands-eyes-controls-ready';
function surfaceFixture(t){
  const target=new EventTarget(),THREE=fakeThree(),{runtime,movement}=fakeRuntime();
  const listeners=new Set(),add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
  target.addEventListener=(type,fn,options)=>{if(type===readyEvent)listeners.add(fn);add(type,fn,options);};
  target.removeEventListener=(type,fn,options)=>{if(type===readyEvent)listeners.delete(fn);remove(type,fn,options);};
  const doc={created:[],activeElement:null,createElement(tag){
    const node=new EventTarget(),attributes=new Map();
    Object.assign(node,{ownerDocument:doc,tagName:tag.toUpperCase(),children:[],parentNode:null,
      style:{},hidden:false,disabled:false,textContent:'',focusCount:0,
      setAttribute(name,value){attributes.set(name,String(value));},
      getAttribute(name){return attributes.get(name)??null;},
      append(...nodes){for(const child of nodes){child.remove();child.parentNode=this;this.children.push(child);}},
      remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(node=>node!==this);this.parentNode=null;},
      focus(){this.focusCount++;doc.activeElement=this;},
      closest(selector){for(let node=this;node;node=node.parentNode){if(selector==='[data-he-display]'&&node.getAttribute('data-he-display')!==null)return node;}return null;},
    });
    Object.defineProperty(node,'isConnected',{get(){for(let current=this;current;current=current.parentNode)if(current===doc.body)return true;return false;}});
    doc.created.push(node);return node;
  }};
  doc.body=doc.createElement('body');
  const hud=doc.createElement('div'),toolbar=doc.createElement('div'),assemblyHeader=doc.createElement('header');
  hud.id='hud';toolbar.id='immersive-toolbar';doc.body.append(hud,toolbar,assemblyHeader);
  doc.getElementById=id=>doc.created.find(node=>node.id===id&&node.isConnected)??null;
  doc.querySelector=selector=>selector.startsWith('#')?doc.getElementById(selector.slice(1)):null;
  target.document=doc;target.location={href:'https://matumbo.example/index.html?feature=reality-lens&projection-controller=1'};
  target.__TUMBO_HAND_LENS__={}; // Hands is expected; staging must stay detached.
  target.__TUMBO_CANONICAL_OBJECT_RECORDS__=[record()];target.__TUMBO_WORLD_MOVEMENT__=movement;
  let connections=0,opens=0;
  target.__MATUMBO_PRESENTATION_ENDPOINTS__=[{id:'cast-receiver',connect:async()=>{connections++;return true;},disconnect:async()=>{}}];
  target.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__={publish:async()=>{},clear:async()=>{}};
  const statuses=[];
  const bootstrap=installObjectSpacePresentationBootstrap({globalRoot:target,THREE,scene:{traverse(){}},onStatus:state=>statuses.push(state)});
  t.after(()=>bootstrap.destroy({exitRuntime:false}));
  function makeHandsSurface(){
    const panel=doc.createElement('aside');panel.id='hands-eyes-panel';panel.hidden=true;
    const section=doc.createElement('section');section.setAttribute('data-he-display','');section.hidden=true;
    const displayContainer=doc.createElement('div');displayContainer.setAttribute('data-he-display-actions','');
    panel.append(section);section.append(displayContainer);doc.body.append(panel);
    const trigger=doc.createElement('button');trigger.id='hands-eyes-trigger';assemblyHeader.append(trigger);
    const api={displayContainer,open(){opens++;panel.hidden=false;}};
    target.__TUMBO_HANDS_EYES__=api;
    return {api,panel,section,displayContainer,trigger};
  }
  const notify=surface=>target.dispatchEvent(new CustomEvent(readyEvent,{detail:surface.api}));
  const start=async()=>{target.__TUMBO_OBJECT_SPACE__=runtime;await nextTurn();assert.ok(bootstrap.host,JSON.stringify(statuses));};
  const present=()=>doc.created.find(node=>node.getAttribute('aria-label')==='Present world on TV or projector');
  return {target,doc,hud,toolbar,assemblyHeader,listeners,bootstrap,makeHandsSurface,notify,start,present,opens:()=>opens,connections:()=>connections};
}

async function assertRepeatedReadyAndTeardown(f,surface,nodes){
  const elsewhere=f.doc.createElement('button');f.doc.body.append(elsewhere);elsewhere.focus();
  f.notify(surface);f.notify(surface);await nextTurn();
  assert.deepEqual(surface.displayContainer.children,nodes,'readiness must not replace or duplicate existing controls');
  assert.equal(f.opens(),1,'explicit route opens its existing panel once');
  assert.equal(f.doc.activeElement,elsewhere,'repeated readiness must not steal focus');
  assert.equal(f.connections(),0,'opening controls must not open a platform chooser');
  assert.equal(f.listeners.size,1);
  await f.bootstrap.destroy({exitRuntime:false});
  assert.equal(f.listeners.size,0,'bootstrap must remove its ready listener');
  assert.equal(surface.section.hidden,true);assert.deepEqual(surface.displayContainer.children,[]);
  f.notify(surface);await nextTurn();
  assert.equal(f.opens(),1);assert.deepEqual(surface.displayContainer.children,[]);
}

test('Hands ready before runtime mounts one control set and opens the explicit route only once',async t=>{
  const f=surfaceFixture(t),surface=f.makeHandsSurface();
  f.notify(surface);
  assert.equal(f.opens(),0,'a surface ready event without mounted controls must not open an empty panel');
  await f.start();
  const present=f.present(),nodes=[...surface.displayContainer.children];
  assert.ok(present);assert.ok(nodes.includes(present));assert.equal(present.parentNode,surface.displayContainer);
  assert.equal(f.hud.children.length,0);assert.equal(surface.section.hidden,false);
  assert.equal(f.opens(),1);assert.equal(f.doc.activeElement,present);assert.equal(present.focusCount,1);
  assert.equal(surface.trigger.parentNode,f.toolbar);assert.equal(f.assemblyHeader.children.length,0);
  await assertRepeatedReadyAndTeardown(f,surface,nodes);
});

test('Runtime before Hands ready relocates the staged original nodes and keeps teardown final',async t=>{
  const f=surfaceFixture(t);await f.start();
  const present=f.present();assert.ok(present);const staging=present.parentNode,nodes=[...staging.children];
  assert.equal(staging.isConnected,false,'expected Hands controls must not flash in the unrelated HUD');
  assert.equal(f.hud.children.length,0);assert.equal(f.opens(),0);assert.equal(present.focusCount,0);
  const surface=f.makeHandsSurface();f.notify(surface);await nextTurn();
  assert.deepEqual(staging.children,[]);assert.deepEqual(surface.displayContainer.children,nodes);
  assert.equal(present.parentNode,surface.displayContainer);assert.equal(surface.section.hidden,false);
  assert.equal(f.opens(),1);assert.equal(f.doc.activeElement,present);assert.equal(present.focusCount,1);
  assert.equal(surface.trigger.parentNode,f.toolbar);assert.equal(f.assemblyHeader.children.length,0);
  await assertRepeatedReadyAndTeardown(f,surface,nodes);
});
