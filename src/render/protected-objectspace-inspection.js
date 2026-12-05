/** ObjectSpace protected detail adapter. The existing runtime owns camera, path
 * and geometry. Only opaque region entries may enter scene/presentation state.
 * This module does not implement or attest cryptography. */
import {createContextualContentClient,assertProtectedContentIndex} from './contextual-content-client.js';

const REGION_IDS=new Set([
 'object:identity','object:evidence','object:history','object:contents','object:integrity',
 'seal:ring:outer','seal:ring:inner','seal:chamber','seal:core',
]);
const FIELDS=['worldId','worldVersion','objectId','objectRevision','sourceRevision','regionId','sessionId'];
const same=(a,b)=>!!a&&!!b&&FIELDS.every(k=>a[k]===b[k]);

/** Existing raw projection paths must not accept an explicitly protected index.
 * This is a secondary guard, not a classifier or a replacement for safe bootstrap. */
export function assertUnprotectedObjectSpaceProjection(record){
 if(record?.protected===true||record?.contentIndex?.protected===true)
  throw new Error('PROTECTED_OBJECT_SPACE_REQUIRES_AUTHENTICATED_INSPECTION');
}

/** Host supplies its real active context and synchronous object-local detail
 * mount/clear functions. Call invalidate BEFORE every path/session/epoch change,
 * logout, revocation or disposal. Never use a presentation publisher as a sink. */
export function createProtectedObjectSpaceInspection({fetchImpl,getActiveContext,mountDetail,clearDetail}={}){
 if(![fetchImpl,getActiveContext,mountDetail,clearDetail].every(fn=>typeof fn==='function'))
  throw new TypeError('PROTECTED_OBJECT_SPACE_HOST_REQUIRED');
 const client=createContextualContentClient({fetchImpl,getActiveContext});
 let generation=0,pending=null,active=null,closed=false;
 function invalidate(){
  generation++;pending?.abort();pending=null;active=null;
  clearDetail();
 }
 function context(){
  const current=getActiveContext();
  if(!current||!/^obj_[0-9a-f]{32}$/.test(current.objectId??'')||!REGION_IDS.has(current.regionId))
   throw new Error('PROTECTED_OBJECT_SPACE_CONTEXT_INVALID');
  return Object.freeze(Object.fromEntries(FIELDS.map(k=>[k,current[k]])));
 }
 function begin(){
  if(closed)throw new Error('PROTECTED_OBJECT_SPACE_CLOSED');
  pending?.abort();
  const controller=new AbortController(),ticket=++generation;
  pending=controller;
  return {controller,ticket};
 }
 function check(binding,job){
  if(closed||job.controller.signal.aborted||job.ticket!==generation||!same(binding,getActiveContext()))
   throw new Error('STALE_PROTECTED_OBJECT_SPACE_INSPECTION');
 }
 async function loadRegion(){
  invalidate();
  const binding=context(),job=begin();
  try{
   const index=await client.loadRegion(binding,{signal:job.controller.signal});
   check(binding,job);assertProtectedContentIndex(index);
   active={binding,index};
   return index;
  }finally{if(pending===job.controller)pending=null;}
 }
 async function inspect(contentId){
  const binding=context(),selected=active;
  if(!selected||!same(selected.binding,binding)){
   invalidate();throw new Error('PROTECTED_OBJECT_SPACE_MANIFEST_REQUIRED');
  }
  const entry=selected.index.regions[0].entries.find(x=>x.id===contentId);
  clearDetail();
  const job=begin();
  try{
   if(!entry)throw new Error('PROTECTED_OBJECT_SPACE_HANDLE_NOT_IN_REGION');
   const result=await client.resolveContentItem({...binding,contentId,signal:job.controller.signal});
   check(binding,job);
   if(active!==selected||result.content.kind!==entry.kind)throw new Error('PROTECTED_OBJECT_SPACE_CONTENT_BINDING_MISMATCH');
   // Only the selected object's private detail receives the authorized value.
   // Do not return it to the scene, global diagnostics or a publisher.
   try{mountDetail(Object.freeze({objectId:binding.objectId,regionId:binding.regionId,
    contentId,kind:entry.kind,value:result.content.value,readOnly:true}));}
   catch(error){clearDetail();throw error;}
   return Object.freeze({objectId:binding.objectId,regionId:binding.regionId,contentId,readOnly:true});
  }finally{if(pending===job.controller)pending=null;}
 }
 function dispose(){if(!closed){closed=true;invalidate();}}
 return Object.freeze({loadRegion,inspect,invalidate,dispose});
}
