import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdtemp, rm, stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {dirname, resolve, sep, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createCdpTransport} from './helpers/cdp-transport.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../../../../..');
const phone=resolve(here,'..');
const original=await readFile(resolve(phone,'index.html'),'utf8');
const entry=await readFile(resolve(phone,'field-lab.html'),'utf8');
const assemblySource=entry.match(/<script type="module" id="fieldLabAssembler">([\s\S]*?)<\/script>/)[1];
const {assembleFieldLab}=await import('data:text/javascript;base64,'+Buffer.from(assemblySource).toString('base64'));
const combined=assembleFieldLab(original);
const ids=text=>[...text.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
const externalModules=text=>[...text.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map(m=>m[1]);
const nav=combined.match(/<script type="module" id="fieldLabNavigation">([\s\S]*?)<\/script>/)?.[1];
const config=JSON.parse(nav.match(/const labConfig = (\[[^\n]+\]);/)[1]);

test('integrated entry preserves every canonical phone DOM hook',()=>{
  const actual=new Set(ids(combined));
  for(const id of ids(original))assert.ok(actual.has(id),`missing native hook ${id}`);
  assert.equal(actual.size,ids(combined).length,'duplicate IDs');
});
test('entry reuses the exact native runtime script order without a second engine',()=>{
  assert.deepEqual(externalModules(combined),externalModules(original));
  assert.deepEqual(externalModules(combined),['./static-shared.js','./bootstrap.mjs','./companion.mjs']);
  assert.equal((combined.match(/id="world"/g)||[]).length,1);
  assert.equal((combined.match(/id="cameraVideo"/g)||[]).length,1);
});
test('new entry is not a legacy HTML file picker or iframe wrapper',()=>{
  assert.ok(!/<iframe\b/i.test(combined));
  assert.ok(!/type="file"|matumbo-field-lab-v04|Choose original Field Lab/.test(combined));
  assert.ok(combined.includes('No original HTML download is required'));
  assert.ok(combined.includes('maTumbo Field Lab · Integrated Vivo'));
});
test('every installed-tool action has an existing native target',()=>{
  const actual=new Set(ids(combined));
  assert.equal(config.length,12);assert.equal(new Set(config.map(x=>x.key)).size,12);
  for(const entry of config){
    assert.ok(combined.includes(`data-lab-action="${entry.key}"`));
    if(entry.target)assert.ok(actual.has(entry.target),`missing target ${entry.target}`);
    if(entry.panel)assert.ok(combined.includes(`data-sheet="${entry.panel}"`));
  }
});
test('navigation adds no authority, camera, agent grant, or financial action',()=>{
  assert.ok(nav);
  for(const forbidden of ['getUserMedia(','.submit(','.translate(','.setEye(','.checked = true',
    '.checked=true','localStorage.clear','deleteDatabase','caches.delete','innerHTML','fetch('])
    assert.ok(!nav.includes(forbidden),`unexpected operation ${forbidden}`);
  assert.deepEqual(config.filter(x=>!x.panel&&x.key!=='atlas').map(x=>x.key),['exchange','contracts']);
});
test('camera inclusion and agent permissions remain unchecked',()=>{
  const tags=[...combined.matchAll(/<input\b[^>]*(?:id="recordCamera"|data-local-cap=)[^>]*>/g)].map(m=>m[0]);
  assert.equal(tags.length,4);for(const tag of tags)assert.ok(!/\bchecked\b/.test(tag));
});
test('all-tools uses the native panel lifecycle rather than a competing modal',()=>{
  assert.equal((combined.match(/<dialog\b/g)||[]).length,1);
  assert.ok(combined.includes('data-panel="all"'));
  assert.ok(combined.includes('data-sheet="all"'));
  assert.ok(combined.includes('data-panel="phone" id="fieldLabPhoneBridge"'));
  assert.ok(nav.includes('typeof trigger.onclick'));
});
test('feature status distinguishes local, permission, backend and simulation limits',()=>{
  for(const phrase of ['Permission required','Backend required','Simulation only','Device / Companion',
    'not every experiment or unmerged PR','not automatically imported','not this added HTML file'])
    assert.ok(combined.includes(phrase),phrase);
});
test('canonical offline entry and preserved applications retain correct relative routes',()=>{
  const base=new URL('https://example.test/repo/services/vivo/web/phone/field-lab.html');
  assert.equal(new URL('./index.html',base).pathname,'/repo/services/vivo/web/phone/index.html');
  assert.equal(new URL('../studio.html',base).pathname,'/repo/services/vivo/web/studio.html');
  assert.equal(new URL('../../../../index.html',base).pathname,'/repo/index.html');
  for(const css of ['../shared.css','./phone-world.css'])assert.ok(combined.includes(`href="${css}"`));
});

test('assembler rejects drift, duplicate assembly and invalid source before mounting',()=>{
  for(const bad of ['',null,'<html>not a full app</html>',original.replace('id="world"','id="missing"'),original.replace('./bootstrap.mjs','./unknown.mjs'),combined])
    assert.throws(()=>assembleFieldLab(bad));
});

const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=25000){
  const end=Date.now()+timeout;let last;
  while(Date.now()<end){try{const result=await fn();if(result)return result;}catch(e){if(String(e.code??'').startsWith('CDP_'))throw e;last=e;}await pause(100);}
  throw new Error(`Timed out: ${label}${last?': '+last.message:''}`);
}

test('real Chromium integrated route: 11D edit, save/reload, tools, source privacy', {timeout:120000},async t=>{
  if(!existsSync(resolve(phone,'bootstrap.mjs')))return t.skip('Complete repository runtime not present in this checkout');
  const executable=[process.env.CHROME_PATH,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(p=>p&&existsSync(p));
  if(!executable)return t.skip('Chromium/Chrome executable unavailable; browser acceptance not claimed');
  const profile=await mkdtemp(resolve(tmpdir(),'vivo-field-lab-'));
  let browser,ws,transport,session,targetId,stderr='',stage='launch',browserFailure=null;
  const errors=[],requests=[],startup={executable,targets:[],targetEvents:[]};
  const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml'};
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');let file=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403);res.end();return;}
      if((await stat(file)).isDirectory())file=resolve(file,'index.html');
      const body=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(body);
    }catch{res.writeHead(404);res.end('Not found');}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  function send(method,params={},sessionId=session){
    return transport.send(method,params,sessionId);
  }
  async function evaluate(expression){
    const out=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(out.exceptionDetails)throw new Error(out.exceptionDetails.exception?.description||out.exceptionDetails.text);
    return out.result.value;
  }
  try{
    browser=spawn(executable,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking',
      '--disable-component-update','--no-first-run','--no-default-browser-check','--use-gl=angle','--use-angle=swiftshader',
      '--enable-unsafe-swiftshader','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
    const endpoint=await new Promise((resolve,reject)=>{
      let settled=false;
      const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
      const timer=setTimeout(()=>finish(new Error('Timed out: Chromium debugging endpoint')),25000);
      browser.stderr.on('data',chunk=>{
        stderr+=chunk.toString();if(stderr.length>50000)stderr=stderr.slice(-50000);
        const found=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];if(found)finish(null,found);
      });
      // These listeners also protect commands after endpoint discovery. The
      // old polling Promise.race kept running for 25s after an early exit.
      const failed=error=>{browserFailure=error;transport?.fail(error);finish(error);};
      browser.once('error',failed);
      browser.once('exit',(code,signal)=>{startup.exit={code,signal};failed(new Error(`Chromium exited before acceptance (${code??signal})`));});
    });
    stage='connect';ws=new WebSocket(endpoint);
    transport=createCdpTransport({socket:ws,onEvent:m=>{
      if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
      else if(m.method==='Network.requestWillBeSent')requests.push(m.params.request.url);
      else if(['Target.targetCrashed','Target.detachedFromTarget'].includes(m.method)){
        startup.targetEvents.push(m);
        if((targetId&&m.params?.targetId===targetId)||(session&&m.params?.sessionId===session))transport.fail(new Error(`Chromium page lost: ${m.method}`));
      }
    }});
    if(browserFailure)transport.fail(browserFailure);
    await new Promise((resolve,reject)=>{
      const finish=(error)=>{clearTimeout(timer);ws.removeEventListener('open',opened);ws.removeEventListener('error',failed);ws.removeEventListener('close',closed);error?reject(error):resolve();};
      const opened=()=>finish(),failed=()=>finish(new Error('CDP socket failed to open')),closed=()=>finish(new Error('CDP socket closed before opening'));
      const timer=setTimeout(()=>finish(new Error('CDP connection timed out')),30000);
      ws.addEventListener('open',opened,{once:true});ws.addEventListener('error',failed,{once:true});ws.addEventListener('close',closed,{once:true});
    });
    startup.version=await send('Browser.getVersion',{},null);
    stage='attach-initial-page';
    // Chrome already opened one blank page. Reuse it instead of allocating a
    // second renderer while the rest of the phone suite is running.
    const target=await until(async()=>{
      const {targetInfos}=await send('Target.getTargets',{},null);startup.targets=targetInfos;
      return targetInfos.find(target=>target.type==='page'&&target.url==='about:blank');
    },'initial Chromium page');
    targetId=target.targetId;
    session=(await send('Target.attachToTarget',{targetId,flatten:true},null)).sessionId;
    stage='enable-page';await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__cameraRequests=0;if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{window.__cameraRequests++;throw new DOMException('Test camera denied','NotAllowedError');};`});
    const route=base+'/services/vivo/web/phone/field-lab.html';
    stage='application-navigation';
    await send('Page.navigate',{url:route});
    await until(()=>evaluate("Boolean(document.querySelector('#enterPhoneLocal') && document.querySelector('#createD option[value=\"11\"]'))"),'native phone startup');
    await evaluate("document.querySelector('#fieldLabExplore').click()");
    assert.equal(await evaluate("document.querySelector('[data-lab-action=move]').disabled"),true);
    await evaluate("document.querySelector('#panel').close();document.querySelector('#createD').value='11';document.querySelector('#enterPhoneLocal').click()");
    await until(()=>evaluate('Boolean(window.VivaPhoneEngine?.active)'),'local engine');
    await until(()=>evaluate("document.querySelector('#phoneEconomyNav')?.hidden===false"),'mounted local economy');
    await until(()=>evaluate("Boolean(document.querySelector('#vivoAIButton') && document.querySelector('#vivo-ai-accounts'))"),'mounted native AI controls');
    await evaluate("document.querySelector('#vivoAIButton').click(); [...document.querySelectorAll('#vivo-ai-accounts button')].find(b=>b.textContent==='Load synthetic example').click(); [...document.querySelectorAll('#vivo-ai-accounts button')].find(b=>b.textContent==='Compile and save these weights').click()");
    await until(()=>evaluate("document.querySelector('#vivoMemoryResult').textContent.includes('vivo.constructed-memory/1')"),'memory checkpoint saved');
    await evaluate("[...document.querySelectorAll('#vivo-ai-accounts button')].find(b=>b.textContent==='Recall through the network').click()");
    assert.equal(await evaluate("JSON.parse(document.querySelector('#vivoMemoryResult').textContent).value"),7);
    await evaluate("document.querySelector('#panel').close()");
    await evaluate("document.querySelector('#fieldLabTools').click()");
    assert.equal(await evaluate("document.querySelector('[data-lab-action=move]').disabled"),false);
    assert.ok((await evaluate("document.querySelector('#fieldLabRuntime').textContent")).includes('Local world active'));
    await evaluate("document.querySelector('[data-lab-action=move]').click()");
    await until(()=>evaluate("document.querySelectorAll('#moveAxis option').length===11"),'all eleven movement axes');
    // Observe the owner's already-published envelope. A snapshot() request also
    // renders a frame, so polling it makes this observer compete with physics.
    const summarize=`e=>{if(!e)return null;const eye=e.eyes[e.currentEyeId];return {world:e.snapshot.worldId,branch:e.branchId,eye:e.currentEyeId,sequence:e.snapshot.acceptedSequence,entity:structuredClone(e.snapshot.spaces[eye.spaceId].entities.relic)};}`;
    const snapshot=`(${summarize})(window.VivaPhoneEngine.publishedSnapshot())`;
    const before=await evaluate(snapshot);
    assert.equal(before.entity.q.length,11);
    await evaluate(`(()=>{
      const summarize=${summarize};
      let previous=summarize(window.VivaPhoneEngine.publishedSnapshot());
      const accepted=event=>{
        const next=summarize(event.detail?.state);if(!next)return;
        if(event.detail.reason==='object-provisional'&&next.entity.revision>previous.entity.revision){
          window.__fieldAcceptedEdit={before:previous,after:next};
          window.removeEventListener('vivo:phone-statechange',accepted);
        }
        previous=next;
      };
      window.addEventListener('vivo:phone-statechange',accepted);
      document.querySelector('#moveAxis').value='10';document.querySelector('#axisPlus').click();
    })()`);
    const accepted=await until(()=>evaluate('window.__fieldAcceptedEdit'),'accepted 11D movement');
    assert.equal(accepted.after.world,before.world);assert.equal(accepted.after.eye,before.eye);
    assert.equal(accepted.after.branch,before.branch);
    assert.ok(Math.abs(accepted.after.entity.q[10]-accepted.before.entity.q[10]-.12)<1e-9,'axis button accepts exactly +0.12 before physics resumes');
    assert.equal(accepted.after.entity.revision,accepted.before.entity.revision+1);
    assert.equal(accepted.after.sequence,accepted.before.sequence+1);
    await evaluate(`(()=>{
      document.querySelector('#panel').close();document.querySelector('#fieldLabTools').click();document.querySelector('[data-lab-action=save]').click();
      const button=document.querySelector('#phonePersist'),nativeSave=button.onclick;
      window.__fieldSaveComplete=null;window.__fieldSaveError=null;
      button.onclick=async function(event){
        try{await nativeSave.call(this,event);window.__fieldSaveComplete={status:document.querySelector('#phoneStatus')?.textContent??document.querySelector('#status')?.textContent};}
        catch(error){window.__fieldSaveError=String(error);}
        finally{button.onclick=nativeSave;}
      };
      button.click();
    })()`);
    // Observe completion of the actual Save button before reloading. Opening
    // a second database connection while the 11D solver renders adds observer
    // work to the active page. The durable proof below happens after reload,
    // with the old worker gone and before another worker can write anything.
    const saveResult=await until(()=>evaluate('window.__fieldSaveComplete||window.__fieldSaveError'),'native Save action completed');
    assert.equal(saveResult.status,'Saved locally on this device.');
    const saved=`(async()=>{const {IndexedDbWorldStore}=await import(new URL('./storage.mjs',document.baseURI).href);const store=new IndexedDbWorldStore();try{return (${summarize})(await store.load(${JSON.stringify(before.world)}));}finally{store.close();}})()`;
    await send('Page.reload',{ignoreCache:true});
    await until(()=>evaluate("Boolean(document.querySelector('#enterPhoneLocal'))"),'reload startup');
    // The old worker is gone and the new one has not started: this is the
    // durable checkpoint to restore, including legitimate later spring steps.
    const checkpoint=await evaluate(saved);
    assert.ok(checkpoint.sequence>=accepted.after.sequence);
    assert.ok(checkpoint.entity.revision>=accepted.after.entity.revision);
    assert.equal(checkpoint.world,before.world);assert.equal(checkpoint.eye,before.eye);
    assert.equal(checkpoint.branch,before.branch);assert.equal(checkpoint.entity.q.length,11);
    await evaluate(`window.addEventListener('vivo:phone-local-ready',event=>{
      window.__fieldRestored=(${summarize})(event.detail.state);
      window.__fieldPublishedOnRestore=(${summarize})(window.VivaPhoneEngine.publishedSnapshot());
    },{once:true});document.querySelector('#enterPhoneLocal').click()`);
    await until(()=>evaluate('Boolean(window.VivaPhoneEngine?.active)'),'reopened local engine');
    const restored=await until(()=>evaluate('window.__fieldRestored'),'restored owner envelope');
    assert.deepEqual(restored,checkpoint,'all eleven coordinates, revision, sequence, world, Eye and branch restore from the durable checkpoint');
    assert.deepEqual(await evaluate('window.__fieldPublishedOnRestore'),checkpoint,'public observation exposes the restored owner envelope');
    await evaluate("document.querySelector('#vivoAIButton').click(); [...document.querySelectorAll('#vivo-ai-accounts button')].find(b=>b.textContent==='Restore this world’s memory').click()");
    await until(()=>evaluate("document.querySelector('#vivoMemoryResult').textContent.includes('vivo.constructed-memory/1')"),'same-world memory restored');
    await evaluate("[...document.querySelectorAll('#vivo-ai-accounts button')].find(b=>b.textContent==='Recall through the network').click()");
    assert.equal(await evaluate("JSON.parse(document.querySelector('#vivoMemoryResult').textContent).value"),7);
    await evaluate("document.querySelector('#panel').close()");
    await evaluate("document.querySelector('#fieldLabTools').click();document.querySelector('[data-lab-action=agents]').click()");
    assert.equal(await evaluate("document.querySelector('[data-sheet=phone]').classList.contains('active')"),true);
    assert.equal(await evaluate("document.querySelectorAll('[data-local-cap]:checked').length"),0);
    await evaluate("document.querySelector('#panel').close();document.querySelector('#fieldLabTools').click();document.querySelector('[data-lab-action=hands]').click()");
    assert.equal(await evaluate("document.querySelector('[data-sheet=camera]').classList.contains('active')"),true);
    assert.equal(await evaluate('window.__cameraRequests'),0);
    assert.equal(await evaluate("document.querySelector('#recordCamera').checked"),false);
    assert.deepEqual(requests.filter(url=>/\/(api|ws)(\/|\?|$)/.test(new URL(url).pathname)),[]);
    assert.deepEqual(errors,[]);
    t.diagnostic('Real Chromium, native worker/runtime: 11D edit and persistent world/Eye reload passed; navigation grants no camera/agent permission and sends no backend requests. No physical-device claim.');
  } catch(error) {
    // TAP is already uploaded by every phone-suite workflow. Capture facts
    // before teardown, including failures that happen before app navigation.
    t.diagnostic(JSON.stringify({fieldLabBrowserFailure:{stage,message:error.message,startup,
      process:{exitCode:browser?.exitCode??null,signalCode:browser?.signalCode??null},
      cdp:transport?.snapshot()??null,stderr:stderr.slice(-12000),pageErrors:errors,requests}}));
    throw error;
  } finally {
    transport?.close();ws?.close();
    if(browser&&browser.exitCode===null&&browser.signalCode===null){
      const stop=signal=>new Promise(resolve=>{
        const done=()=>{clearTimeout(timer);browser.removeListener('close',done);resolve();};
        const timer=setTimeout(done,2000);browser.once('close',done);browser.kill(signal);
      });
      await stop('SIGTERM');
      if(browser.exitCode===null&&browser.signalCode===null)await stop('SIGKILL');
    }
    server.closeAllConnections();await new Promise(r=>server.close(r));
    await pause(100);await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
});
