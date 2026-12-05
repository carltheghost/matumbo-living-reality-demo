import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const require=createRequire(process.env.MATUMBO_NODE_DEPENDENCIES??new URL('../package.json',import.meta.url).pathname);
const {chromium}=require('playwright');
const base=process.env.MATUMBO_PREVIEW_URL??'http://127.0.0.1:4184/';
const mode=process.env.MATUMBO_BROWSER_DEVICE??'desktop';
assert.ok(['desktop','phone'].includes(mode));
const output=resolve('browser-evidence/tracking',mode);
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const context=await browser.newContext({viewport:mode==='phone'?{width:390,height:844}:{width:1440,height:900},
  isMobile:mode==='phone',hasTouch:mode==='phone',deviceScaleFactor:1,reducedMotion:'reduce'});
const page=await context.newPage();
const pageErrors=[],visionRequests=[],visionFailures=[],telemetryRequests=[],workers=[],observations=[];
page.on('pageerror',error=>pageErrors.push(error.message));
context.on('request',request=>{
  if(/(?:models\/vision|mediapipe-tasks-vision)/.test(request.url()))visionRequests.push(request.url());
  if(new URL(request.url()).hostname==='odml.pa.googleapis.com')telemetryRequests.push(request.url());
});
context.on('requestfailed',request=>{if(/(?:models\/vision|mediapipe-tasks-vision)/.test(request.url()))visionFailures.push({url:request.url(),error:request.failure()?.errorText});});
page.on('worker',worker=>{if(/(?:hand|eye)-detector-worker/.test(worker.url())){
  const row={url:worker.url(),closed:false};workers.push(row);worker.on('close',()=>{row.closed=true;});
}});

// Chromium supplies an explicitly synthetic camera. Its native capture device
// is independent of the world renderer: a detached canvas captureStream would
// compete with SwiftShader and repeatedly mute while models initialize.
// Record the real getUserMedia call and stream without replacing either.
// The application controls, video element, local model bytes,
// real production workers, frame pump and resource cleanup remain unchanged.
// It does not claim a physical camera, hand or calibrated gaze accuracy pass.
await page.addInitScript(()=>{
  const requests=[],streams=[],events=[];
  const nativeCapture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  const record=event=>{events.push({at:performance.now(),...event});if(events.length>256)events.shift();};
  async function observedCapture(constraints){
    requests.push(structuredClone(constraints));
    record({type:'request'});
    let stream;
    try{stream=await nativeCapture(constraints);}
    catch(error){record({type:'rejected',name:error.name});throw error;}
    const source=streams.length;streams.push(stream);
    for(const track of stream.getTracks()){
      const state=()=>({source,kind:track.kind,state:track.readyState,muted:track.muted});
      record({type:'acquired',...state()});
      for(const type of ['mute','unmute','ended'])track.addEventListener(type,()=>record({type,...state()}));
    }
    return stream;
  }
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:observedCapture});
  window.__SYNTHETIC_TRACKING_PROOF__={requests,streams,events,
    stop(){for(const stream of streams)for(const track of stream.getTracks())track.stop();}};
});

const snapshot=()=>page.evaluate(()=>({
  state:window.__TUMBO_HANDS_EYES__?.getSnapshot?.()??null,
  assemblyActive:window.__TUMBO_REALITY_ASSEMBLY__?.active===true,
  runtime:window.__MATUMBO_RUNTIME__?.getState?.(),
  requests:window.__SYNTHETIC_TRACKING_PROOF__.requests,
  tracks:window.__SYNTHETIC_TRACKING_PROOF__.streams.flatMap(stream=>stream.getTracks().map(track=>({
    kind:track.kind,state:track.readyState,muted:track.muted,enabled:track.enabled}))),
  captureEvents:window.__SYNTHETIC_TRACKING_PROOF__.events,
  visibility:document.visibilityState,
  videos:[...document.querySelectorAll('#hand-lens-panel video')].map(video=>({
    paused:video.paused,readyState:video.readyState,currentTime:video.currentTime,width:video.videoWidth,height:video.videoHeight,
    decodedFrames:video.getVideoPlaybackQuality?.().totalVideoFrames??null})),
  previewCount:document.querySelectorAll('#hand-lens-panel video').length,
  sourcePanelCount:document.querySelectorAll('#hand-lens-panel').length,
  sourceParent:document.getElementById('hand-lens-panel')?.parentElement?.hasAttribute('data-he-camera')??false,
  sourceController:document.getElementById('hand-lens-panel')?.getAttribute('data-controller-owned'),
  floatingSource:document.querySelector('#hand-lens-panel [data-floating-grip],#hand-lens-panel .panel-space-title')!==null,
}));
async function waitFor(label,predicate,timeout=100000){
  const deadline=Date.now()+timeout;let value;
  while(Date.now()<deadline){
    value=await snapshot();
    if(predicate(value)){observations.push({label,...value});return value;}
    if(value.state?.camera?.state==='error'||value.state?.camera?.handModel?.state==='error'||value.state?.eyes?.state==='error'){
      throw new Error(`${label}: production tracking failed: ${JSON.stringify(value)}`);
    }
    await page.waitForTimeout(200);
  }
  throw new Error(`${label}: timed out: ${JSON.stringify(value)}`);
}
const activate=locator=>mode==='phone'?locator.tap():locator.click();
let passed=false,failure=null;
try{
  const url=new URL(base);url.searchParams.set('feature','reality-lens');
  await page.goto(url.href,{waitUntil:'commit',timeout:30000});
  const boot=await waitFor('ready without capture',value=>value.runtime==='ready'&&value.assemblyActive&&value.state?.available,60000);
  assert.equal(boot.state.camera.state,'idle');assert.equal(boot.state.eyes.enabled,false);assert.deepEqual(boot.requests,[]);
  assert.equal(boot.sourcePanelCount,1);assert.equal(boot.sourceParent,true);assert.equal(boot.sourceController,'tracking');
  assert.equal(boot.floatingSource,false);assert.deepEqual(visionRequests,[],'models load only after explicit tracker startup');

  await activate(page.locator('#hands-eyes-trigger'));
  const opened=await waitFor('opened without capture',value=>value.state?.opened,5000);
  assert.deepEqual(opened.requests,[]);assert.deepEqual(visionRequests,[]);
  const panelBounds=await page.locator('#hands-eyes-panel').evaluate(panel=>{
    const rect=panel.getBoundingClientRect();return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:innerWidth,height:innerHeight};
  });
  assert.ok(panelBounds.left>=0&&panelBounds.right<=panelBounds.width+1&&panelBounds.top>=0&&panelBounds.bottom<=panelBounds.height+1,
    `tracking controls must fit the ${mode} viewport: ${JSON.stringify(panelBounds)}`);

  await activate(page.locator('#hand-lens-enable'));
  const hands=await waitFor('explicit source and real local hand worker',value=>value.state?.camera?.state==='running'
    &&value.state.camera.handModel.state==='ready'&&value.state.camera.frames>=3
    &&value.state.camera.source.playing&&value.state.camera.source.available);
  assert.equal(hands.requests.length,1);assert.equal(hands.requests[0].audio,false);assert.ok(hands.requests[0].video);
  assert.equal(hands.previewCount,1);assert.equal(hands.tracks.length,1);assert.equal(hands.tracks[0].kind,'video');assert.equal(hands.tracks[0].state,'live');
  assert.equal(hands.tracks[0].muted,false);assert.equal(hands.tracks[0].enabled,true);
  assert.equal(hands.videos[0].paused,false);assert.ok(hands.videos[0].currentTime>0);
  assert.match(hands.state.camera.handModel.delegate,/^(?:GPU|CPU)-worker$/);
  assert.equal(hands.state.camera.localOnly,true);assert.equal(hands.state.camera.uploading,false);assert.equal(hands.state.camera.recording,false);

  await activate(page.locator('[data-he-eyes]'));
  const both=await waitFor('eye worker shares the original running source',value=>value.state?.eyes?.detectorReady&&value.state.eyes.workerExecution
    &&value.state.eyes.sourceRunning&&value.state.camera.frames>hands.state.camera.frames
    &&value.state.camera.source.playing&&value.state.camera.source.available);
  assert.equal(both.requests.length,1);assert.equal(both.previewCount,1);assert.equal(both.state.eyes.measuredAccuracy,false);
  assert.equal(both.state.eyes.framesUploaded,false);assert.equal(both.state.eyes.persistence,false);assert.equal(both.state.eyes.recording,false);
  assert.equal(both.state.interaction.held,null,'synthetic pixels cannot fabricate a confirmed object gesture');
  assert.equal(workers.filter(worker=>/hand-detector-worker/.test(worker.url)&&!worker.closed).length,1);
  assert.equal(workers.filter(worker=>/eye-detector-worker/.test(worker.url)&&!worker.closed).length,1);
  assert.ok(visionRequests.some(url=>url.includes('hand_landmarker.task')));
  assert.ok(visionRequests.some(url=>url.includes('face_landmarker.task')));
  assert.ok(visionRequests.every(url=>new URL(url).origin===new URL(base).origin),'all vision assets must come from this app');

  await activate(page.locator('[data-he-resume]'));
  const resumed=await waitFor('close settings keeps the same source running',value=>!value.state?.opened,5000);
  assert.equal(resumed.state.camera.state,'running');assert.equal(resumed.requests.length,1);assert.equal(resumed.previewCount,1);
  await activate(page.locator('[data-he-live-stop]'));
  const stopped=await waitFor('explicit stop releases capture and both models',value=>value.state?.camera?.state==='idle'
    &&value.state.eyes.enabled===false&&value.tracks.every(track=>track.state==='ended'),10000);
  assert.equal(stopped.state.interaction.held,null);assert.equal(stopped.state.eyes.detectorReady,false);
  await page.waitForFunction(()=>!document.querySelector('#hands-eyes-live:not([hidden])'));
  const closeDeadline=Date.now()+5000;
  while(workers.some(worker=>!worker.closed)&&Date.now()<closeDeadline)await page.waitForTimeout(100);
  assert.ok(workers.every(worker=>worker.closed),'Stop must terminate all production vision workers');

  await page.locator('#hands-eyes-trigger').focus();await page.keyboard.press('Enter');
  await waitFor('keyboard opens controls without restarting capture',value=>value.state?.opened,5000);
  await page.keyboard.press('Escape');
  const closed=await waitFor('Escape closes controls without restarting capture',value=>!value.state?.opened,5000);
  assert.equal(closed.requests.length,1);assert.equal(closed.state.camera.state,'idle');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'hands-eyes-trigger');

  // The older Gesture Lens camera button must hand off to this same mounted
  // controller. Keyboard activation is a real user path and does not depend
  // on the selected object's camera angle or acquire a second media source.
  await page.evaluate(()=>window.__TUMBO_FEATURE_NAVIGATOR__.select('gesture-lens','keyboard'));
  const gestureOwner=await page.evaluate(()=>{
    const session=window.__TUMBO_PROJECTION_SESSION__.getSnapshot();
    return {active:session.activeFeature,surface:session.surfaces['gesture-lens'],
      neuralMesh:session.neuralMesh.source,neuralOwner:window.__TUMBO_NEURAL_MESH__.getSnapshot().source,
      indexed:Object.keys(session.surfaces)};
  });
  assert.equal(gestureOwner.active.id,'gesture-lens');assert.equal(gestureOwner.active.surfaceOpen,true);
  assert.equal(gestureOwner.surface.opened,true);assert.equal(gestureOwner.neuralMesh,gestureOwner.neuralOwner);
  for(const id of ['block-world','contracts','asset-token','agent','chess','person','reality-lens','web-ai','youtube','social-mirror','white-paper','gesture-lens']){
    assert.ok(gestureOwner.indexed.includes(id),`current surface owner is indexed: ${id}`);
  }
  assert.equal(await page.locator('#gesture-lens-toggle').textContent(),'Open Hands & eyes');
  await page.locator('#gesture-lens-toggle').focus();await page.keyboard.press('Enter');
  const handedOff=await waitFor('Gesture Lens opens the same controls without capture',value=>value.state?.opened,5000);
  assert.equal(handedOff.requests.length,1);assert.equal(handedOff.state.camera.state,'idle');
  const handoffOwner=await page.evaluate(()=>({
    gesture:window.__TUMBO_GESTURE_LENS__.getSnapshot(),
    active:window.__TUMBO_PROJECTION_SESSION__.getSnapshot().activeFeature,
    standalonePreview:document.getElementById('gesture-lens-preview').srcObject!==null,
  }));
  assert.equal(handoffOwner.gesture.opened,false);assert.equal(handoffOwner.gesture.camera,'off');
  assert.equal(handoffOwner.active.surfaceOpen,false);assert.equal(handoffOwner.standalonePreview,false);
  await page.keyboard.press('Escape');
  await waitFor('handoff controls close without restarting capture',value=>!value.state?.opened,5000);
  observations.push({label:'current domain owner binding',gestureOwner,handoffOwner});
  assert.deepEqual(pageErrors,[]);assert.deepEqual(visionFailures,[]);assert.deepEqual(telemetryRequests,[],'local tracking must not send usage telemetry');passed=true;
}catch(error){failure={message:error.message,stack:error.stack};throw error;}
finally{
  const final=await snapshot().catch(error=>({snapshotError:error.message}));
  const proof={passed,mode,base,source:'Chromium synthetic capture device; no physical camera or hand/gaze accuracy claim',
    createdAt:new Date().toISOString(),observations,final,workers,visionRequests,visionFailures,telemetryRequests,pageErrors,failure};
  await writeFile(resolve(output,'proof.json'),JSON.stringify(proof,null,2));
  console.log(JSON.stringify(proof,null,2));
  await page.evaluate(()=>window.__SYNTHETIC_TRACKING_PROOF__?.stop()).catch(()=>{});
  await context.close();await browser.close();
}
