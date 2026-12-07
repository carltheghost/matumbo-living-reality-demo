/** Acceptance composition only. The actual renderer, movement runtime,
 * ObjectSpace transactions and encrypted inspection adapter are imported.
 * Authority lives in the isolated Python fixture, never this browser page. */
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createRealityAssembly,livingReadingInsets} from '/src/render/reality-assembly.js';
import {realityObjectSurfaceEngine} from '/src/domains/reality-object-engine.js';
import {realityLensEngine} from '/src/domains/reality-lens-engine.js';
import {createWorldMovement} from '/src/render/world-movement.js';
import {createObjectSpaceRuntime} from '/src/render/object-space-runtime.js';
import {createObjectInteriorScene} from '/src/render/object-interior.js';
import {assertProtectedContentIndex} from '/src/render/contextual-content-client.js';
import {createProtectedObjectSpaceRenderer} from '/src/render/protected-objectspace-renderer.js';

const IDS=Object.freeze({parentA:'obj_'+'a'.repeat(32),child:'obj_'+'b'.repeat(32),parentB:'obj_'+'c'.repeat(32),neighbor:'fixture-neighbor',pinned:'fixture-pinned'});
const labels=new Map([[IDS.parentA,'Parent A'],[IDS.child,'Nested child'],[IDS.parentB,'Parent B'],[IDS.neighbor,'Ordinary neighbor'],[IDS.pinned,'Pinned companion']]);
// Canonical authority IDs and Assembly feature references have independent
// contracts. Preserve both; only the fixture host maps between the namespaces.
const featureIds=new Map([...labels.keys()].map(id=>[id,id.replaceAll('_','-')]));
const objectIds=new Map([...featureIds].map(([id,featureId])=>[featureId,id]));
const featureIdFor=id=>featureIds.get(id)??null;
const objectIdFor=featureId=>objectIds.get(featureId)??null;
const protectedIds=new Set([IDS.parentA,IDS.child,IDS.parentB]);
const loading=document.getElementById('fixture-loading');
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const panelById=new Map(),publicInteriors=new Map(),privateInteriors=new Set(),stagedLayouts=new Map();
const publicTargets=[],inputEvents=[],frameTimes=[],operationResults=[];
let state=null,records=[],session=null,assembly,bridge,runtime,movement,selectedId=null,busy=false;
let lastFrame=performance.now(),disposed=false,frames=0;

async function readJSON(url,{signal}={}){
  const response=await fetch(url,{signal,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok)throw new Error('FIXTURE_AUTHORITY_UNAVAILABLE:'+response.status);
  if(!response.headers.get('content-type')?.startsWith('application/json'))throw new Error('FIXTURE_JSON_REQUIRED');
  return response.json();
}
async function refreshState(signal){
  try{
    const next=await readJSON('/fixture/state',{signal});
    if(!Array.isArray(next.records)||typeof next.worldId!=='string'||typeof next.worldVersion!=='string')throw new Error('FIXTURE_STATE_INVALID');
    state=next;records=next.records;session=next.session;
    return next;
  }catch(error){
    if(!signal?.aborted){session=null;bridge?.sync();}
    throw error;
  }
}
function recordId(record){return record?.identity?.objectId??record?.objectId??record?.id;}
function recordParent(record){
  for(const part of [record,record?.identity,record?.objectSpace?.connection,record?.connection])if(part&&Object.hasOwn(part,'parentObjectId'))return part.parentObjectId;
  return null;
}
function currentRecord(id){return records.find(record=>recordId(record)===id)??null;}
async function resolveRecord(id,{signal}={}){await refreshState(signal);return currentRecord(id);}

const scene=new THREE.Scene();
const world=new THREE.Group();world.name='fixture-public-world';scene.add(world);
const camera=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,.01,3000);camera.position.set(36,25,110);
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight);
renderer.domElement.dataset.worldCanvas='true';renderer.domElement.setAttribute('aria-label','maTumbo existing Three.js world');
document.body.prepend(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xd6e9ff,0x1a2633,2));
const light=new THREE.DirectionalLight(0xffebc2,2);light.position.set(20,40,20);scene.add(light);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;
controls.target.set(0,2,0);controls.update();
const initialRefs={renderer,camera,controls,canvas:renderer.domElement,roots:new Map(),panels:new Map()};

function statusText(error){
  // Error codes are bounded; no response body or protected value is logged.
  return String(error?.message??error).slice(0,180);
}
function activeObjectId(){return runtime?.getInsideSnapshot().objectPath.at(-1)?.objectId??null;}
function showStatus(id,text){const surface=panelById.get(id);if(surface)surface.status.textContent=text;}
function renderPath(){
  const snapshot=runtime.getInsideSnapshot(),path=snapshot.breadcrumbs.map(item=>labels.get(item.objectId)??'Object').join(' / ');
  for(const [id,surface] of panelById){
    if(!protectedIds.has(id))continue;
    surface.panel.querySelector('[data-fixture-state]').textContent=path?'Inside '+path:'Outside · select Enter contents';
    surface.panel.querySelector('[data-enter-root]').hidden=activeObjectId()===id;
    surface.panel.querySelector('[data-back]').disabled=snapshot.depth===0;
  }
}
function refreshChildren(id){
  const surface=panelById.get(id);if(!surface?.children)return;
  surface.children.replaceChildren();
  for(const child of records.filter(record=>recordParent(record)===id)){
    const childId=recordId(child);if(!protectedIds.has(childId))continue;
    const button=document.createElement('button');button.type='button';button.dataset.enterChild=childId;
    button.textContent='Enter '+labels.get(childId);
    button.addEventListener('click',()=>runOperation('enter-nested',id,async()=>{
      prepareCanonicalNavigation(childId);
      await bridge.enterNested(childId);
      refreshChildren(childId);
    }));
    surface.children.append(button);
  }
}
function prepareCanonicalNavigation(id){
  // Select the real owner first. The existing Controls start seam cancels the
  // Assembly click approach and resize anchor before #205 takes the camera.
  if(id&&assembly.getSnapshot().selectedId!==featureIdFor(id))assembly.focusFeature(featureIdFor(id));
  controls.dispatchEvent({type:'start'});
}
async function runOperation(name,ownerId,operation){
  if(busy)return false;
  busy=true;showStatus(ownerId,'Working…');
  try{
    await operation();renderPath();
    operationResults.push({name,ownerId,status:'PASS',path:runtime.getInsideSnapshot().objectPath.map(item=>item.objectId)});
    showStatus(activeObjectId()??ownerId,'Ready');return true;
  }catch(error){
    // A rejected child transaction leaves the original ObjectSpace frame in
    // place. Restore its selected owner without starting a competing approach.
    if(activeObjectId())prepareCanonicalNavigation(activeObjectId());
    const code=statusText(error);showStatus(ownerId,code);
    operationResults.push({name,ownerId,status:'REJECTED',code,path:runtime.getInsideSnapshot().objectPath.map(item=>item.objectId)});
    renderPath();return false;
  }finally{busy=false;if(operationResults.length>100)operationResults.shift();}
}
function button(parent,label,handler,attrs={}){
  const result=document.createElement('button');result.type='button';result.textContent=label;
  for(const [name,value] of Object.entries(attrs))result.setAttribute(name,value);
  result.addEventListener('click',handler);parent.append(result);return result;
}
function makeSurface(id){
  if(!labels.has(id))throw new Error('FIXTURE_UNKNOWN_SURFACE_OWNER');
  if(panelById.has(id))return panelById.get(id);
  const panel=document.createElement('section');panel.id='fixture-panel-'+id;panel.className='fixture-owner';panel.hidden=true;
  panel.setAttribute('aria-label',labels.get(id));panel.dataset.fixtureOwner=id;
  const header=document.createElement('header'),title=document.createElement('h2');title.textContent=labels.get(id);header.append(title);panel.append(header);
  const note=document.createElement('p');note.dataset.simulation='';note.textContent='Synthetic authorized fixture · local simulation';panel.append(note);
  const status=document.createElement('p');status.setAttribute('role','status');status.dataset.protectedStatus='';status.textContent='Ready';
  const surface={featureId:featureIdFor(id),panel,entries:null,detail:null,status,children:null};panelById.set(id,surface);initialRefs.panels.set(id,panel);
  if(protectedIds.has(id)){
    const path=document.createElement('p');path.dataset.fixtureState='';path.textContent='Outside · select Enter contents';panel.append(path);
    const actions=document.createElement('div');actions.className='fixture-actions';panel.append(actions);
    button(actions,'Enter contents',()=>runOperation('enter-root',id,async()=>{
      prepareCanonicalNavigation(id);await bridge.enterInside(id,'object:contents');refreshChildren(id);
    }),{'data-enter-root':''});
    button(actions,'Back one level',()=>runOperation('back',id,async()=>{
      const path=runtime.getInsideSnapshot().objectPath;
      prepareCanonicalNavigation(path.at(-2)?.objectId??null);await bridge.back();
      const parent=activeObjectId();if(parent)refreshChildren(parent);
    }),{'data-back':''});
    button(actions,'Refresh access',()=>runOperation('refresh',id,async()=>{
      await refreshState();bridge.sync();await bridge.refresh();refreshChildren(activeObjectId()??id);
    }),{'data-refresh':''});
    const children=document.createElement('div');children.className='fixture-actions';children.dataset.nestedObjects='';surface.children=children;panel.append(children);
    const entries=document.createElement('div');entries.dataset.protectedEntries='';entries.setAttribute('aria-label','Protected artifacts');surface.entries=entries;panel.append(entries);
    const detail=document.createElement('div');detail.dataset.protectedDetail='';detail.setAttribute('aria-label','Authorized object detail');surface.detail=detail;panel.append(detail);
  }else{
    const label=document.createElement('label');label.textContent='Owner-local draft';
    const input=document.createElement('input');input.type='text';input.maxLength=80;input.setAttribute('aria-label',labels.get(id)+' draft');input.dataset.ownerDraft='';label.append(input);panel.append(label);
    const disclosure=document.createElement('details'),summary=document.createElement('summary'),content=document.createElement('p');
    summary.textContent='Keep this object open';content.textContent='This disclosure and draft belong to this same object while protected navigation changes.';disclosure.append(summary,content);panel.append(disclosure);
  }
  const links=document.createElement('div');links.className='fixture-actions';links.dataset.neighborLinks='';panel.append(links);
  for(const target of [IDS.neighbor,IDS.pinned,IDS.parentA,IDS.parentB])if(target!==id)button(links,'Open '+labels.get(target),()=>openFeature(target),{'data-open-owner':target});
  button(header,'Close',()=>{
    if(protectedIds.has(id)&&activeObjectId()===id)bridge.close();
    panel.hidden=true;assembly.clearFeatureSurface(featureIdFor(id),{closePanel:false});bridge.sync();
  },{'aria-label':'Close '+labels.get(id),'data-close-owner':id});
  panel.append(status);document.body.append(panel);refreshChildren(id);return surface;
}
function openFeature(id){
  if(!labels.has(id))return false;
  assembly.focusFeature(featureIdFor(id));
  const surface=makeSurface(id);surface.panel.hidden=false;
  if(assembly.mountFeatureSurface(featureIdFor(id),surface.panel)!==true)throw new Error('FIXTURE_SURFACE_ATTACH_FAILED');
  bridge?.sync();renderPath();return true;
}

// Canonical staging and protected artifacts share the same spatial reference.
// The fixture chooses a chamber large enough to read the existing owner's face
// from inside it. This is declared fixture presentation geometry, never a ledger.
function chamberFor(id){
  const root=assembly.getFeatureObject(featureIdFor(id))?.root;if(!root)throw new Error('FIXTURE_OWNER_ROOT_REQUIRED');
  root.updateWorldMatrix(true,false);
  const position=root.getWorldPosition(new THREE.Vector3());
  const object=assembly.getSnapshot().objects.find(item=>item.id===featureIdFor(id));
  const projection=realityObjectSurfaceEngine.readingProjection({shape:object.shape,viewportWidth:innerWidth,viewportHeight:innerHeight});
  const chrome=[...document.querySelectorAll('#reality-assembly .assembly-header,#reality-assembly .assembly-toolbar')]
    .filter(element=>!element.hidden&&getComputedStyle(element).display!=='none').map(element=>element.getBoundingClientRect());
  const insets=livingReadingInsets({chromeRects:chrome,viewportHeight:innerHeight,projection});
  // Every Assembly feature in this fixture has assemblyTier=tab, whose base
  // scale is 1. Reuse its published reading frame and focus scale, including
  // mobile stretch/insets, instead of inventing a camera fit in the driver.
  const focusScale=realityLensEngine.profile.focus.maxScale;
  const frame=realityObjectSurfaceEngine.readingFrame({shape:object.shape,size:object.size,approachScale:focusScale,
    stretch:projection.stretch,viewportWidth:innerWidth,viewportHeight:innerHeight,fov:camera.fov,...insets,maxDistance:190});
  const unit=object.size*focusScale,radius=Math.max(unit*12,frame.distance*1.6),height=Math.max(unit*10,frame.distance*2);
  const center=position.clone().add(new THREE.Vector3(0,-height*.2,0));
  const forward=camera.position.clone().sub(controls.target);if(forward.length()<1)forward.set(54,36,164);forward.normalize();
  const target=position.clone().addScaledVector(camera.up,-frame.targetYOffset);
  const inside=target.clone().addScaledVector(forward,frame.distance);
  const entry=target.clone().addScaledVector(forward,frame.distance*1.15);
  const record=currentRecord(id),interiorRecord={...record,id,type:'object',interior:{archetype:'object',geometry:{radius,height,entryRadius:unit,clearanceRadius:.15}}};
  return {root,position,center,inside,entry,target,interiorRecord,unit,orbitMax:Math.max(4,frame.distance*1.4),readingDistance:frame.distance};
}
function contentIndexFromManifest(record,manifest,options){
  const objectId=recordId(record);
  return {schema:'matumbo.interior-content/v1',objectId,objectRevision:options.objectRevision,sourceRevision:options.sourceRevision,
    worldVersion:state.worldVersion,sessionId:options.sessionId,
    regions:manifest.nodes.filter(node=>node.navigationOnly!==true&&Array.isArray(node.content)&&node.content.length).map(node=>({
      id:node.regionId??node.id,label:node.label??node.id,kind:'information',count:node.content.length,
      entries:node.content.map(item=>({...item,id:item.contentId??item.id,label:item.label??item.contentId??item.id})),
    }))};
}
function mountInterior(record,manifest,options){
  const id=recordId(record),layout=chamberFor(id);
  stagedLayouts.set(id,layout);
  const interior=createObjectInteriorScene({THREE,scene,record:layout.interiorRecord,position:layout.center,
    contentIndex:contentIndexFromManifest(record,manifest,options),autoMount:false});
  const solids=interior.colliders.map(solid=>({x:solid.x+layout.center.x,y:solid.y+layout.center.y,z:solid.z+layout.center.z,radius:solid.radius}));
  let committed=false;
  return {entry:layout.entry,inside:layout.inside,target:layout.target,solids,occluders:[],clearanceRadius:.15,
    durationMs:reducedMotion?120:650,scale:layout.unit,artifactCount:interior.artifactCount,
    commit(){interior.commit();committed=true;publicInteriors.set(id,{interior,layout});},
    dispose(){interior.dispose();if(stagedLayouts.get(id)===layout)stagedLayouts.delete(id);if(committed&&publicInteriors.get(id)?.interior===interior)publicInteriors.delete(id);},
  };
}
function mountIndex({index,context}){
  assertProtectedContentIndex(index);
  const id=context.objectId,layout=publicInteriors.get(id)?.layout??chamberFor(id);
  const interior=createObjectInteriorScene({THREE,scene,record:layout.interiorRecord,position:layout.center,contentIndex:index,autoMount:false,
    onContentTarget(target){if(!target.userData.protected)return;publicTargets.push(target);return()=>{const i=publicTargets.indexOf(target);if(i>=0)publicTargets.splice(i,1);};},
  });
  // The canonical stage already owns the shell. Keep this factory's safe
  // opaque markers/labels only; no extra room or second rendering loop.
  for(const child of interior.group.children)if(!child.userData.interiorContent&&!child.userData.interiorRegion)child.visible=false;
  interior.commit();privateInteriors.add(interior);
  return {dispose(){privateInteriors.delete(interior);interior.dispose();}};
}

await refreshState();
const features=[...labels].map(([id,label])=>({id:featureIdFor(id),label,description:protectedIds.has(id)?'Inspect authorized synthetic encrypted content in this object.':'A separate live object with its own draft and controls.',
  boundary:'Synthetic acceptance only; no production authority or records.',sources:['synthetic-authorized-fixture'],initialTabShape:'rectangle'}));
assembly=createRealityAssembly({THREE,renderer,scene,camera,controls,world,targets:[],features,reducedMotion,
  relationships:Object.fromEntries([[IDS.parentA,[IDS.child,IDS.neighbor,IDS.pinned]],[IDS.child,[IDS.parentA]],[IDS.parentB,[IDS.child]]]
    .map(([id,neighbors])=>[featureIdFor(id),neighbors.map(featureIdFor)])),
  onNavigate:id=>openFeature(objectIdFor(id)),onSpaceNavigate(){},onSurfaceClose(featureId){const surface=panelById.get(objectIdFor(featureId));if(surface)surface.panel.hidden=true;bridge?.sync();},
  readFeature:id=>({summary:protectedIds.has(objectIdFor(id))?'Authorized encrypted fixture':'Independent neighboring owner'}),
});
for(const id of labels.keys())initialRefs.roots.set(id,assembly.getFeatureObject(featureIdFor(id))?.root);
movement=createWorldMovement({THREE,camera,controls,domElement:renderer.domElement,documentRoot:document,
  worldId:state.worldId,worldVersion:state.worldVersion,sessionId:session?.sessionId,presenterId:'fixture-presenter',
  getObjectIndex:()=>({worldVersion:state.worldVersion,objectIds:new Set(records.map(recordId))}),
  getSelectedObjectId:()=>selectedId,onSelectedObjectId:id=>{selectedId=id;},
  resolveObjectPosition:id=>assembly.getFeatureObject(featureIdFor(id))?.root.getWorldPosition(new THREE.Vector3())??null,getColliders:()=>[],
});
// #205 deliberately defaults tiny interiors to a four-unit orbit maximum.
// These fixture chambers surround the existing, larger reading surfaces.
// Set only the existing OrbitControls range on #205's actual arrival event;
// #205 still writes every pose and captures/restores these bounds on Back.
// This is host geometry composition, never a test-driver camera mutation.
for(const type of ['interior-entered','nested-interior-entered'])movement.subscribe(type,()=>{
  const layout=stagedLayouts.get(movement.interiorObjectId);
  if(layout)controls.maxDistance=layout.orbitMax;
});
runtime=createObjectSpaceRuntime({movement,resolveRecord,resolveChildren:id=>records.filter(record=>recordParent(record)===id),mountInterior,
  worldId:state.worldId,worldVersion:state.worldVersion,reducedMotion,getSessionContext:()=>session,
  getDeviceCapabilities:()=>({maxObjectSpaceDepth:4,maxMountedArtifacts:96}),onSnapshot:()=>renderPath(),
});
bridge=createProtectedObjectSpaceRenderer({runtime,assembly,fetchImpl:fetch.bind(globalThis),getSessionContext:()=>session,
  resolveContext:({objectId,regionId,signal})=>readJSON('/fixture/context?'+new URLSearchParams({objectId,regionId}),{signal}),
  resolveRecord,getSurface:makeSurface,mountIndex,eventTarget:document,
});
for(const id of labels.keys())makeSurface(id);

const raycaster=new THREE.Raycaster(),ndc=new THREE.Vector2();
renderer.domElement.addEventListener('click',event=>{
  if(busy||!event.isTrusted)return;
  const rect=renderer.domElement.getBoundingClientRect();ndc.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
  raycaster.setFromCamera(ndc,camera);
  const target=raycaster.intersectObjects(publicTargets,false)[0]?.object;
  // Inspection owns its own abort/generation guard. Keep Back and Refresh
  // available during a pending read, exactly as the object-local HTML button.
  if(target?.userData.protected&&target.userData.canonicalObjectId===activeObjectId())bridge.inspect(target.userData.contentId).catch(()=>{});
});
// Observe native events before the owner-local Escape consumer below stops
// propagation. Recording remains passive and cannot drive navigation.
for(const kind of ['pointerdown','pointerup','click','keydown','touchstart','touchend'])document.addEventListener(kind,event=>{
  const target=event.target instanceof Element?event.target:event.target?.parentElement;
  inputEvents.push({kind,trusted:event.isTrusted,pointerType:event.pointerType??null,key:event.key??null,
    owner:target?.closest('[data-fixture-owner]')?.getAttribute('data-fixture-owner')??null,
    control:target?.closest('button,input,summary')?.getAttribute('aria-label')??target?.closest('button,summary')?.textContent?.slice(0,80)??null});
  if(inputEvents.length>1500)inputEvents.shift();
},true);
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!event.target?.closest?.('.fixture-owner')||!runtime.depth)return;
  event.preventDefault();event.stopImmediatePropagation();const id=activeObjectId();
  runOperation('escape-back',id,async()=>{prepareCanonicalNavigation(runtime.getInsideSnapshot().objectPath.at(-2)?.objectId??null);await bridge.back();});
},true);
function projectionSnapshot(){
  const objects=[];scene.traverse(object=>{if(Object.keys(object.userData??{}).length)objects.push({name:object.name,userData:object.userData});});
  // JSON detached data only: no scene, owner, renderer or mutation methods.
  return JSON.parse(JSON.stringify({records,runtime:runtime.getInsideSnapshot(),assembly:assembly.getSnapshot(),bridge:bridge.getSnapshot(),objects}));
}
const diagnostic=Object.freeze({
  getSnapshot(){
    const sceneState=assembly.getSnapshot();
    return {ready:true,busy,worldId:state.worldId,worldVersion:state.worldVersion,reducedMotion,
      runtime:runtime.getInsideSnapshot(),assembly:sceneState,bridge:bridge.getSnapshot(),operations:structuredClone(operationResults),
      selectedOwnerId:objectIdFor(sceneState.selectedId),
      retained:[...labels.keys()].map(id=>({id,rootStable:initialRefs.roots.get(id)===assembly.getFeatureObject(featureIdFor(id))?.root,
        rootVisible:assembly.getFeatureObject(featureIdFor(id))?.root.visible===true,
        panelStable:initialRefs.panels.get(id)===panelById.get(id)?.panel,panelId:panelById.get(id)?.panel.id,
        attached:panelById.get(id)?.panel.dataset.lensSurfaceAttached==='true',hidden:panelById.get(id)?.panel.hidden,
        geometry:sceneState.objects.find(object=>object.id===featureIdFor(id))})),
      identity:{renderer:renderer===initialRefs.renderer,camera:camera===initialRefs.camera,controls:controls===initialRefs.controls,
        canvas:renderer.domElement===initialRefs.canvas,canvases:document.querySelectorAll('canvas[data-world-canvas]').length},
      frames,frameMilliseconds:frameTimes.slice(-120),renderInfo:{calls:renderer.info.render.calls,triangles:renderer.info.render.triangles},
      cameraRange:{min:controls.minDistance,max:controls.maxDistance,readingDistance:stagedLayouts.get(movement.interiorObjectId)?.readingDistance??null},
      opaqueArtifacts:publicTargets.map(object=>({objectId:object.userData.canonicalObjectId,contentId:object.userData.contentId,protected:object.userData.protected})),
    };
  },getProjectionData:projectionSnapshot,getInputEvents:()=>structuredClone(inputEvents),
});
Object.defineProperty(window,'__PROTECTED_RENDERER_FIXTURE__',{value:diagnostic,writable:false,configurable:false});
Object.defineProperty(window,'__PROTECTED_RENDERER_IDS__',{value:IDS,writable:false,configurable:false});

addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
renderer.setAnimationLoop(now=>{
  if(disposed)return;
  const dt=Math.min(.05,Math.max(0,(now-lastFrame)/1000));frameTimes.push(now-lastFrame);if(frameTimes.length>240)frameTimes.shift();lastFrame=now;frames++;
  movement.update(dt);
  const transitioning=movement.isInteriorTransitioning;
  if(!transitioning&&controls.enabled)controls.update();
  assembly.update(dt,now/1000);bridge.sync();renderer.render(scene,camera);
});
assembly.open({lensMode:true});loading.hidden=true;
addEventListener('pagehide',()=>{
  if(disposed)return;disposed=true;renderer.setAnimationLoop(null);bridge.dispose();runtime.destroy();movement.destroy();assembly.destroy();controls.dispose();renderer.dispose();
},{once:true});
