/** Connect authenticated compartments to the existing ObjectSpace path and
 * Reality Assembly surface. Public navigation records stay public; protected
 * records still cannot enter the runtime's ordinary projection pipeline.
 * The host owns canonical authority, session events and camera handoff. */
import {createProtectedObjectSpaceInspection} from './protected-objectspace-inspection.js';
import {assertProtectedContentIndex} from './contextual-content-client.js';

const fields=['worldId','worldVersion','objectId','objectRevision','sourceRevision','regionId','sessionId'];
const sameBinding=(a,b)=>!!a&&!!b&&fields.every(key=>a[key]===b[key]);
const revision=record=>record?.revision?.aggregate??record?.revision;
const parent=record=>{
  for(const source of [record,record?.identity,record?.objectSpace?.connection,record?.connection])
    if(source&&Object.hasOwn(source,'parentObjectId'))return source.parentObjectId;
  return null;
};
const pathKey=snapshot=>JSON.stringify(snapshot.objectPath);
const sessionKey=session=>{
  if(typeof session?.sessionId!=='string'||!session.sessionId||
    !['string','number'].includes(typeof session.authorizationEpoch)||
    String(session.authorizationEpoch).length===0)throw new Error('PROTECTED_RENDERER_SESSION_REQUIRED');
  return JSON.stringify([session.sessionId,session.authorizationEpoch]);
};

export function createProtectedObjectSpaceRenderer({
  runtime,assembly,fetchImpl,getSessionContext,resolveContext,resolveRecord,
  getSurface,mountIndex,eventTarget=globalThis.document,
}={}){
  if(!runtime?.subscribeInvalidation||!runtime?.getInsideSnapshot||!assembly?.mountFeatureSurface||
    !assembly?.getSnapshot||![fetchImpl,getSessionContext,resolveContext,resolveRecord,getSurface,mountIndex].every(fn=>typeof fn==='function'))
    throw new TypeError('PROTECTED_RENDERER_HOST_REQUIRED');

  let active=null,pending=null,pendingView=null,geometry=null,generation=0,navigation=0,closed=false;
  const status=(view,text)=>{if(view?.status)view.status.textContent=text;};
  const currentBinding=()=>{
    const snapshot=runtime.getInsideSnapshot(),current=snapshot.current;
    if(!snapshot.inside||!current)throw new Error('PROTECTED_RENDERER_NOT_INSIDE');
    return {snapshot,binding:{worldId:current.worldId,worldVersion:current.worldVersion,
      objectId:current.objectId,objectRevision:current.objectRevision,sourceRevision:current.sourceRevision,
      regionId:current.currentRegionId,sessionId:current.sessionId}};
  };
  function validSurface(view){
    if(!view||typeof view.featureId!=='string'||!view.panel?.id||!view.panel.contains?.(view.detail)||
      !view.panel.contains?.(view.entries)||view.entries===view.detail||
      (view.status&&!view.panel.contains(view.status))||typeof view.entries.replaceChildren!=='function')
      throw new Error('PROTECTED_RENDERER_LOCAL_SURFACE_REQUIRED');
    // The provider may reuse and mutate its view record. A captured ownership
    // lease must retain the original owner and DOM identities in that case.
    return Object.freeze({featureId:view.featureId,panel:view.panel,detail:view.detail,entries:view.entries,status:view.status});
  }
  function ownsSurface(entry){
    const state=assembly.getSnapshot(),view=getSurface(entry.binding.objectId);
    return view?.panel===entry.view.panel&&view?.detail===entry.view.detail&&view?.entries===entry.view.entries&&
      view?.featureId===entry.view.featureId&&!view.panel.hidden&&view.panel.isConnected!==false&&
      state.active===true&&state.mode==='present'&&state.reality?.activeId===entry.workspace&&
      state.surfaceContextRevision===entry.surfaceRevision&&state.selectedId===view.featureId&&
      state.liveSurfaces?.some(surface=>surface.featureId===view.featureId&&surface.panelId===view.panel.id);
  }
  function isCurrent(entry){
    try{
      const current=currentBinding();
      return !closed&&active===entry&&entry.generation===generation&&
        entry.session===sessionKey(getSessionContext())&&sameBinding(entry.binding,current.binding)&&
        entry.path===pathKey(current.snapshot)&&ownsSurface(entry);
    }catch{return false;}
  }
  // Bind transport AND asynchronous JSON decoding to the current UI operation.
  // A second tap may still be confirming authority while the first read ends.
  const protectedFetch=async(url,options)=>{
    const operation=pending;
    if(!operation)throw new Error('STALE_PROTECTED_RENDERER_REQUEST');
    const signal=AbortSignal.any([operation.signal,options.signal].filter(Boolean));
    const response=await fetchImpl(url,{...options,signal});
    const check=()=>{if(signal.aborted||pending!==operation)throw new Error('STALE_PROTECTED_RENDERER_REQUEST');};
    check();
    return {ok:response.ok,headers:response.headers,json:async()=>{const value=await response.json();check();return value;}};
  };
  const inspection=createProtectedObjectSpaceInspection({fetchImpl:protectedFetch,
    getActiveContext:()=>active&&isCurrent(active)?active.binding:null,
    clearDetail:()=>{if(active)active.view.detail.textContent='';},
    mountDetail:detail=>{
      if(!active||!isCurrent(active)||detail.objectId!==active.binding.objectId||detail.regionId!==active.binding.regionId)
        throw new Error('STALE_PROTECTED_RENDERER_SURFACE');
      // Values never leave this sink, including HTML-shaped synthetic values.
      active.view.detail.textContent=typeof detail.value==='string'?detail.value:JSON.stringify(detail.value,null,2);
    },
  });
  function clear(){
    generation++;pending?.abort();pending=null;pendingView=null;
    inspection.invalidate();
    if(active){active.view.entries.replaceChildren();status(active.view,'Sealed');}
    active=null;
    const previous=geometry;geometry=null;previous?.dispose();
  }
  function invalidate(){navigation++;clear();}
  const unsubscribe=runtime.subscribeInvalidation(clear);
  const detached=event=>{
    if(event.detail?.attached===false&&typeof event.detail.panelId==='string'&&
      [active?.view.panel.id,pendingView?.panel.id].includes(event.detail.panelId))invalidate();
  };
  eventTarget?.addEventListener?.('matumbo:reality-lens-surface-attachment',detached);

  /** Check the actual committed path, not a caller-supplied object ID. The
   * canonical provider must return current, correctly versioned public shells.
   * The encrypted gateway independently confirms authorization before release. */
  async function confirm(expected,signal,check){
    for(let i=0;i<expected.snapshot.objectPath.length;i++){
      const frame=expected.snapshot.objectPath[i];
      const record=await resolveRecord(frame.objectId,{signal});check();
      if((record?.identity?.objectId??record?.id)!==frame.objectId||revision(record)!==frame.objectRevision||
        (i>0&&parent(record)!==expected.snapshot.objectPath[i-1].objectId))
        throw new Error('STALE_PROTECTED_RENDERER_ROUTE');
    }
    const context=await resolveContext({...expected.binding,signal});check();
    // Never rewrite source revisions or session IDs to make them agree.
    if(!sameBinding(context,expected.binding))throw new Error('PROTECTED_RENDERER_CONTEXT_MISMATCH');
    return Object.freeze(Object.fromEntries(fields.map(key=>[key,context[key]])));
  }
  async function refresh(){
    if(closed)throw new Error('PROTECTED_RENDERER_CLOSED');
    clear();
    const expected=currentBinding(),session=sessionKey(getSessionContext()),ticket=generation;
    const view=validSurface(getSurface(expected.binding.objectId));
    const initial=assembly.getSnapshot(),lease={workspace:initial.reality?.activeId,
      revision:initial.surfaceContextRevision,panelId:view.panel.id,hidden:view.panel.hidden};
    const controller=new AbortController();pending=controller;pendingView=view;
    const currentSurface=()=>{
      const surface=getSurface(expected.binding.objectId),state=assembly.getSnapshot();
      return surface?.panel===view.panel&&surface?.detail===view.detail&&surface?.entries===view.entries&&
        surface?.featureId===view.featureId&&view.panel.id===lease.panelId&&view.panel.isConnected!==false&&
        view.panel.hidden===lease.hidden&&state.active===true&&
        state.mode==='present'&&state.selectedId===view.featureId&&state.reality?.activeId===lease.workspace&&
        state.surfaceContextRevision===lease.revision&&
        !state.liveSurfaces?.some(item=>item.panelId===lease.panelId&&item.featureId!==view.featureId);
    };
    const check=()=>{
      if(closed||ticket!==generation||controller.signal.aborted||sessionKey(getSessionContext())!==session)
        throw new Error('STALE_PROTECTED_RENDERER_CONTEXT');
      const now=currentBinding();
      if(!sameBinding(now.binding,expected.binding)||pathKey(now.snapshot)!==pathKey(expected.snapshot))
        throw new Error('STALE_PROTECTED_RENDERER_ROUTE');
      // Authority may take time. Do not reclaim a physical panel, select an
      // old owner or attach into a different workspace when that read returns.
      if(!currentSurface())throw new Error('STALE_PROTECTED_RENDERER_SURFACE');
    };
    try{
      const binding=await confirm(expected,controller.signal,check);check();
      view.panel.hidden=false;lease.hidden=false;
      if(!assembly.mountFeatureSurface(view.featureId,view.panel))throw new Error('PROTECTED_RENDERER_MOUNT_REJECTED');
      check();
      const state=assembly.getSnapshot();
      active={binding,view,session,generation:ticket,path:pathKey(expected.snapshot),
        workspace:state.reality?.activeId,surfaceRevision:state.surfaceContextRevision};
      const entry=active;
      if(!isCurrent(entry))throw new Error('STALE_PROTECTED_RENDERER_SURFACE');
      status(view,'Loading protected artifacts');
      const index=await inspection.loadRegion();check();
      if(!isCurrent(entry))throw new Error('STALE_PROTECTED_RENDERER_SURFACE');
      assertProtectedContentIndex(index);
      const mounted=mountIndex({index,context:binding});
      if(!mounted||typeof mounted.dispose!=='function'||typeof mounted.then==='function')
        throw new Error('PROTECTED_RENDERER_SYNCHRONOUS_GEOMETRY_REQUIRED');
      geometry=mounted;
      if(!isCurrent(entry))throw new Error('STALE_PROTECTED_RENDERER_SURFACE');
      for(const item of index.regions[0].entries){
        const button=view.panel.ownerDocument.createElement('button');
        button.type='button';button.textContent=item.label;button.dataset.protectedArtifact=item.id;
        button.addEventListener('click',()=>{
          if(!isCurrent(entry)){sync();return;}
          inspect(item.id).catch(()=>{}); // The exact local status reports denial.
        });
        view.entries.append(button);
      }
      status(view,'Protected artifacts ready');
      return Object.freeze({objectId:binding.objectId,regionId:binding.regionId,count:index.regions[0].count,readOnly:true});
    }catch(error){
      if(ticket===generation){const owned=currentSurface();clear();if(owned)status(view,'Protected content unavailable');}
      throw error;
    }finally{if(pending===controller){pending=null;pendingView=null;}}
  }
  async function inspect(contentId){
    const entry=active;
    if(!entry||!isCurrent(entry)){sync();throw new Error('PROTECTED_RENDERER_REFRESH_REQUIRED');}
    // Clear immediately, including when authority/route confirmation denies.
    entry.view.detail.textContent='';
    pending?.abort();const controller=new AbortController();pending=controller;
    const check=()=>{if(controller.signal.aborted||pending!==controller||!isCurrent(entry))throw new Error('STALE_PROTECTED_RENDERER_CONTEXT');};
    try{
      await confirm(currentBinding(),controller.signal,check);check();
      const receipt=await inspection.inspect(contentId);check();
      status(entry.view,'Protected detail open');return receipt;
    }catch(error){
      if(active===entry&&pending===controller){const owned=ownsSurface(entry);clear();if(owned)status(entry.view,'Protected content unavailable');}
      throw error;
    }finally{if(pending===controller)pending=null;}
  }
  async function navigate(operation){
    if(closed)throw new Error('PROTECTED_RENDERER_CLOSED');
    invalidate();const ticket=navigation;
    const result=await operation();
    if(closed||ticket!==navigation)throw new Error('STALE_PROTECTED_RENDERER_NAVIGATION');
    if(runtime.getInsideSnapshot().inside)await refresh();
    return result;
  }
  const enterInside=(objectId,regionId='object:contents')=>navigate(()=>runtime.enterInside(objectId,regionId));
  const enterNested=objectId=>navigate(async()=>{
    const result=await runtime.enterNested(objectId);
    runtime.selectRegion('object:contents');return result;
  });
  const back=()=>navigate(()=>runtime.exitInside());
  const selectRegion=regionId=>navigate(()=>runtime.selectRegion(regionId));
  function sync(){if(active&&!isCurrent(active))invalidate();}
  function close(){
    const entry=active,owned=entry&&ownsSurface(entry);
    try{invalidate();}finally{
      if(owned){assembly.clearFeatureSurface(entry.view.featureId,{closePanel:false});entry.view.panel.hidden=true;}
    }
  }
  function dispose(){
    if(closed)return;
    try{close();}finally{
      closed=true;unsubscribe();
      eventTarget?.removeEventListener?.('matumbo:reality-lens-surface-attachment',detached);
      inspection.dispose();
    }
  }
  return Object.freeze({enterInside,enterNested,back,selectRegion,refresh,inspect,invalidate,sync,close,dispose,
    getSnapshot:()=>Object.freeze({active:!!active,closed,binding:active?{...active.binding}:null})});
}
