// Local projection UI acceptance. The app, renderer, hand-control routing,
// canonical host, publisher and sender adapter are production code. Only the
// PresentationRequest transport and its applied ACK are explicit fixtures.
// A pass is NOT physical TV, camera, hand-inference, Android or XR acceptance.
// This script never grants camera permission or contacts a remote service.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdir, stat, writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {spawn} from "node:child_process";

const require=createRequire(process.env.MATUMBO_NODE_DEPENDENCIES??new URL("../package.json",import.meta.url));
const {chromium}=require("playwright");
const base=new URL(process.env.MATUMBO_PREVIEW_URL??"http://127.0.0.1:4185/index.html");
assert.ok(["127.0.0.1","localhost","[::1]"].includes(base.hostname),"This acceptance script permits loopback only");
assert.equal(base.protocol,"http:","Use a loopback HTTP preview");
const siteBase=new URL("./",base);
const evidenceDir=resolve(process.env.MATUMBO_PROJECTION_EVIDENCE??"artifacts/projection-crew-browser");
await mkdir(evidenceDir,{recursive:true});
const result={schema:"matumbo.projection-crew-browser/1",base:base.href,
  transport:"explicit PresentationRequest and applied-ACK fixtures",
  canonicalSelection:"Recognized hand-event fixtures through the production arbiter, controller and host; Back uses trusted native input",
  assemblyState:"bounded mounted draft and pinned TabEngine fixtures",
  physicalHardwareTested:false,cameraInferenceTested:false,passed:false,cases:[]};
const save=()=>writeFile(resolve(evidenceDir,"result.json"),JSON.stringify(result,null,2)+"\n");
let browser=null,server=null;

async function waitForLocalServer(){
  const deadline=Date.now()+12000;
  while(Date.now()<deadline){
    if(server?.exitCode!=null)throw new Error("Loopback preview server exited before startup");
    try{const response=await fetch(new URL("index.html",siteBase),{signal:AbortSignal.timeout(1000)});if(response.ok)return;}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error("Loopback preview server did not become ready");
}

function installPlatformFixture(){
  const cameraKey="matumbo.projection-crew.camera-attempts";
  const cameraAttempt=()=>{
    sessionStorage.setItem(cameraKey,String(Number(sessionStorage.getItem(cameraKey)??0)+1));
    return Promise.reject(new DOMException("Camera blocked by local acceptance fixture","NotAllowedError"));
  };
  const mediaDevices=navigator.mediaDevices??{};
  Object.defineProperty(mediaDevices,"getUserMedia",{configurable:true,value:cameraAttempt});
  if(!navigator.mediaDevices)Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:mediaDevices});
  const qa={mode:"reject",starts:0,connections:[],sent:[],terminated:[],trustedInputs:[],
    resolvePicker:null,current:null,cameraAttempts:()=>Number(sessionStorage.getItem(cameraKey)??0)};
  class Connection extends EventTarget{
    constructor(id){super();this.id=id;this.state="connected";qa.connections.push(this);qa.current=this;}
    send(payload){
      const snapshot=JSON.parse(payload);qa.sent.push(structuredClone(snapshot));
      // This is a transport ACK fixture, not evidence that a physical world
      // receiver applied the snapshot. The separate receiver browser suite
      // exercises the actual production child renderer and frame ACK.
      queueMicrotask(()=>{
        if(this.state!=="connected")return;
        this.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({
          type:"matumbo:presentation-applied",sessionId:this.id,receiverId:snapshot.receiverId,
          presenterId:snapshot.presenterId,viewRevision:snapshot.viewRevision,contentDigest:snapshot.contentDigest,
        })}));
      });
    }
    terminate(){this.state="terminated";qa.terminated.push(this.id);this.dispatchEvent(new Event("terminate"));}
    close(){this.state="closed";this.dispatchEvent(new Event("close"));}
  }
  window.__PROJECTION_QA__=qa;
  window.PresentationRequest=class{
    constructor(urls){qa.requestUrls=urls;}
    start(){
      const id="fixture:projection-"+(++qa.starts);
      if(qa.mode==="reject")return Promise.reject(new DOMException("Fixture picker canceled","NotAllowedError"));
      if(qa.mode==="pending")return new Promise(resolve=>{qa.resolvePicker=()=>resolve(new Connection(id));});
      return Promise.resolve(new Connection(id));
    }
  };
  window.__MATUMBO_PRESENTATION_RECEIVER_URL__="https://matumbo.example/presentation-receiver.html";
  window.__MATUMBO_GET_SESSION_CONTEXT__=()=>({authenticated:true,sessionId:"fixture:phone-session",
    presenterId:"fixture:phone-owner",principalId:"fixture:phone-owner",expiresAt:Date.now()+600000});
  for(const type of ["pointerdown","keydown"]){
    window.addEventListener(type,event=>{
      const node=event.target?.closest?.("button");
      if(node)qa.trustedInputs.push({type,trusted:event.isTrusted,key:event.key??null,
        id:node.id,label:node.getAttribute("aria-label")??node.textContent,pointerType:event.pointerType??null});
    },true);
  }
}

async function activate(locator,{touch=false,keyboard=false}={}){
  await locator.waitFor({state:"visible"});
  await locator.scrollIntoViewIfNeeded();
  assert.equal(await locator.isEnabled(),true,"Control is disabled");
  const hit=await locator.evaluate(node=>{
    const r=node.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    const top=document.elementFromPoint(x,y);
    const describe=element=>{
      if(!element)return null;
      const bounds=element.getBoundingClientRect(),style=getComputedStyle(element);
      const owner=element.closest('[data-panel-space]'),controller=element.closest('[data-controller-owned]');
      return {tag:element.tagName,id:element.id,className:String(element.className??''),
        rect:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height},
        position:style.position,zIndex:style.zIndex,pointerEvents:style.pointerEvents,
        managedOwner:owner?{id:owner.id,space:owner.getAttribute('data-panel-space'),zIndex:getComputedStyle(owner).zIndex}:null,
        controllerOwner:controller?{id:controller.id,kind:controller.getAttribute('data-controller-owned')}:null};
    };
    const unobstructed=top===node||node.contains(top);
    const ancestors=[];
    if(!unobstructed)for(let current=top;current&&ancestors.length<6;current=current.parentElement)ancestors.push(describe(current));
    return {inside:x>=0&&y>=0&&x<innerWidth&&y<innerHeight,width:r.width,height:r.height,
      pointerEvents:getComputedStyle(node).pointerEvents,unobstructed,
      occluder:top?.id||top?.className||top?.tagName||null,
      ...(!unobstructed?{target:describe(node),front:describe(top),ancestors,
        hitStack:document.elementsFromPoint(x,y).slice(0,6).map(describe)}:{})};
  });
  assert.ok(hit.inside&&hit.width>0&&hit.height>0,"Control falls outside the viewport: "+JSON.stringify(hit));
  assert.notEqual(hit.pointerEvents,"none","HUD control cannot receive pointer/touch input");
  assert.ok(hit.unobstructed,"Control is occluded: "+JSON.stringify(hit));
  if(keyboard){await locator.focus();await locator.press("Enter");}
  else if(touch)await locator.tap();
  else await locator.click();
  return hit;
}

async function assertCameraOff(page){
  const state=await page.evaluate(()=>({attempts:window.__PROJECTION_QA__.cameraAttempts(),
    activeStreams:[...document.querySelectorAll("video")].filter(video=>video.srcObject).length}));
  assert.deepEqual(state,{attempts:0,activeStreams:0},"Projection flow must not start a camera");
  return state;
}

async function waitForPresentReady(page){
  await page.waitForFunction(()=>{
    const button=document.querySelector('button[aria-label="Present world on TV or projector"]');
    return button&&!button.disabled;
  });
}

function captureAssemblyFixture(){
  const assembly=window.__TUMBO_REALITY_ASSEMBLY__;
  if(typeof assembly?.pauseForCanonicalWorld!=="function")throw new Error("ASSEMBLY_PAUSE_NOT_IMPLEMENTED");
  if(!assembly.active)assembly.open({lensMode:true});
  const objects=assembly.getSnapshot().objects;
  const featureId=objects.find(object=>object.id!=="block-world"&&assembly.getFeatureObject(object.id))?.id;
  if(!featureId)throw new Error("NO_ASSEMBLY_FEATURE_FOR_BOUNDED_DRAFT_FIXTURE");
  assembly.focusFeature(featureId);
  if(!assembly.getInsideSnapshot().inside)assembly.enterInside(featureId);
  const panel=document.createElement("section");panel.id="projection-qa-mounted-draft";
  const draft=document.createElement("input");draft.value="Projection QA draft remains attached";panel.append(draft);document.body.append(panel);
  if(!assembly.mountFeatureSurface(featureId,panel))throw new Error("ASSEMBLY_DRAFT_FIXTURE_MOUNT_FAILED");
  const engine=window.__TUMBO_TAB_DOCK__?.engine;
  if(!engine)throw new Error("EXISTING_TAB_ENGINE_UNAVAILABLE");
  const pinned=document.createElement("section");pinned.id="projection-qa-pinned-neighbor";
  pinned.textContent="Pinned acceptance fixture";
  pinned.style.cssText="position:fixed;right:0;bottom:0;font-size:8px;pointer-events:none";
  document.body.append(pinned);
  engine.registerTab({id:pinned.id,title:"QA pinned fixture",node:pinned,adoptNode:false,pinned:true,
    open:()=>{pinned.hidden=false;},close:()=>{pinned.hidden=true;}});
  engine.activate(pinned.id);
  const state=assembly.getSnapshot();
  window.__PROJECTION_ASSEMBLY_FIXTURE__={panel,draft,pinned,engine,featureId,
    root:document.querySelector("#reality-assembly"),featureRoot:assembly.getFeatureObject(featureId).root,
    before:{objects:state.objects,present:state.present,revision:state.revision,mutationRevision:state.mutationRevision,
      selectedId:state.selectedId,reality:state.reality,inside:assembly.getInsideSnapshot()},
    renderer:window.__TUMBO_WORLD_RENDERER__,camera:window.__TUMBO_WORLD_CAMERA__};
  return {featureId,pinnedId:pinned.id,inside:assembly.getInsideSnapshot(),draftFixture:true,pinnedFixture:true};
}

function readAssemblyRetention(){
  const fixture=window.__PROJECTION_ASSEMBLY_FIXTURE__,assembly=window.__TUMBO_REALITY_ASSEMBLY__,state=assembly.getSnapshot();
  const after={objects:state.objects,present:state.present,revision:state.revision,mutationRevision:state.mutationRevision,
    selectedId:state.selectedId,reality:state.reality,inside:assembly.getInsideSnapshot()};
  const pinned=fixture.engine.getTab(fixture.pinned.id);
  return {active:assembly.active,paused:assembly.paused,rootHidden:fixture.root.hidden,
    rootSame:document.querySelector("#reality-assembly")===fixture.root,
    featureRootSame:assembly.getFeatureObject(fixture.featureId).root===fixture.featureRoot,
    mountedPanelSame:document.querySelector("#projection-qa-mounted-draft")===fixture.panel,
    panelAttached:fixture.panel.isConnected&&fixture.panel.dataset.lensSurfaceAttached==="true",
    draftPreserved:fixture.draft.value==="Projection QA draft remains attached",
    pinnedPreserved:pinned?.pinned===true&&pinned.active===true&&pinned.node===fixture.pinned&&!fixture.pinned.hidden,
    objectsAndInsidePreserved:JSON.stringify(after)===JSON.stringify(fixture.before),
    rendererSame:window.__TUMBO_WORLD_RENDERER__===fixture.renderer,cameraSame:window.__TUMBO_WORLD_CAMERA__===fixture.camera};
}

function assertAssemblyRetention(state,{paused}){
  assert.equal(state.active,!paused);assert.equal(state.paused,paused);assert.equal(state.rootHidden,paused);
  for(const key of ["rootSame","featureRootSame","mountedPanelSame","panelAttached","draftPreserved",
    "pinnedPreserved","objectsAndInsidePreserved","rendererSame","cameraSame"])assert.equal(state[key],true,"Assembly state changed: "+key);
}

async function exerciseCanonicalHandPath() {
async function findCanonicalHandTarget() {
  const THREE = await import(new URL("./vendor/three-r179.1/build/three.module.js", location.href).href);
  const native = window.__TUMBO_BLOCK_WORLD__;
  const camera = window.__TUMBO_WORLD_CAMERA__;
  const canvas = window.__TUMBO_WORLD_RENDERER__?.domElement;
  const world = window.__TUMBO_WORLD__;
  const scene = world?.parent ?? world;
  const records = new Map((window.__TUMBO_CANONICAL_OBJECT_RECORDS__ ?? []).map(record => [
    record.identity?.objectId ?? record.objectId ?? record.id, record,
  ]));
  if (!native?.layer || !camera || !canvas || !scene) return { candidate: null, reason: "production-world-unavailable" };
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return { candidate: null, reason: "canvas-has-no-viewport" };
  const visible = object => {
    for (let node = object; node; node = node.parent) if (node.visible === false) return false;
    return true;
  };
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const meshes = [], candidates = [], visited = new Set();
  scene.traverse(node => { if (node.isMesh && visible(node)) meshes.push(node); });
  native.layer.traverse(node => {
    if (!node.isMesh || !visible(node) || node.userData.blockWorldLid
      || node.userData.blockWorldContentSelectable) return;
    const block = native.resolveTarget(node);
    const record = records.get(block?.id);
    // A real authored block with own contents also exercises local ObjectSpace
    // entry after the native pointer selection, independent of the sender ID.
    if (!block || visited.has(block.id) || record?.kind !== "semantic-block"
      || !Array.isArray(record.contents) || record.contents.length === 0) return;
    visited.add(block.id);
    candidates.push({ id: block.id, mesh: node });
  });
  const raycaster = new THREE.Raycaster();
  const point = new THREE.Vector3(), pointer = new THREE.Vector2();
  let visiblePoints = 0, unobstructedPoints = 0;
  for (const candidate of candidates) for (const y of [-0.14, 0, 0.14]) {
    candidate.mesh.localToWorld(point.set(0, y, 0));
    point.project(camera);
    if (point.z < -1 || point.z > 1 || Math.abs(point.x) > 0.92 || Math.abs(point.y) > 0.92) continue;
    visiblePoints++;
    const u = (point.x + 1) / 2, v = (1 - point.y) / 2;
    const x = bounds.left + u * bounds.width, screenY = bounds.top + v * bounds.height;
    if (document.elementFromPoint(x, screenY) !== canvas) continue;
    unobstructedPoints++;
    raycaster.setFromCamera(pointer.set(point.x, point.y), camera);
    // A conservative ray through all visible geometry prevents selecting
    // through a nearer object or decorative cover. The native resolver must
    // identify the exact whole block, not a nested content target.
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (!hit || native.resolveContentTarget(hit.object) || native.resolveTarget(hit.object)?.id !== candidate.id) continue;
    const target = window.__TUMBO_OBJECT_SPACE_HAND_CONTROLLER__.handleTrackingInput({type:'hover',x:u,y:v}).target;
    if (target?.kind !== 'object' || target.objectId !== candidate.id) continue;
    return { candidate: { id: candidate.id, u, v, hitDistance: hit.distance },
      diagnostics: { nativeCandidates: candidates.length, visiblePoints, unobstructedPoints } };
  }
  return { candidate: null, reason: "no-unobstructed-canonical-block-point",
    diagnostics: { nativeCandidates: candidates.length, visiblePoints, unobstructedPoints } };
}
  const check=(condition,message)=>{if(!condition)throw new Error(message);};
  const controller=window.__TUMBO_OBJECT_SPACE_HAND_CONTROLLER__;
  const host=window.__TUMBO_OBJECT_SPACE_PRESENTATION__;
  check(controller?.active===true,'HAND_CONTROLLER_NOT_ACTIVE');
  check(host.snapshot().runtime.inside===false,'HAND_PROOF_EXPECTS_CANONICAL_EXTERIOR');
  const target=await findCanonicalHandTarget();
  check(target.candidate,JSON.stringify(target));
  const {id,u,v}=target.candidate;
  const recordsBefore=JSON.stringify(window.__TUMBO_CANONICAL_OBJECT_RECORDS__);
  const {createTrackingInteraction}=await import(new URL('./src/domains/tracking-interaction.js',location.href).href);
  const forwarded=[];
  const interaction=createTrackingInteraction({isActive:()=>controller.active,
    dispatch:input=>{forwarded.push(structuredClone(input));return controller.handleTrackingInput(input);}});
  interaction.configure({enabled:true,arrange:true});
  const frame=(events=[],point={x:u,y:v})=>interaction.handleHands({
    source:{id:'fixture:recognized-hand-events'},timestamp:performance.now(),
    hands:[{handedness:'Left',landmarks:Array.from({length:21},()=>({...point,z:0}))}],lensEvents:events});
  const event=(type,x=u,y=v)=>({type,hand:'Left',x,y});
  try {
    frame();frame([event('pinchstart')]);
    const releaseX=u>.8?u-.1:u+.1;
    frame([event('pinchend',releaseX,v)],{x:releaseX,y:v});
    await controller.whenIdle();
    check(host.snapshot().runtime.inside===false,'DROPPED_MOVE_OPENED_PRIOR_TARGET');
    const negativeUp=forwarded.find(input=>input.type==='up');
    check(negativeUp?.x===releaseX&&negativeUp?.y===v,'RELEASE_COORDINATE_DISCARDED');
    frame();frame([event('pinchstart')]);frame([event('pinchend')]);
    await controller.whenIdle();
    const after=host.snapshot().runtime;
    check(after.inside===true&&after.objectPath.at(-1).objectId===id,'STATIONARY_PINCH_DID_NOT_OPEN_OWN_OBJECT');
    check(JSON.stringify(window.__TUMBO_CANONICAL_OBJECT_RECORDS__)===recordsBefore,'HAND_NAVIGATION_MUTATED_CANONICAL_RECORDS');
    check(window.__PROJECTION_QA__.cameraAttempts()===0,'HAND_FIXTURE_STARTED_CAMERA');
    check([...document.querySelectorAll('video')].every(video=>!video.srcObject),'HAND_FIXTURE_CREATED_STREAM');
    return {objectId:id,target:target.candidate,diagnostics:target.diagnostics,
      sensor:'explicit recognized hand-event fixture; not actual camera inference',
      chain:'test instance of production arbiter → existing controller/raycast → host/runtime → publisher',
      droppedMoveSuppressed:true,stationaryPinchEntered:true,recordsUnchanged:true,
      forwardedUp:negativeUp,rawCameraFrames:false,physicalHardwareTested:false};
  } finally { interaction.cancel('browser-hand-proof-finished'); }
}

try{
  await save();
  if(process.env.MATUMBO_TEST_SERVE_ROOT){
    assert.equal(siteBase.pathname,"/","The optional local server expects a repository root URL");
    const root=resolve(process.env.MATUMBO_TEST_SERVE_ROOT);await stat(resolve(root,"index.html"));
    server=spawn("python3",["-m","http.server",base.port||"80","--bind",base.hostname],{cwd:root,stdio:"ignore"});
    await waitForLocalServer();
  }
  if(process.env.MATUMBO_EXPECTED_BUILD){
    const response=await fetch(new URL('build.txt',siteBase),{signal:AbortSignal.timeout(5000)});
    assert.ok(response.ok,'Exact candidate build marker must be readable');
    result.buildSha=(await response.text()).trim();
    assert.equal(result.buildSha,process.env.MATUMBO_EXPECTED_BUILD,'Preview must serve the exact tested build');
  }
  result.stage="browser-launch";await save();
  browser=await chromium.launch({headless:true,
    ...(process.env.MATUMBO_CHROMIUM_EXECUTABLE?{executablePath:process.env.MATUMBO_CHROMIUM_EXECUTABLE}:{}),
    args:["--no-sandbox"]});
  for(const device of [
    {name:"desktop-keyboard",viewport:{width:1365,height:900},isMobile:false,hasTouch:false,reducedMotion:"no-preference"},
    {name:"phone-touch-reduced-motion",viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"},
  ]){
    const entry={device:device.name,viewport:device.viewport,passed:false,stage:"phone-boot"};result.cases.push(entry);await save();
    const {name:_caseName,...contextOptions}=device;
    const context=await browser.newContext({...contextOptions,permissions:[]});
    await context.route("**/*",route=>{
      const url=new URL(route.request().url());return url.origin===base.origin?route.continue():route.abort("blockedbyclient");
    });
    await context.addInitScript(installPlatformFixture);
    const page=await context.newPage();page.setDefaultTimeout(20000);
    entry.pageErrors=[];page.on("pageerror",error=>entry.pageErrors.push(String(error.message)));
    try{
      await page.goto(new URL("services/vivo/web/phone/",siteBase).href,{waitUntil:"domcontentloaded",timeout:60000});
      await activate(page.locator("#enterPhoneLocal"),{touch:device.hasTouch});
      await page.waitForFunction(()=>window.VivaPhoneEngine?.active,null,{timeout:60000});
      await activate(page.locator("#phonePanelButton"),{touch:device.hasTouch});
      await activate(page.locator("#phoneCanonicalController"),{touch:device.hasTouch});
      await page.waitForURL(url=>url.pathname===new URL("index.html",siteBase).pathname&&
        url.searchParams.get("feature")==="reality-lens"&&url.searchParams.get("projection-controller")==="1");
      entry.phoneRoute=page.url();entry.cameraAfterNavigation=await assertCameraOff(page);
      entry.stage="canonical-controller-boot";await save();
      await page.waitForFunction(()=>window.__TUMBO_OBJECT_SPACE_PRESENTATION__?.enterSelected&&
        window.__TUMBO_WORLD_RENDERER__?.isWebGLRenderer&&window.__TUMBO_OBJECT_SPACE_HAND_CONTROLLER__&&
        window.__TUMBO_HANDS_EYES__&&window.__TUMBO_REALITY_ASSEMBLY__&&window.__TUMBO_TAB_DOCK__?.engine,
        null,{timeout:90000});
      await page.waitForFunction(()=>["ready","error"].includes(window.__MATUMBO_RUNTIME__?.getState?.()),null,{timeout:90000});
      assert.equal(await page.evaluate(()=>window.__MATUMBO_RUNTIME__.getState()),"ready");
      assert.equal(await page.evaluate(()=>matchMedia("(prefers-reduced-motion: reduce)").matches),device.reducedMotion==="reduce");
      await page.locator("#hands-eyes-panel").waitFor({state:"visible"});
      const displayControls=page.locator("#hands-eyes-panel [data-he-display-actions]");
      const present=displayControls.getByRole("button",{name:"Present world on TV or projector",exact:true});
      const stop=displayControls.getByRole("button",{name:"Stop display connection",exact:true});
      const hands=()=>displayControls.getByRole("button",{name:/^(Control display with hands|Stop hand control)$/});
      const status=displayControls.locator(":scope > [role=status]");
      const interaction={touch:device.hasTouch,keyboard:!device.hasTouch};
      entry.controlPlacement=await page.evaluate(()=>({
        presentationInExistingPanel:Boolean(document.querySelector('#hands-eyes-panel [data-he-display-actions] button[aria-label="Present world on TV or projector"]')),
        triggerInExistingToolbar:Boolean(document.querySelector('#immersive-toolbar > #hands-eyes-trigger')),
        triggerCount:document.querySelectorAll('#hands-eyes-trigger').length,
        explicitRouteFocusedPresent:document.activeElement?.getAttribute('aria-label')==='Present world on TV or projector',
      }));
      assert.deepEqual(entry.controlPlacement,{presentationInExistingPanel:true,triggerInExistingToolbar:true,triggerCount:1,explicitRouteFocusedPresent:true});
      async function reopenExistingControls(){
        const hit=await activate(page.locator("#hands-eyes-trigger"),interaction);
        await page.locator("#hands-eyes-panel").waitFor({state:"visible"});
        await assertCameraOff(page);return hit;
      }
      assert.equal(await page.evaluate(()=>window.__PROJECTION_QA__.starts),0,"Boot must not open a display chooser");
      entry.stage="picker-cancel-retry";await save();
      entry.presentHit=await activate(present,interaction);
      await page.waitForFunction(()=>window.__PROJECTION_QA__.starts===1);await waitForPresentReady(page);
      assert.equal(await stop.isEnabled(),false);
      await page.evaluate(()=>{window.__PROJECTION_QA__.mode="pending";});
      await activate(present,interaction);await page.waitForFunction(()=>typeof window.__PROJECTION_QA__.resolvePicker==="function");
      entry.pendingStopHit=await activate(stop,interaction);
      await page.evaluate(()=>window.__PROJECTION_QA__.resolvePicker());
      await page.waitForFunction(()=>window.__PROJECTION_QA__.terminated.includes("fixture:projection-2"));
      await waitForPresentReady(page);assert.equal(await stop.isEnabled(),false);
      entry.canceledLateConnectionTerminated=true;
      await page.evaluate(()=>{window.__PROJECTION_QA__.mode="connect";});
      await activate(present,interaction);await page.waitForFunction(()=>!document.querySelector('button[aria-label="Stop display connection"]')?.disabled);
      await hands().waitFor({state:"visible"});
      assert.equal(await hands().isEnabled(),true);entry.cameraAfterConnect=await assertCameraOff(page);
      assert.equal(await status.innerText(),"Display connected · select an object to synchronize");
      entry.stage="assembly-pause-and-hands-panel";await save();
      entry.assemblyFixture=await page.evaluate(captureAssemblyFixture);
      await activate(hands(),{touch:device.hasTouch});
      await page.locator("#hands-eyes-panel").waitFor({state:"visible"});
      assert.equal(await page.evaluate(()=>window.__TUMBO_OBJECT_SPACE_HAND_CONTROLLER__.active),true);
      entry.assemblyPaused=await page.evaluate(readAssemblyRetention);assertAssemblyRetention(entry.assemblyPaused,{paused:true});
      entry.cameraAfterHandsPanel=await assertCameraOff(page);
      entry.handsPanelLayer=await page.locator('#hands-eyes-panel').evaluate(panel=>({
        nativePopover:typeof panel.showPopover==='function',open:panel.matches(':popover-open'),
        mode:panel.getAttribute('popover'),sameCameraPanel:panel.querySelectorAll('#hand-lens-panel').length===1,
      }));
      assert.deepEqual(entry.handsPanelLayer,{nativePopover:true,open:true,mode:'manual',sameCameraPanel:true});
      entry.handsCloseHit=await activate(page.locator("#hands-eyes-panel [data-he-close]"),interaction);
      assert.ok(entry.handsCloseHit.width>=44&&entry.handsCloseHit.height>=44,'Close needs a 44px touch target');
      assert.equal(await page.locator('#hands-eyes-panel').evaluate(panel=>panel.matches(':popover-open')),false);
      assert.equal(await page.evaluate(()=>document.activeElement?.id),"hands-eyes-trigger","Closing the panel must return focus to the visible existing trigger");
      entry.stage="canonical-hand-path-and-native-back";await save();
      entry.handPath=await page.evaluate(exerciseCanonicalHandPath);
      entry.canonicalObject=entry.handPath.objectId;
      await page.waitForFunction(()=>window.__PROJECTION_QA__.sent.some(snapshot=>!snapshot.clearInterior));
      entry.reopenAfterPauseHit=await reopenExistingControls();
      assert.equal(await status.innerText(),"World synchronized on display");
      entry.syncEvidence="Sender accepted matching explicit ACK fixture; physical receiver not tested";
      await activate(page.getByRole("button",{name:"Back one level",exact:true}),interaction);
      await page.waitForFunction(()=>!window.__TUMBO_OBJECT_SPACE_PRESENTATION__.snapshot().runtime.inside&&
        window.__PROJECTION_QA__.sent.some(snapshot=>snapshot.clearInterior));
      await activate(hands(),{touch:device.hasTouch});
      await page.evaluate(()=>window.__TUMBO_REALITY_ASSEMBLY__.open());
      entry.assemblyResumed=await page.evaluate(readAssemblyRetention);assertAssemblyRetention(entry.assemblyResumed,{paused:false});
      entry.stage="stop-and-remote-disconnect";await save();
      await activate(stop,interaction);await waitForPresentReady(page);
      assert.equal(await hands().isEnabled(),false);
      await activate(present,interaction);await page.waitForFunction(()=>!document.querySelector('button[aria-label="Stop display connection"]')?.disabled);
      await activate(hands(),{touch:device.hasTouch});
      await page.locator("#hands-eyes-panel").waitFor({state:"visible"});
      await activate(page.locator("#hands-eyes-panel [data-he-close]"),interaction);
      await page.evaluate(()=>window.__PROJECTION_QA__.current.close());
      await waitForPresentReady(page);
      entry.reopenAfterDisconnectHit=await reopenExistingControls();
      assert.equal(await hands().isEnabled(),false);assert.equal(await stop.isEnabled(),false);
      assert.equal(await page.evaluate(()=>window.__TUMBO_OBJECT_SPACE_HAND_CONTROLLER__.active),false);
      entry.cameraAtEnd=await assertCameraOff(page);
      entry.nativeInput=await page.evaluate(()=>window.__PROJECTION_QA__.trustedInputs);
      const relevant=entry.nativeInput.filter(input=>input.label==="Present world on TV or projector"||input.label==="Stop display connection"||input.label==="Back one level");
      assert.ok(relevant.length>=6&&relevant.every(input=>input.trusted),"Projection UI did not receive trusted native input");
      assert.ok(relevant.some(input=>device.hasTouch?input.pointerType==="touch":input.type==="keydown"&&input.key==="Enter"));
      assert.deepEqual(entry.pageErrors,[],"Projection journey raised uncaught page errors");
      entry.stage="complete";entry.passed=true;await save();
    }catch(error){
      entry.error=String(error?.stack??error);
      try{entry.failureScreenshot=device.name+'-failure.png';await page.screenshot({path:resolve(evidenceDir,entry.failureScreenshot),timeout:5000});}
      catch(captureError){entry.screenshotError=String(captureError?.message??captureError);}
      throw error;
    }finally{await context.close();await save();}
  }
  result.stage="complete";result.passed=true;
}catch(error){result.error=String(error?.stack??error);process.exitCode=1;}
finally{
  await browser?.close();if(server){server.kill("SIGTERM");await new Promise(resolve=>{if(server.exitCode!=null)resolve();else server.once("exit",resolve);});}
  await save();console.log(JSON.stringify(result,null,2));
}
