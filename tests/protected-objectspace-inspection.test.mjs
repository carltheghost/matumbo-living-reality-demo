import test from 'node:test';
import assert from 'node:assert/strict';
import {createProtectedObjectSpaceInspection,assertUnprotectedObjectSpaceProjection} from '../src/render/protected-objectspace-inspection.js';
import {buildCanonicalObjectInterior} from '../src/domains/object-interior-content-contract.js';

const objectId='obj_'+'1'.repeat(32), handle='A'.repeat(43);
const binding={worldId:'world',worldVersion:'v1',objectId,objectRevision:7,sourceRevision:3,regionId:'seal:ring:outer',sessionId:'s1'};
const manifest=b=>({schema:'matumbo.contextual-region/v1',...b,entries:[{id:handle,kind:'evidence',label:'Artifact 1'}]});
const resolved=b=>({schema:'matumbo.contextual-content/v1',...b,contentId:handle,content:{id:handle,kind:'evidence',value:'private'},readOnly:true});
const response=(value,ok=true)=>({ok,headers:new Headers({'Content-Type':'application/json'}),json:async()=>value});
function fixture(custom){
 let active={...binding},detail=null,calls=[];
 const adapter=createProtectedObjectSpaceInspection({getActiveContext:()=>active,
  fetchImpl:async(url,options)=>{calls.push({url,options});return custom?custom(url,options,active):response(url.endsWith('/manifest')?manifest(active):resolved(active));},
  mountDetail:value=>{detail=value;},clearDetail:()=>{detail=null;}});
 return {adapter,calls,get detail(){return detail;},set context(v){active=v;}};
}
for(const regionId of ['seal:ring:outer','seal:ring:inner','seal:chamber','seal:core','object:identity','object:evidence','object:history','object:contents','object:integrity']){
 test('opaque manifest and private inspection: '+regionId,async()=>{
  const f=fixture();f.context={...binding,regionId};
  const index=await f.adapter.loadRegion();assert.equal(index.regions[0].id,regionId);
  assert.equal(JSON.stringify(index).includes('private'),false);assert.equal(f.detail,null);
  const receipt=await f.adapter.inspect(handle);assert.equal(f.detail.value,'private');
  assert.equal(Object.hasOwn(receipt,'value'),false);assert.equal(f.detail.objectId,objectId);
  assert.equal(f.calls[1].options.cache,'no-store');assert.equal(f.calls[1].options.redirect,'error');
  f.adapter.invalidate();assert.equal(f.detail,null);
 });
}
test('reject raw projection, unknown handles, and unavailable authority',async()=>{
 assert.throws(()=>assertUnprotectedObjectSpaceProjection({contentIndex:{protected:true}}),/AUTHENTICATED_INSPECTION/);
 assert.throws(()=>assertUnprotectedObjectSpaceProjection({protected:true}),/AUTHENTICATED_INSPECTION/);
 const f=fixture((url,options,b)=>url.endsWith('/manifest')?response(manifest(b)):response({},false));
 await assert.rejects(f.adapter.inspect(handle),/MANIFEST_REQUIRED/);await f.adapter.loadRegion();
 await assert.rejects(f.adapter.inspect('B'.repeat(43)),/HANDLE_NOT_IN_REGION/);
 await assert.rejects(f.adapter.inspect(handle),/DENIED_OR_UNAVAILABLE/);assert.equal(f.detail,null);
});
test('reject private data in manifest and substituted response binding/kind',async()=>{
 const f=fixture((url,options,b)=>response(url.endsWith('/manifest')?{...manifest(b),private:'leak'}:resolved(b)));
 await assert.rejects(f.adapter.loadRegion(),/UNSAFE_PROTECTED_MANIFEST/);
 const g=fixture((url,options,b)=>response(url.endsWith('/manifest')?manifest(b):resolved({...b,sourceRevision:99})));
 await g.adapter.loadRegion();await assert.rejects(g.adapter.inspect(handle),/BINDING_MISMATCH/);assert.equal(g.detail,null);
 const h=fixture((url,options,b)=>response(url.endsWith('/manifest')?manifest(b):{...resolved(b),content:{id:handle,kind:'object',value:'private'}}));
 await h.adapter.loadRegion();await assert.rejects(h.adapter.inspect(handle),/CONTENT_BINDING_MISMATCH/);assert.equal(h.detail,null);
});
test('invalidate during pending inspection, even when the same region returns',async()=>{
 let complete;const f=fixture((url,options,b)=>url.endsWith('/manifest')?response(manifest(b)):new Promise(resolve=>{complete=()=>resolve(response(resolved(b)));}));
 await f.adapter.loadRegion();const pending=f.adapter.inspect(handle);f.adapter.invalidate();complete();
 await assert.rejects(pending,/STALE_PROTECTED/);assert.equal(f.detail,null);
 f.adapter.dispose();await assert.rejects(f.adapter.loadRegion(),/CLOSED/);
});
test('canonical missing evidence stays missing and history paths identify real sources',()=>{
 const record={schema:'matumbo.living-object',version:'3.1',identity:{objectId},revision:{aggregate:7},information:{evidence:{sixLenses:{writers:{status:'unavailable',value:null},h2h:{status:'available',value:0}}},forecastHistory:{receipts:[{receiptId:'r1'}]},event:{history:[{id:'e1'}]},provenance:[{id:'p1'}]}};
 const projection=buildCanonicalObjectInterior(record), byId=id=>projection.regions.find(r=>r.regionId===id);
 const [writers,h2h]=byId('object:evidence').content;assert.equal(writers.present,false);assert.equal(writers.value,null);assert.equal(h2h.present,true);
 assert.deepEqual(byId('object:history').content.map(x=>x.sourcePath),['information.forecastHistory.receipts[0]','information.event.history[0]','information.provenance[0]']);
 assert.equal(record.information.evidence.sixLenses.writers.status,'unavailable');
});
