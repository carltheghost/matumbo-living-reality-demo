import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=await readFile(new URL('../services/vivo/web/application/device-check.mjs',import.meta.url),'utf8');
const block=source.slice(source.indexOf('async function fetchWithTimeout('),source.indexOf('async function readReleaseIdentity('));
function client(fetch){
  assert.ok(block.startsWith('async function fetchWithTimeout('));
  return runInNewContext(block+';fetchWithTimeout',{fetch,AbortController,setTimeout,clearTimeout});
}

test('device health probe keeps its deadline through a stalled response body',async()=>{
  let signal,consumed=false;
  const request=client(async(_url,options)=>{
    signal=options.signal;
    return {json:()=>{consumed=true;return new Promise(()=>{});}};
  });
  await assert.rejects(request('/healthz',{},25,response=>response.json()),/timed out/i);
  assert.equal(consumed,true,'the response headers completed before its body stalled');
  assert.equal(signal.aborted,true);
});

test('late responses after the device-check deadline cannot run their consumer',async()=>{
  let resolveFetch,consumed=false;
  const request=client(()=>new Promise(resolve=>{resolveFetch=resolve;}));
  await assert.rejects(request('/healthz',{},25,()=>{consumed=true;}),/timed out/i);
  resolveFetch({ok:true});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(consumed,false);
});

test('successful release headers and health bodies keep their original result',async()=>{
  const response={ok:true,headers:{get:()=> 'sha256:fixture'},json:async()=>({ok:true})};
  const request=client(async()=>response);
  assert.equal(await request('/device-check',{method:'HEAD'},100),response);
  assert.equal((await request('/healthz',{},100,result=>result.json())).ok,true);
});
