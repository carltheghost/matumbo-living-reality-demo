// Desktop/mobile smoke for canonical ObjectSpace on the real app bootstrap.
// Uses loopback preview only; external providers are deliberately unavailable.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require=createRequire(process.env.MATUMBO_NODE_DEPENDENCIES??new URL("../package.json",import.meta.url));
const {chromium}=require("playwright");
const base=new URL(process.env.MATUMBO_PREVIEW_URL??"http://127.0.0.1:8123/index.html");
assert.ok(["127.0.0.1","localhost","[::1]"].includes(base.hostname),"loopback preview only");
const browser=await chromium.launch({headless:true,...(process.env.MATUMBO_CHROMIUM_EXECUTABLE?{executablePath:process.env.MATUMBO_CHROMIUM_EXECUTABLE}:{}),args:["--no-sandbox"]});
const results=[];
try {
 for(const device of [
  {name:"desktop",viewport:{width:1365,height:900},isMobile:false,reducedMotion:"no-preference"},
  {name:"mobile-reduced-motion",viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"},
 ]) {
  const context=await browser.newContext({viewport:device.viewport,isMobile:device.isMobile,hasTouch:device.hasTouch??false,reducedMotion:device.reducedMotion});
  const page=await context.newPage(),pageErrors=[];
  page.on("pageerror",error=>pageErrors.push(error.message));
  await page.route("https://**",route=>route.abort());
  await page.goto(base.href,{waitUntil:"domcontentloaded",timeout:60000});
  await page.waitForFunction(()=>window.__TUMBO_WORLD_MOVEMENT__?.getSnapshot&&
    window.__TUMBO_OBJECT_SPACE__?.getInsideSnapshot&&window.__TUMBO_REALITY_ASSEMBLY__?.getSnapshot&&
    window.__TUMBO_BLOCK_WORLD__?.getManipulatorSnapshot&&window.__TUMBO_IMMERSIVE_SESSION__?.getSnapshot, null,{timeout:90000});
  const boot=await page.evaluate(()=>{
   const movement=window.__TUMBO_WORLD_MOVEMENT__;
   const renderer=window.__TUMBO_WORLD_RENDERER__;
   const controls=window.__TUMBO_WORLD_CONTROLS__;
   const immersive=window.__TUMBO_IMMERSIVE_SESSION__;
   const blockWorld=window.__TUMBO_BLOCK_WORLD__;
   return {
    assembly:!!window.__TUMBO_REALITY_ASSEMBLY__?.getSnapshot?.(),
    movementMode:movement.mode,
    controlsPresent:!!controls?.target&&typeof controls.update==="function",
    xrPresent:typeof renderer?.xr?.isPresenting==="boolean",
    xrSessionController:typeof immersive?.start==="function"&&immersive.getSnapshot?.().controllerCount===2,
    transformControlsAvailable:blockWorld?.getManipulatorSnapshot?.().available===true,
    candidates:window.__TUMBO_OBJECT_SPACE_SMOKE_CANDIDATES__??[],
    reducedMotion:matchMedia("(prefers-reduced-motion: reduce)").matches,
   };
  });
  assert.equal(boot.assembly,true,"existing Reality Assembly did not boot");
  assert.equal(boot.controlsPresent,true,"existing OrbitControls were not preserved");
  assert.equal(boot.xrPresent,true,"Three.js XR manager is not present");
  assert.equal(boot.xrSessionController,true,"existing shared XR session controller did not boot");
  assert.equal(boot.transformControlsAvailable,true,"existing TransformControls gizmo is unavailable");
  assert.equal(boot.reducedMotion,device.reducedMotion==="reduce","reduced-motion emulation mismatch");
  assert.ok(boot.candidates.length>0,"no canonical information-bearing object available for smoke path");

  const assemblyJourney=await page.evaluate(()=>{
    const assembly=window.__TUMBO_REALITY_ASSEMBLY__,camera=window.__TUMBO_WORLD_CAMERA__,controls=window.__TUMBO_WORLD_CONTROLS__;
    // The default landing is already inside Assembly. Establish the outside
    // pose before testing a new open/close cycle; open() is intentionally
    // idempotent and must not replace its saved return pose when already open.
    const initiallyActive=assembly.active;
    if(initiallyActive)assembly.close();
    const before={position:camera.position.toArray(),target:controls.target.toArray(),min:controls.minDistance,max:controls.maxDistance};
    assembly.open({lensMode:true});
    const opened={active:assembly.active,mode:assembly.getSnapshot().viewMode};
    assembly.open({lensMode:true});
    assembly.close();
    const after={position:camera.position.toArray(),target:controls.target.toArray(),min:controls.minDistance,max:controls.maxDistance};
    return {initiallyActive,before,after,opened,closed:!assembly.active,restored:JSON.stringify(before)===JSON.stringify(after),controlsEnabled:controls.enabled};
  });
  assert.equal(assemblyJourney.opened.active,true,"Reality Assembly failed to open");
  assert.equal(assemblyJourney.closed,true,"Reality Assembly failed to close");
  assert.equal(assemblyJourney.restored,true,"Reality Assembly did not restore the prior camera/controls pose: "+JSON.stringify(assemblyJourney));
  assert.equal(assemblyJourney.controlsEnabled,true,"Reality Assembly did not restore OrbitControls");

  await page.evaluate(()=>window.__TUMBO_WORLD_MOVEMENT__.setMode("orbit"));
  const orbit=await page.evaluate(()=>({mode:window.__TUMBO_WORLD_MOVEMENT__.mode,enabled:window.__TUMBO_WORLD_CONTROLS__.enabled}));
  assert.equal(orbit.mode,"orbit");
  assert.equal(orbit.enabled,true,"OrbitControls did not re-enable in orbit mode");

  if(device.isMobile){
   const canvas=page.locator("canvas").first();
   const bounds=await canvas.boundingBox();
   if(bounds)await page.touchscreen.tap(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
  }

  const entered=await page.evaluate(async objectId=>{
   const result=await window.__TUMBO_ENTER_OBJECT_INTERIOR__(objectId);
   const runtime=window.__TUMBO_OBJECT_SPACE__;
   const snapshot=runtime.getInsideSnapshot();
   const region=snapshot.current.region;
   // Open bytes already owned by the current Block World record. Missing lens
   // placeholders and identity-only diagnostics are not acceptance evidence.
   const first=region.content.find(item=>item.present===true && /^contents\[\d+\]$/.test(item.sourcePath));
   if(!first)throw new Error("No owner-bound canonical block content in the opened interior");
   const content=runtime.openContent(first.contentId??first.id,{
    regionId:region.id,objectRevision:snapshot.objectPath.at(-1).objectRevision,
    worldVersion:region.worldVersion??snapshot.current.worldVersion,sessionId:snapshot.current.sessionId,
   });
   return {entered:!!result,inside:snapshot.inside,depth:snapshot.depth,objectId:snapshot.current.objectId,
    regionId:region.id,contentId:content.contentId,readOnly:content.readOnly,
    sourcePath:content.sourcePath,sourceOwner:content.content.value.ownerBlockId,
    sourceKind:content.content.value.kind,simulation:content.content.value.simulation};
  },boot.candidates[0]);
  assert.equal(entered.entered,true);
  assert.equal(entered.inside,true);
  assert.equal(entered.depth,1);
  assert.equal(entered.readOnly,true);
  assert.match(entered.sourcePath,/^contents\[\d+\]$/);
  assert.equal(entered.sourceOwner,entered.objectId);
  assert.equal(entered.sourceKind,"semantic-block-content");
  assert.equal(entered.simulation,true,"canonical local simulation labeling must be retained");
  const exited=await page.evaluate(async()=>{await window.__TUMBO_EXIT_OBJECT_INTERIOR__();return window.__TUMBO_OBJECT_SPACE__.getInsideSnapshot();});
  assert.equal(exited.inside,false,"ObjectSpace exit did not restore the world observer");

  const teardown=await page.evaluate(async()=>{
    window.dispatchEvent(new Event("pagehide"));
    await window.__TUMBO_PAGE_TEARDOWN__;
    return {worldMovement:!!window.__TUMBO_WORLD_MOVEMENT__,objectSpace:!!window.__TUMBO_OBJECT_SPACE__,
      camera:!!window.__TUMBO_WORLD_CAMERA__,blockWorld:!!window.__TUMBO_BLOCK_WORLD__,immersive:!!window.__TUMBO_IMMERSIVE_SESSION__,teardownPromise:!!window.__TUMBO_PAGE_TEARDOWN__};
  });
  assert.equal(teardown.worldMovement,false,"page teardown did not release canonical movement");
  assert.equal(teardown.objectSpace,false,"page teardown did not release ObjectSpace");
  assert.equal(teardown.camera,false,"page teardown did not release the shared camera reference");
  assert.equal(teardown.blockWorld,false,"page teardown did not dispose TransformControls");
  assert.equal(teardown.immersive,false,"page teardown did not release the XR session controller");
  await context.close();
  assert.deepEqual(pageErrors,[],device.name+" page errors");
  results.push({device:device.name,boot,orbit,entered,exit:"passed",pageErrors});
 }
} finally {await browser.close();}
process.stdout.write(JSON.stringify({schema:"matumbo.objectspace-browser-smoke/1",passed:true,results},null,2)+"\n");
