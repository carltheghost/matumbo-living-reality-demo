// Actual protected inspection adapter over fixture HTTPS. This is NOT DOM or browser evidence.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createProtectedObjectSpaceInspection } from '../../../src/render/protected-objectspace-inspection.js';
import { requestRaw } from './transport.mjs';
const {url, tokenA, tokenB,caPath}=JSON.parse(readFileSync(0,'utf8'));
assert.equal(new URL(url).hostname,'127.0.0.1');
assert.equal(new URL(url).protocol,'https:');
let token=tokenA, active=null, detail=null, delayed=null;
const checks=[];
const transports=[];
const pass=(label)=>checks.push(label);
const wire=async(path,opts={})=>{
 const result=await requestRaw(new URL(path,url).href,{...opts,ca:readFileSync(caPath),headers:{...opts.headers,Origin:url,Cookie:`fixture_session=${token}`}});
 assert.equal(result.transport.protocol,'TLSv1.3');assert.equal(result.transport.group,'X25519MLKEM768');assert.equal(result.transport.authorized,true);assert.equal(result.transport.reused,false);
 transports.push(result.transport);
 return new Response(result.body,{status:result.status,headers:result.headers});
};
const fetchImpl=async(path,opts)=>{
 const response=await wire(path,opts);
 // Hold an already received real HTTP response at the transport boundary.
 // Deliberately ignore abort while holding it to challenge generation checks.
 if(delayed && path.endsWith('/resolve')){ const d=delayed;d.arrived();await d.gate; }
 return response;
};
const context=async()=>{const r=await wire('/fixture/context');assert.equal(r.status,200);return r.json();};
const adapter=createProtectedObjectSpaceInspection({fetchImpl,getActiveContext:()=>active,mountDetail:d=>{detail=d;},clearDetail:()=>{detail=null;}});
try{
 active=await context();const index=await adapter.loadRegion();const h=index.regions[0].entries[0].id;
 assert.equal(index.protected,true);assert.equal(detail,null);assert.ok(!JSON.stringify(index).includes('SYNTHETIC_PRIVATE_DETAIL_763B'));assert.ok(!JSON.stringify(index).includes('synthetic-private-record'));pass('opaque discovery with exact JS adapter');
 const selected=await adapter.inspect(h);assert.equal(detail.value.text,'SYNTHETIC_PRIVATE_DETAIL_763B');assert.ok(!Object.hasOwn(selected,'value'));pass('private value delivered only to detail sink');
 adapter.invalidate();assert.equal(detail,null);await assert.rejects(adapter.inspect(h));pass('invalidate clears detail and rejects old manifest');
 const index2=await adapter.loadRegion();const h2=index2.regions[0].entries[0].id;
 token=tokenB;await assert.rejects(adapter.inspect(h2));assert.equal(detail,null);pass('second authenticated session cannot reuse first session handle');
 adapter.invalidate();active=await context();const index3=await adapter.loadRegion();const h3=index3.regions[0].entries[0].id;
 await adapter.inspect(h3);assert.equal(detail.value.text,'SYNTHETIC_PRIVATE_DETAIL_763B');pass('second session can inspect its own fresh handle');
 let arrived,release;const arrival=new Promise(r=>{arrived=r;});const gate=new Promise(r=>{release=r;});delayed={arrived,gate};
 const old=adapter.inspect(h3);const rejected=assert.rejects(old);await arrival;adapter.invalidate();release();await rejected;delayed=null;assert.equal(detail,null);pass('late real HTTP response cannot reopen invalidated detail');
 const index4=await adapter.loadRegion();const h4=index4.regions[0].entries[0].id;active={...active,regionId:'object:identity'};
 await assert.rejects(adapter.inspect(h4));assert.equal(detail,null);pass('region transition rejects stale selection');
}finally{adapter.dispose();}
console.log(JSON.stringify({status:'PASS',checks,verified_hybrid_connections:transports.length,negotiated_group:'X25519MLKEM768'}));
