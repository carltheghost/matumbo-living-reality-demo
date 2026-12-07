// Component fixture: actual Three.js geometry, WorldMovement and ObjectSpace;
// DOM and Assembly attachment ports are adapted. This is not browser evidence.
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {element,UiEvent} from './dom-adapter.mjs';
import {createWorldMovement} from '../src/render/world-movement.js';
import {createObjectSpaceRuntime} from '../src/render/object-space-runtime.js';
import {createObjectInteriorScene} from '../src/render/object-interior.js';
import {createProtectedObjectSpaceRenderer} from '../src/render/protected-objectspace-renderer.js';

export const ids=['a','b','c'].map(letter=>'obj_'+letter.repeat(32));
export const marker='SYNTHETIC_PRIVATE_DETAIL_<img src=x onerror=alert(1)>';
export const flush=()=>new Promise(resolve=>setImmediate(resolve));
export const response=(value,ok=true)=>({ok,headers:new Headers({'content-type':'application/json'}),json:async()=>value});
export function publicRecords(){return ids.map((id,i)=>({id,schema:'matumbo.living-object',version:'3.1',
  identity:{objectId:id,kind:'room'},revision:{aggregate:1},worldVersion:'1',parentObjectId:i===1?ids[0]:null,information:{}}));}

export function fixture(options={}){
  const records=options.records??publicRecords(),session=options.session??{sessionId:'synthetic-session',authorizationEpoch:1};
  const worldId=options.worldId??'fixture-world';
  const document=element('document');document.ownerDocument=document;
  document.createElement=tag=>{
    const node=element(tag,document);
    node.contains=other=>{for(let current=other;current;current=current.parentNode)if(current===node)return true;return false;};
    return node;
  };
  const views=new Map();
  for(const id of [...ids,'neighbor','pinned']){
    const panel=document.createElement('section');panel.id='panel-'+id;
    const entries=document.createElement('div'),detail=document.createElement('pre'),status=document.createElement('span'),draft=document.createElement('input');
    draft.value='unsaved '+id;panel.append(entries,detail,status,draft);document.append(panel);
    views.set(id,{featureId:id,panel,entries,detail,status,draft});
  }
  const scene=new THREE.Scene(),roots=new Map([...views.keys()].map(id=>[id,new THREE.Group()]));
  roots.forEach((root,id)=>{root.name=id;root.userData.locked=id==='pinned';scene.add(root);});
  const live=new Map(['neighbor','pinned'].map(id=>[id,views.get(id).panel]));
  const state={active:true,mode:'present',selectedId:ids[0],surfaceContextRevision:0,reality:{activeId:'fixture-workspace'}};
  const released=[],published=[],mounts=[];
  const assembly={
    getSnapshot:()=>({...state,liveSurfaces:[...live].map(([featureId,panel])=>({featureId,panelId:panel.id}))}),
    mountFeatureSurface(featureId,panel){
      if(options.rejectMount)return false;
      for(const [id,value] of live)if(value===panel&&id!==featureId)this.clearFeatureSurface(id,{closePanel:false});
      live.set(featureId,panel);return true;
    },
    clearFeatureSurface(featureId){const panel=live.get(featureId);live.delete(featureId);released.push(featureId);
      if(panel)document.dispatchEvent(new UiEvent('matumbo:reality-lens-surface-attachment',{detail:{panelId:panel.id,attached:false}}));},
  };
  const controls=new THREE.EventDispatcher();controls.target=new THREE.Vector3(0,1,0);controls.update=()=>{};controls.enabled=true;
  const camera=new THREE.PerspectiveCamera();camera.position.set(0,1,10);
  let time=0;
  const movement=createWorldMovement({THREE,camera,controls,documentRoot:null,domElement:null,
    worldId,worldVersion:'1',sessionId:session.sessionId,now:()=>time,
    getObjectIndex:()=>({worldVersion:'1',objectIds:new Set(ids)})});
  const resolveRecord=options.resolveRecord??(async id=>records.find(record=>record.id===id));
  const runtime=createObjectSpaceRuntime({movement,resolveRecord,
    resolveChildren:id=>records.filter(record=>record.parentObjectId===id),worldId,worldVersion:'1',
    getSessionContext:()=>session,reducedMotion:options.reducedMotion??false,
    getDeviceCapabilities:()=>({maxObjectSpaceDepth:4,maxMountedArtifacts:96}),
    getPresentationPublisher:()=>({publish(...value){published.push(value);},clear(){}}),
    mountInterior(record,manifest){
      const index={schema:'matumbo.interior-content/v1',objectId:record.id,regions:[{id:'information',kind:'information',label:'Public navigation',count:1,entries:[{id:'public-route',kind:'information',label:'Public route'}]}]};
      const geometry=createObjectInteriorScene({THREE,scene,record,position:{x:0,y:0,z:0},contentIndex:index,autoMount:false});
      mounts.push(geometry);
      return {entry:{x:0,y:1,z:3},inside:{x:0,y:1,z:0},target:{x:0,y:1,z:-1},solids:[],
        artifactCount:geometry.artifactCount,durationMs:800,commit:async()=>{await options.onCommit?.(record);return geometry.commit();},dispose:geometry.dispose};
    }});
  const fetchCalls=[];
  async function defaultFetch(url,request){
    const body=JSON.parse(request.body),binding={...body,sessionId:session.sessionId};delete binding.contentId;
    const handle=String.fromCharCode(65+ids.indexOf(body.objectId)).repeat(43);
    if(session.revoked)return response({},false);
    return response(url.endsWith('/manifest')?{schema:'matumbo.contextual-region/v1',...binding,entries:[{id:handle,kind:'information',label:'Artifact 1'}]}:
      {schema:'matumbo.contextual-content/v1',...binding,contentId:body.contentId,content:{id:body.contentId,kind:'information',value:marker+body.objectId},readOnly:true});
  }
  const fetchImpl=async(url,request)=>{fetchCalls.push({url,request});return options.fetchImpl?options.fetchImpl(url,request,defaultFetch):defaultFetch(url,request);};
  const resolveContext=options.resolveContext??(async context=>{
    if(session.revoked)throw new Error('DENIED');
    const {signal,...binding}=context;return binding;
  });
  const bridge=createProtectedObjectSpaceRenderer({runtime,assembly,fetchImpl,getSessionContext:()=>session,
    resolveContext,resolveRecord,getSurface:id=>views.get(id),eventTarget:document,
    mountIndex({index,context}){
      const geometry=createObjectInteriorScene({THREE,scene,record:{id:context.objectId,worldVersion:'1'},position:{x:0,y:0,z:0},contentIndex:index});
      mounts.push(geometry);return geometry;
    }});
  async function settle(promise){
    let done=false,value,error;promise.then(result=>{value=result;done=true;},failure=>{error=failure;done=true;});
    for(let i=0;i<3000&&!done;i++){
      await flush();time+=1000;movement.update(1);
      if(i%50===49)await new Promise(resolve=>setTimeout(resolve,1));
    }
    assert.ok(done,'bounded component operation completed');if(error)throw error;return value;
  }
  const select=id=>{state.selectedId=id;};
  const handle=id=>views.get(id).entries.children[0]?.dataset.protectedArtifact;
  async function open(id=ids[0]){select(id);return settle(bridge.enterInside(id));}
  function destroy(){bridge.dispose();runtime.destroy();movement.destroy();}
  return {bridge,runtime,assembly,movement,camera,controls,scene,roots,views,live,state,session,records,fetchCalls,released,published,mounts,document,
    settle,select,handle,open,destroy,advance(){time+=1000;movement.update(1);}};
}
