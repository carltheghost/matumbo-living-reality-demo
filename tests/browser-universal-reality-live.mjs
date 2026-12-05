import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {FEATURE_DEFINITIONS} from '../src/render/feature-navigator.js';
import {isOptionalProviderRequest,reviewBrowserConsoleErrors} from './browser-console-policy.mjs';
import {observeUniversalStartup} from './browser-universal-startup.mjs';

const require=createRequire(process.env.MATUMBO_NODE_DEPENDENCIES??new URL('../package.json',import.meta.url).pathname);
const {chromium}=require('playwright');
const base=process.env.MATUMBO_PREVIEW_URL??'http://127.0.0.1:4184/';
const expectedBuild=process.env.MATUMBO_EXPECTED_BUILD??null;
const expectedFeatureIds=FEATURE_DEFINITIONS.map(feature=>feature.id).filter(id=>id!=='reality-lens');
const expectedFeatureCount=expectedFeatureIds.length;
const output=resolve('artifacts/universal-browser');
await mkdir(output,{recursive:true});

async function verifyNativeReality25(page, mode) {
  const proof = { passed: false };
  const statePath = resolve(output, `${mode}-reality25-state.json`);
  const observe = () => page.evaluate(() => ({
    bridge: window.__TUMBO_REALITY25__?.getSnapshot?.() ?? null,
    objects: window.__TUMBO_REALITY_ASSEMBLY__?.getSnapshot?.().objects ?? null,
    canvasCount: document.querySelectorAll('canvas').length,
    fieldCanvasCount: document.querySelectorAll('#matumbo-reality25 canvas').length,
    attached: document.getElementById('matumbo-reality25')?.getAttribute('data-lens-surface-attached') === 'true',
    visible: Boolean(document.getElementById('matumbo-reality25')?.getClientRects().length),
  }));
  async function openFromDirectory() {
    const toggle = page.locator('#reality-assembly [data-directory-toggle]');
    if (await toggle.isVisible()) await toggle.click();
    else await page.locator('#reality-assembly [data-quick-search]').click();
    await page.locator('#matumbo-reality25-launcher').click();
    await page.waitForFunction(() => window.__TUMBO_REALITY25__?.getSnapshot?.().opened === true);
    await page.locator('#matumbo-reality25 [data-fold]').waitFor({ state: 'visible' });
  }
  try {
    await page.waitForFunction(() => window.__TUMBO_REALITY25__ && document.getElementById('matumbo-reality25-launcher'));
    proof.before = await observe();
    assert.equal(proof.before.bridge.state, 'idle');
    assert.equal(proof.before.bridge.loaded, false, 'ordinary startup must not initialize the optional field');
    assert.equal(proof.before.fieldCanvasCount, 0);
    await openFromDirectory();
    proof.opened = await observe();
    assert.equal(proof.opened.attached, true);
    assert.equal(proof.opened.visible, true);
    assert.equal(proof.opened.bridge.owner, 'reality-lens');
    assert.equal(proof.opened.bridge.projection, 'existing-reality-lens-surface');
    assert.equal(proof.opened.bridge.simulation, true);
    assert.equal(proof.opened.bridge.field.realities.length, 18);
    assert.equal(proof.opened.canvasCount, proof.before.canvasCount, 'native field must not allocate another canvas');
    assert.equal(proof.opened.fieldCanvasCount, 0);
    assert.deepEqual(proof.opened.objects, proof.before.objects, 'opening the field must retain every existing owner and pinned/open state');
    await page.locator('#matumbo-reality25 [data-fold]').click();
    proof.fold = JSON.parse(await page.locator('#matumbo-reality25 [data-output]').textContent());
    assert.equal(proof.fold.type, 'fold'); assert.equal(proof.fold.from, 'R07'); assert.equal(proof.fold.to, 'R18');
    await page.locator('#matumbo-reality25 [data-pulse]').click();
    proof.pulse = JSON.parse(await page.locator('#matumbo-reality25 [data-output]').textContent());
    assert.equal(proof.pulse.type, 'pulse'); assert.match(proof.pulse.id, /^evt_R07_/);
    proof.changed = await observe();
    assert.equal(proof.changed.bridge.field.folds.length, proof.opened.bridge.field.folds.length + 1);
    assert.equal(proof.changed.bridge.field.realities.find(row => row.id === 'R07').events.length, 1);
    assert.equal(proof.changed.bridge.field.realities.find(row => row.id === 'R08').events.length, 0);
    assert.deepEqual(proof.changed.objects, proof.before.objects);
    proof.screenshot = resolve(output, `${mode}-reality25-native.png`);
    await page.screenshot({ path: proof.screenshot, fullPage: false, timeout: 60000 });
    await page.locator('#matumbo-reality25 [data-close]').click();
    proof.closed = await observe(); assert.equal(proof.closed.bridge.opened, false); assert.equal(proof.closed.visible, false);
    await openFromDirectory();
    proof.reopened = await observe();
    assert.deepEqual(proof.reopened.bridge.field, proof.changed.bridge.field, 'reopening must retain the same field, fold and pulse');
    assert.equal(proof.reopened.canvasCount, proof.before.canvasCount);
    await page.locator('#matumbo-reality25 [data-close]').focus();
    await page.keyboard.press('Escape');
    proof.final = await observe(); assert.equal(proof.final.bridge.opened, false); assert.deepEqual(proof.final.objects, proof.before.objects);
    proof.passed = true;
    return proof;
  } finally {
    proof.lastObserved = await observe().catch(error => ({ observationError: error.message }));
    await writeFile(statePath, JSON.stringify(proof, null, 2));
  }
}

async function waitForExactBuild(){
  if(!expectedBuild)return;
  const buildUrl=new URL('build.txt',base).href;
  const deadline=Date.now()+180000;
  while(Date.now()<deadline){
    try{
      const response=await fetch(buildUrl+'?verify='+encodeURIComponent(expectedBuild),{cache:'no-store'});
      const text=(await response.text()).trim();
      if(response.ok&&text===expectedBuild)return;
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,4000));
  }
  throw new Error(`Live Pages build did not reach expected commit ${expectedBuild}`);
}

await waitForExactBuild();

const browser=await chromium.launch({
  headless:true,
  args:['--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist'],
});
const results=[];
try{
  for(const mode of ['desktop','phone']){
    const context=await browser.newContext({
      viewport:mode==='phone'?{width:390,height:844}:{width:1440,height:900},
      isMobile:mode==='phone',
      hasTouch:mode==='phone',
      deviceScaleFactor:1,
      reducedMotion:'reduce',
    });
    const page=await context.newPage();
    const pageErrors=[],consoleErrors=[],failedRequests=[],providerFailures=[];
    page.on('pageerror',error=>pageErrors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')consoleErrors.push({text:message.text(),location:message.location()});});
    page.on('requestfailed',request=>{
      const url=request.url();
      const failure={url,error:request.failure()?.errorText??'failed'};
      (isOptionalProviderRequest(url,base)?providerFailures:failedRequests).push(failure);
    });

    const url=new URL(base);
    url.searchParams.set('feature','reality-lens');
    url.searchParams.set('proof',expectedBuild??'local');
    const consoleReview=()=>reviewBrowserConsoleErrors(consoleErrors,{pageUrl:url.href,providerFailures});
    await page.goto(url.href,{waitUntil:'commit',timeout:30000});
    const deadline=Date.now()+45000;
    let ready=false;
    let diagnostics=null;
    while(Date.now()<deadline){
      diagnostics=await page.evaluate(observeUniversalStartup,{timeoutMs:deadline-Date.now()});
      if(
        diagnostics.sync.status==='completed'
        && diagnostics.sync.value===true
        && diagnostics.sameBridge
        && diagnostics.hasAssembly
        && diagnostics.assemblyActive
        && diagnostics.universal
        && diagnostics.universal.syncing===false
        && diagnostics.universal.featureCount>=expectedFeatureCount
      ){ready=true;break;}
      const remaining=deadline-Date.now();
      if(remaining>0)await page.waitForTimeout(Math.min(500,remaining));
    }
    if(!ready){
      await page.screenshot({path:resolve(output,`${mode}-startup-failure.png`),fullPage:false,timeout:5000}).catch(()=>{});
      await writeFile(resolve(output,`${mode}-state.json`),JSON.stringify({mode,diagnostics,pageErrors,consoleErrors,consoleReview:consoleReview(),failedRequests,providerFailures,expectedBuild,startupReady:false},null,2));
      throw new Error(`Reality Lens universal startup timeout: ${JSON.stringify({diagnostics,pageErrors,consoleErrors,failedRequests,providerFailures})}`);
    }
    await page.waitForTimeout(1200);

    const proof=await page.evaluate((expectedFeatureIds)=>{
      const universal=window.__TUMBO_UNIVERSAL_OBJECTS__.getSnapshot();
      const assembly=window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot();
      const featureEntries=Object.entries(universal.features);
      const missingUniversal=featureEntries
        .filter(([id,value])=>id!=='block-world'&&(!value.entityIds.length||!value.kinds.length||!value.geometryFamilies.length))
        .map(([id])=>id);
      const unregistered=Object.entries(universal.dataFeeds)
        .filter(([,feed])=>!feed.registered)
        .map(([id])=>id);
      const availableSources=Object.entries(universal.dataFeeds)
        .filter(([,feed])=>feed.available)
        .map(([id,feed])=>({id,sourceName:feed.sourceName}));
      const canvas=[...document.querySelectorAll('canvas')].map(canvas=>({
        width:canvas.width,height:canvas.height,
        clientWidth:canvas.clientWidth,clientHeight:canvas.clientHeight,
      }));
      return {
        route:new URLSearchParams(location.search).get('feature'),
        runtime:window.__MATUMBO_RUNTIME__.getState(),
        active:window.__TUMBO_REALITY_ASSEMBLY__.active,
        selectedId:universal.selectedId,
        featureCount:universal.featureCount,
        universalObjectCount:universal.universalObjectCount,
        realFeedRegisteredCount:universal.realFeedRegisteredCount,
        realFeedAvailableCount:universal.realFeedAvailableCount,
        unregistered,
        missingUniversal,
        availableSources,
        preserved:universal.preserved,
        assemblyObjectCount:assembly.objects?.length??0,
        canvas,
        webgl:canvas.length>0,
        expectedMissing:expectedFeatureIds.filter(id=>!universal.features[id]),
        unexpectedFeatures:Object.keys(universal.features).filter(id=>!expectedFeatureIds.includes(id)),
        geometryPreparationError:universal.geometryPreparationError,
      };
    },expectedFeatureIds);

    // Preserve the observed state before an assertion can fail. A broken
    // deployment must leave the runtime error and failed module request in
    // its artifact, even when it never reaches screenshot verification.
    await writeFile(resolve(output,`${mode}-state.json`),JSON.stringify({mode,proof,diagnostics,pageErrors,consoleErrors,consoleReview:consoleReview(),failedRequests,providerFailures,expectedBuild,screenshotPending:true},null,2));
    assert.equal(proof.route,'reality-lens');
    assert.equal(proof.runtime,'ready');
    assert.equal(proof.active,true);
    assert.equal(proof.featureCount,expectedFeatureCount,`expected all ${expectedFeatureCount} Reality Lens feature objects`);
    assert.deepEqual(proof.expectedMissing,[]);
    assert.deepEqual(proof.unexpectedFeatures,[]);
    assert.equal(proof.geometryPreparationError,null,'canonical geometry preparation must succeed');
    assert.equal(proof.realFeedRegisteredCount,proof.featureCount,'every rendered feature must declare an owner snapshot feed');
    assert.deepEqual(proof.unregistered,[]);
    assert.deepEqual(proof.missingUniversal,[]);
    assert.ok(proof.universalObjectCount>=proof.featureCount-1,'all non-preserved features must have universal objects');
    assert.ok(proof.realFeedAvailableCount>=12,`expected many available owner feeds, got ${proof.realFeedAvailableCount}`);
    assert.ok(proof.preserved.includes('block-world'));
    assert.ok(proof.canvas.length>=1);
    assert.ok(proof.canvas.some(item=>item.clientWidth>0&&item.clientHeight>0));
    assert.deepEqual(pageErrors,[]);
    assert.deepEqual(failedRequests,[]);

    const screenshot=resolve(output,`${mode}-reality-lens-universal.png`);
    // Keep the completed functional observations even if a software GPU is
    // slow to copy its framebuffer. Capturing the PNG remains a required gate.
    await writeFile(resolve(output,`${mode}-state.json`),JSON.stringify({mode,proof,pageErrors,consoleErrors,consoleReview:consoleReview(),failedRequests,providerFailures,expectedBuild,screenshotPending:true},null,2));
    await page.screenshot({path:screenshot,fullPage:false,timeout:60000});
    proof.reality25 = await verifyNativeReality25(page, mode);
    await writeFile(resolve(output,`${mode}-state.json`),JSON.stringify({mode,proof,pageErrors,consoleErrors,consoleReview:consoleReview(),failedRequests,providerFailures,expectedBuild,screenshotPending:false,screenshot},null,2));
    assert.deepEqual(pageErrors,[]);
    assert.deepEqual(failedRequests,[]);
    assert.deepEqual(consoleReview().unexpectedErrors,[],'all application/rendering console errors must fail; only attributed optional public-data network failures are excluded');
    results.push({mode,proof,pageErrors,consoleErrors,consoleReview:consoleReview(),failedRequests,providerFailures,screenshot});
    await context.close();
  }
  const payload={passed:true,base,expectedBuild,createdAt:new Date().toISOString(),results};
  await writeFile(resolve(output,'proof.json'),JSON.stringify(payload,null,2));
  console.log(JSON.stringify(payload,null,2));
}finally{
  await browser.close();
}
