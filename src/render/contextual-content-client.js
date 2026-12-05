/** Protected region transport, not authentication authority. Never fall back
 * to a local record, place resolved values on meshes, cache them or publish
 * them to global diagnostic state. The host must clear active detail views on
 * exit, session/region change and revocation. */
const BASE='/api/v1/object-space/contextual-content';
const SCOPE=['worldId','worldVersion','objectId','objectRevision','sourceRevision','regionId'];
const KINDS=new Set(['evidence','history','object','information']);
const handleId=x=>typeof x==='string' && /^[A-Za-z0-9_-]{43}$/.test(x);
const id=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x===x.trim()&&!/[\u0000-\u001f\u007f]/.test(x);
function binding(context){
 if (!context || typeof context!=='object') throw new TypeError('PROTECTED_CONTENT_CONTEXT_REQUIRED');
 for(const k of [...SCOPE,'sessionId']){
  const v=context[k];
  if(k.endsWith('Revision') ? (!Number.isSafeInteger(v)||v<0) : !id(v)) throw new TypeError('INVALID_PROTECTED_CONTENT_CONTEXT');
 }
 return Object.freeze(Object.fromEntries([...SCOPE,'sessionId'].map(k=>[k,context[k]])));
}
function same(expected, actual){return actual&&Object.keys(expected).every(k=>expected[k]===actual[k]);}
function exactKeys(x,keys){return !!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
const safeEntry=(entry,i)=>{
 if(!exactKeys(entry,['id','kind','label'])||!handleId(entry.id)||!KINDS.has(entry.kind)||entry.label!==`Artifact ${i+1}`) throw new Error('UNSAFE_PROTECTED_MANIFEST');
 return Object.freeze({id:entry.id,kind:entry.kind,label:entry.label});
};
/** Fail closed if a protected index sent to the renderer carries raw fields.
 * This is a presentation boundary check, not a grant of access. */
export function assertProtectedContentIndex(index){
 if(!exactKeys(index,['schema','objectId','objectRevision','sourceRevision','worldVersion','sessionId','protected','regions'])||index.schema!=='matumbo.interior-content/v1'||index.protected!==true||!Array.isArray(index.regions)||index.regions.length!==1)throw new Error('UNSAFE_PROTECTED_CONTENT_INDEX');
 const region=index.regions[0];
 if(!exactKeys(region,['id','kind','label','count','entries'])||region.kind!=='information'||region.label!=='Protected artifacts'||!Array.isArray(region.entries)||region.entries.length!==region.count||region.count>32)throw new Error('UNSAFE_PROTECTED_CONTENT_INDEX');
 binding({worldId:'renderer-bound',worldVersion:index.worldVersion,objectId:index.objectId,objectRevision:index.objectRevision,sourceRevision:index.sourceRevision,regionId:region.id,sessionId:index.sessionId});
 const entries=region.entries.map(safeEntry);
 if(new Set(entries.map(x=>x.id)).size!==entries.length)throw new Error('UNSAFE_PROTECTED_CONTENT_INDEX');
 return true;
}
/** Supply existing authenticated same-origin fetch or a fetch wrapper that
 * obtains the current authorized credential on each call. getActiveContext
 * reads the actual current object/region/session and revisions, not URL data. */
export function createContextualContentClient({fetchImpl=globalThis.fetch?.bind(globalThis),getActiveContext}={}){
 if(typeof fetchImpl!=='function'||typeof getActiveContext!=='function')throw new TypeError('AUTHENTICATED_CONTEXTUAL_TRANSPORT_REQUIRED');
 async function request(endpoint,context,extra,signal){
  const expected=binding(context);
  const assertCurrent=()=>{
   if(signal?.aborted||!same(expected,getActiveContext()))throw new Error('STALE_PROTECTED_CONTENT_CONTEXT');
  };
  assertCurrent();
  const body=Object.fromEntries(SCOPE.map(k=>[k,expected[k]]));
  const response=await fetchImpl(BASE+'/'+endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({...body,...extra}),signal});
  assertCurrent();
  if(!response?.ok)throw new Error('PROTECTED_CONTENT_DENIED_OR_UNAVAILABLE');
  if(!response.headers?.get('content-type')?.startsWith('application/json'))throw new Error('INVALID_PROTECTED_CONTENT_RESPONSE');
  const result=await response.json();
  assertCurrent();
  if(!same(expected,result))throw new Error('PROTECTED_CONTENT_RESPONSE_BINDING_MISMATCH');
  return result;
 }
 return Object.freeze({
  async loadRegion(context,{signal}={}){
   const result=await request('manifest',context,{},signal);
   if(!exactKeys(result,['schema',...SCOPE,'sessionId','entries'])||result.schema!=='matumbo.contextual-region/v1'||!Array.isArray(result.entries)||result.entries.length>32)throw new Error('UNSAFE_PROTECTED_MANIFEST');
   const entries=result.entries.map(safeEntry);
   if(new Set(entries.map(x=>x.id)).size!==entries.length)throw new Error('UNSAFE_PROTECTED_MANIFEST');
   // Renderer-facing contentIndex contains only coarse metadata. Never raw source IDs or values.
   const expected=binding(context);
   return Object.freeze({schema:'matumbo.interior-content/v1',objectId:expected.objectId,objectRevision:expected.objectRevision,
    sourceRevision:expected.sourceRevision,worldVersion:expected.worldVersion,sessionId:expected.sessionId,protected:true,
    regions:Object.freeze([Object.freeze({id:expected.regionId,kind:'information',label:'Protected artifacts',count:entries.length,entries:Object.freeze(entries)})])});
  },
  async resolveContentItem(context){
   if(!handleId(context?.contentId))throw new Error('PROTECTED_CONTENT_HANDLE_REQUIRED');
   const result=await request('resolve',context,{contentId:context.contentId},context.signal);
   if(!exactKeys(result,['schema',...SCOPE,'sessionId','contentId','content','readOnly'])||result.schema!=='matumbo.contextual-content/v1'||result.contentId!==context.contentId||result.readOnly!==true||!exactKeys(result.content,['id','kind','value'])||result.content.id!==context.contentId||!KINDS.has(result.content.kind))throw new Error('INVALID_PROTECTED_CONTENT_RESPONSE');
   // Caller receives authorized data for the selected detail only, not a second store.
   return result;
  },
 });
}
