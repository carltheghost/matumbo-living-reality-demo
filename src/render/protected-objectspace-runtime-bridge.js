/** Protected ObjectSpace bridge. Only opaque gateway metadata enters the
 * existing geometry/hierarchy runtime. The authenticated adapter owns detail.
 * The host must supply real current-session/revocation signals. */
import {createProtectedObjectSpaceInspection} from './protected-objectspace-inspection.js';
import {assertProtectedContentIndex} from './contextual-content-client.js';
export const isProtectedObjectRecord=record=>record?.protected===true||record?.contentIndex?.protected===true;
export function protectedSourceRevision(record,objectRevision){
 const value=record?.contentIndex?.sourceRevision??record?.sourceRevision??objectRevision;
 if(!Number.isSafeInteger(value)||value<0)throw new Error('PROTECTED_SOURCE_REVISION_INVALID');
 return value;
}
export async function prepareProtectedObjectInterior({binding,fetchImpl,validate,stagingCurrent,signal,mountDetail,clearDetail}){
 let live=true,activated=false,isActive=()=>false;
 const current=()=>live&&!signal?.aborted&&(activated?isActive():stagingCurrent())?binding:null;
 const check=async()=>{if(!current())throw Error('STALE_PROTECTED_INTERIOR');await validate();if(!current())throw Error('STALE_PROTECTED_INTERIOR');};
 const adapter=createProtectedObjectSpaceInspection({
  getActiveContext:current,
  fetchImpl:async(path,options)=>{
   await check();
   const response=await fetchImpl(path,options);
   await check();
   return {ok:response.ok,headers:response.headers,json:async()=>{const result=await response.json();await check();return result;}};
  },
  mountDetail:detail=>{if(!activated||!current())throw Error('STALE_PROTECTED_INTERIOR');mountDetail(detail);},
  clearDetail,
 });
 const dispose=()=>{if(!live)return;live=false;adapter.dispose();signal?.removeEventListener('abort',dispose);};
 signal?.addEventListener('abort',dispose,{once:true});
 try{
  await check();
  const index=await adapter.loadRegion();
  assertProtectedContentIndex(index);
  await check();
  const region=index.regions[0];
  if(!region.entries.length)throw Error('EMPTY_PROTECTED_INTERIOR');
  // No plaintext, source paths, ciphertext, raw record, or nested references.
  const entries=region.entries.map(e=>({id:e.id,contentId:e.id,kind:e.kind,label:e.label}));
  const manifest=Object.freeze({schema:'matumbo.object-interior/v1',objectId:binding.objectId,
   worldId:binding.worldId,worldVersion:binding.worldVersion,objectRevision:binding.objectRevision,
   sourceRevision:binding.sourceRevision,sessionId:binding.sessionId,source:'authenticated-protected-interior',
   protected:true,protectedIndex:index,nodes:[{id:region.id,parentId:null,label:region.label,regionId:region.id,depth:1,
    content:entries,contentCount:entries.length}],
   objectSpace:{schema:'matumbo.object-space-content/1',objectId:binding.objectId,
    items:entries.map(e=>({kind:'evidence',id:e.id,sourceId:e.id,label:e.label}))}});
  return Object.freeze({manifest,validate:check,activate(fn){if(!live)throw Error('PROTECTED_INTERIOR_INVALIDATED');isActive=fn;activated=true;},
   async inspect(id){if(!activated)throw Error('PROTECTED_INTERIOR_NOT_ACTIVE');try{await check();return await adapter.inspect(id);}catch(error){clearDetail();throw error;}},dispose});
 }catch(error){dispose();throw error;}
}

/** The parent can know the canonical route, never the protected child's title,
 * private fields, lineage, payload, or arbitrary projection data. */
export function protectedChildReference(record,parentObjectId){
 if(!isProtectedObjectRecord(record))return record;
 const objectId=record.identity?.objectId??record.objectId??record.id;
 return {id:objectId,objectId,parentObjectId,name:'Protected object',protected:true,
  identity:{objectId,parentObjectId,kind:'Protected object'}};
}
