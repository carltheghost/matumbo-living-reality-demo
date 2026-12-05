/**
 * Production host seam for #219 ObjectSpaceRuntime.
 *
 * This module does not own movement, hierarchy, breadcrumbs or camera state.
 * It validates canonical content, prepares artifacts before entry, delegates
 * entry/nested/exit to #219, and publishes the runtime's actual current path.
 */
import {projectObjectInformation,projectOriginalSealRegions} from "../render/object-space-information.js";
import {createInformationArtifacts} from "../render/object-space-artifacts.js";

function waitForMovement(movement, eventType, timeoutMs=3000) {
  return new Promise((resolve,reject)=>{
    let unsubscribe=()=>{};
    const timer=setTimeout(()=>{unsubscribe();reject(new Error("OBJECT_SPACE_TRANSITION_TIMEOUT:"+eventType));},timeoutMs);
    unsubscribe=movement.subscribe(eventType,event=>{
      clearTimeout(timer);unsubscribe();resolve(event);
    });
  });
}
function objectIdOf(record){return record?.identity?.objectId??record?.id??record?.objectId??null;}

export function createObjectSpacePresentationHost({
  runtime,movement,THREE,resolveRecord,resolveChildren=()=>[],resolveSealSnapshot=null,
  sceneAdapter,publisher=null,endpointAdapters=[],gateRegistry=null,getSessionContext=null,onState=null,onInspect=null,
}={}) {
  if(!runtime||typeof runtime.enterInside!=="function"||typeof runtime.enterNested!=="function"
    ||typeof runtime.exitInside!=="function"||typeof runtime.getInsideSnapshot!=="function") {
    throw new TypeError("The converged #219 ObjectSpaceRuntime is required");
  }
  if(!movement||typeof movement.subscribe!=="function")throw new TypeError("#219 worldMovement event source required");
  if(typeof resolveRecord!=="function"||typeof sceneAdapter?.mount!=="function"||typeof sceneAdapter?.unmount!=="function") {
    throw new TypeError("Canonical record resolver and reversible scene mount adapter required");
  }
  let artifactMount=null,activeProjection=null,disposed=false;
  const publisherRef=publisher;
  const endpoints=[...endpointAdapters];
  async function project(record,{seal=false}={}) {
    seal=seal||record?.originalSeal===true||record?.originalSeal?.enabled===true
      ||record?.seal?.enabled===true||record?.type==="original-seal";
    if(seal) {
      if(typeof resolveSealSnapshot!=="function")throw new Error("CANONICAL_SEAL_RESOLVER_UNAVAILABLE");
      const movementContext=movement.getSessionContext?.()??movement.getSnapshot?.()??{};
      const session=await getSessionContext?.()??{};
      const context={...movementContext,...session,objectRevision:record.revision?.aggregate??record.revision??0};
      return {kind:"seal",regions:projectOriginalSealRegions(await resolveSealSnapshot(record,context))};
    }
    return {kind:"object",projection:projectObjectInformation(record,{children:await resolveChildren(objectIdOf(record))})};
  }
  function itemsForRegion(projection,regionId=null) {
    if(projection.kind==="seal") {
      const region=projection.regions.find(x=>x.regionId===regionId)??projection.regions[0];
      return {region,items:region.content.map(item=>({
        id:item.contentId,kind:typedVisualKind(item.kind),sourceId:item.contentId,
        sourcePath:item.sourcePath,sourceRevision:item.sourceRevision,present:item.present,
        label:item.label,value:item.value,metadata:{canonicalKind:item.kind,ownerObjectId:item.ownerObjectId},
      }))};
    }
    const p=projection.projection;
    const resources=p.resources.map(item=>({...item,id:item.resourceId,sourceId:item.sourceId,kind:typedVisualKind(item.kind)}));
    const evidence=p.evidenceStates.map(item=>({...item,id:item.id,kind:"evidence"}));
    const history=p.history.map(item=>({...item,id:item.id,kind:"history"}));
    const children=p.nestedObjects.map(item=>({...item,id:item.id,kind:"object"}));
    const groups={
      information:resources.filter(item=>item.kind==="record"),
      evidence,
      history,
      nested:children,
      provenance:resources.filter(item=>item.kind==="provenance"),
      operations:resources.filter(item=>["deed","integrity-commitment","document","media","link","record"].includes(item.kind)&&item.kind!=="record"),
    };
    const groupKey=({identity:"information","nested-objects":"nested"})[regionId]??regionId;
    const all=regionId&&groups[groupKey]?groups[groupKey]:[...evidence,...history,...children,...resources];
    const region={regionId:regionId??"object:information",label:regionId??"Object information",depth:1,content:all};
    return {region,items:all};
  }
  function regionRadius(regionId) {
    return ({
      "seal:ring:outer":1.65,
      "seal:ring:inner":1.2,
      "seal:chamber":0.78,
      "seal:core":0.38,
    })[regionId]??1.4;
  }
  function typedVisualKind(kind) {
    if(["evidence","history","object"].includes(kind))return kind;
    if(kind==="nested-object-reference")return "object";
    if(kind==="integrity"||kind==="settlement"||kind==="integrity-commitment"||kind==="settlement-commitment"
      ||kind==="deed-commitments")return "integrity-commitment";
    if(kind==="collectible-title"||kind==="canonical-identity"||kind==="immutable-genesis"
      ||kind==="lifecycle"||kind==="nested-object-index"||kind==="interior-index")return "record";
    if(kind==="ownership-history")return "history";
    if(kind==="deed-index"||kind==="transformation-deeds"||kind==="provenance-deeds"||kind==="deed")return "deed";
    if(kind==="provenance"||kind==="provenance-deed")return "provenance";
    if(kind==="document")return "document";
    if(["media","audio","video","image"].includes(kind))return "media";
    if(kind==="link"||kind==="record")return kind;
    if(kind==="embedded-content")return "document";
    throw new Error("UNSUPPORTED_CANONICAL_RESOURCE_KIND:"+kind);
  }
  function registerArtifactTargets(artifacts) {
    if(typeof sceneAdapter.registerTarget!=="function")return [];
    const disposers=[];
    try {
      for(const mesh of artifacts.meshes) {
        const dispose=sceneAdapter.registerTarget(mesh);
        if(typeof dispose==="function")disposers.push(dispose);
      }
      return disposers;
    } catch(error) {
      for(const dispose of disposers)try{dispose()}catch{}
      throw error;
    }
  }
  function disposeMount(mount) {
    if(!mount)return;
    for(const dispose of mount.targetDisposers??[])try{dispose()}catch{}
    try{sceneAdapter.unmount(mount.group)}finally{mount.artifacts.dispose();}
  }
  function cleanupArtifacts() {
    if(!artifactMount)return;
    const current=artifactMount;artifactMount=null;disposeMount(current);
  }
  let pendingPublication=null;
  function publishCurrent() {
    const current=movement.getSnapshot?.()??{};
    const revision=current.viewContext?.viewRevision??current.viewRevision??-1;
    if(pendingPublication?.revision===revision)return pendingPublication.promise;
    const promise=publishCurrentOnce();
    const pending={revision,promise};pendingPublication=pending;
    promise.finally(()=>{if(pendingPublication===pending)pendingPublication=null;}).catch(()=>{});
    return promise;
  }
  async function publishCurrentOnce() {
    if(!publisherRef)return null;
    const movementSnapshot=movement.getSnapshot?.()??{};
    const currentViewRevision=movementSnapshot.viewContext?.viewRevision??movementSnapshot.viewRevision??-1;
    if(Number.isSafeInteger(publisherRef.getSnapshot?.().lastRevision)
      &&publisherRef.getSnapshot().lastRevision>=currentViewRevision)return null;
    const snapshot=runtime.getInsideSnapshot();
    const current=snapshot.current;
    const navigation=current?.navigation??current;
    const objectId=snapshot.objectPath?.at(-1)?.objectId;
    if(!objectId||!current)throw new Error("CANONICAL_RUNTIME_INTERIOR_SNAPSHOT_MISSING");
    const record=resolveRecord(objectId);
    const projection=activeProjection?.objectId===objectId?activeProjection.projection:await project(record,{seal:activeProjection?.seal===true});
    const currentRegionId=artifactMount?.regionId??navigation?.currentNodeId??null;
    const regionData=itemsForRegion(projection,currentRegionId);
    const objectSpace=projection.kind==="object"?projection.projection.objectSpace:{
      schema:"matumbo.object-space-content/1",objectId,
      items:regionData.items.flatMap(item=>{
        const sourceKind=item.metadata?.canonicalKind??item.kind;
        if(sourceKind==="history"||sourceKind==="ownership-history")return [{kind:"history",id:item.id,eventId:item.eventId??item.id,occurredAt:item.occurredAt??"timestamp-not-recorded",label:item.label??item.id}];
        if(sourceKind==="object"||sourceKind==="nested-object-reference") {
          const objectRef=item.objectRef??item.value?.objectId??item.value?.objectRef;
          return objectRef?[{kind:"object",id:item.id,objectRef,label:item.label??item.id}]:[];
        }
        if(sourceKind==="evidence")return [{kind:"evidence",id:item.id,sourceId:item.sourceId??item.id,label:item.label??item.id,summary:item.present===false?"MISSING_SOURCE_VALUE":String(item.value??item.summary??"")}];
        if(sourceKind==="nested-object-index"&&Array.isArray(item.value))return item.value.flatMap((child,index)=>{
          const childId=child?.objectId??child?.objectRef;
          return typeof childId==="string"&&childId?[{kind:"object",id:"nested:"+childId+":"+index,objectRef:childId,label:String(child.label??childId)}]:[];
        });
        if(sourceKind==="deed-index"&&Array.isArray(item.value))return item.value.flatMap((deed,index)=>{
          const deedId=deed?.deedId??deed?.id;
          if(typeof deedId!=="string"||!deedId)return [];
          return [{kind:"history",id:"deed:"+deedId,eventId:deedId,occurredAt:String(deed?.occurredAt??deed?.at??"timestamp-not-recorded"),label:String(deed?.label??"Deed")}];
        });
        if(["deed","transformation-deed"].includes(sourceKind))return [{kind:"history",id:item.id,eventId:item.sourceId??item.id,occurredAt:String(item.value?.occurredAt??item.value?.at??"timestamp-not-recorded"),label:item.label??"Deed"}];
        if(["integrity-commitment","immutable-genesis","settlement-commitment"].includes(sourceKind))return [{kind:"evidence",id:item.id,sourceId:item.sourceId??item.id,label:item.label??sourceKind,summary:item.present===false?"MISSING_SOURCE_VALUE":String(item.value??"")}];
        return [];
      }),
    };
    if(!objectSpace.items.length)throw new Error("OBJECT_SPACE_CANONICAL_DIRECTORY_EMPTY");
    const content=regionData.items.map(item=>({
      contentId:item.id,kind:item.metadata?.canonicalKind??item.kind,label:item.label??item.id,
      value:item.present===false?null:item.value??item.summary??null,
      sourcePath:item.sourcePath??item.metadata?.sourcePath??("ObjectSpace.items."+item.id),
      sourceRevision:item.sourceRevision??projection.projection?.sourceRevision??null,
      ownerObjectId:objectId,present:item.present??true,
    }));
    return publisherRef.publish({
      objectId,regionId:currentRegionId,parentRegionId:navigation?.parentNodeId??null,
      depth:navigation?.navigationDepth??snapshot.depth,navigationTarget:navigation?.currentNode?.navigationTarget??null,content,
    },objectSpace);
  }
  async function rollbackFailedEntry(depthBefore,nested=false,targetObjectId=null) {
    const current=runtime.getInsideSnapshot();
    if((current?.depth??0)>depthBefore) {
      const event=nested?"nested-interior-exited":(depthBefore>0?"nested-interior-exited":"interior-exited");
      const completed=waitForMovement(movement,event).catch(()=>null);
      await runtime.exitInside();
      await completed;
      return;
    }
    // #219 may have started a camera transition before a later adapter throws.
    if(movement.isInsideObject&&movement.interiorObjectId===targetObjectId) {
      const event=nested?"nested-interior-exited":(depthBefore>0?"nested-interior-exited":"interior-exited");
      const completed=waitForMovement(movement,event).catch(()=>null);
      if(nested||depthBefore>0) movement.exitNestedInterior?.();
      else movement.exitInterior?.();
      await completed;
    }
  }
  async function enterSelected(objectId,{seal=false,regionId=null,...options}={}) {
    if(disposed)throw new Error("PRESENTATION_HOST_CLOSED");
    if(artifactMount)throw new Error("PRESENTATION_HOST_ALREADY_INSIDE");
    const record=resolveRecord(objectId);
    if(!record||objectIdOf(record)!==objectId)throw new Error("CANONICAL_OBJECT_NOT_FOUND");
    const projection=await project(record,{seal});
    seal=projection.kind==="seal";
    const initialRegion=itemsForRegion(projection,regionId);
    if(!initialRegion.items.length)throw new Error("EMPTY_OBJECT_INTERIOR");
    // Pre-create all spatial artifacts off-scene before asking #219 to move.
    const artifacts=createInformationArtifacts({THREE,contentItems:initialRegion.items.map(item=>({
      ...item,id:item.id,kind:typedVisualKind(item.kind),
    })),objectId,regionId:initialRegion.region.regionId,
      radius:regionRadius(initialRegion.region.regionId),onInspect});
    let mountAttempted=false,mounted=false,entered=false;
    const depthBefore=runtime.getInsideSnapshot()?.depth??0;
    try {
      const group=artifacts.group;
      mountAttempted=true;sceneAdapter.mount(group);mounted=true;
      artifactMount={group,artifacts,objectId,regionId:initialRegion.region.regionId,projection,seal};
      // #219 performs canonical object geometry mount and owns camera transitions.
      const result=await runtime.enterInside(objectId);
      if(result===false)throw new Error("CANONICAL_RUNTIME_ENTRY_REJECTED");
      entered=true;
      // Attach source-backed artifacts to the exact #219 interior content root,
      // never to a detached duplicate scene or the world origin.
      if(typeof sceneAdapter.reparent==="function")sceneAdapter.reparent(artifacts.group,objectId);
      const targetDisposers=registerArtifactTargets(artifacts);
      artifactMount={group:artifacts.group,artifacts,objectId,regionId:initialRegion.region.regionId,projection,seal,targetDisposers};
      activeProjection={objectId,projection,seal};
      movement.setSelectedObjectId?.(objectId);
      await publishCurrent();
      onState?.({state:"entered",objectId,regionId:initialRegion.region.regionId,snapshot:runtime.getInsideSnapshot()});
      return runtime.getInsideSnapshot();
    } catch(error) {
      // Roll back both scene resources and any movement already started by #219.
      if(entered||(movement.isInsideObject&&movement.interiorObjectId===objectId)) await rollbackFailedEntry(depthBefore,depthBefore>0,objectId);
      if(mounted)cleanupArtifacts();
      else {if(mountAttempted)try{sceneAdapter.unmount(artifacts.group)}catch{} artifacts.dispose();}
      activeProjection=null;
      throw error;
    }
  }
  async function enterNested(objectId,{seal=false,authorizedGate=false,...options}={}) {
    if(!runtime.getInsideSnapshot()?.inside)throw new Error("OBJECT_SPACE_NOT_INSIDE");
    const parentId=runtime.getInsideSnapshot().objectPath?.at(-1)?.objectId;
    const parentRecord=resolveRecord(parentId);
    const parentProjection=activeProjection?.projection;
    const allowedChildren=[
      ...(parentProjection?.projection?.nestedObjects??[]),
      ...(parentProjection?.projection?.resources??[]).filter(item=>item.kind==="nested-object"),
      ...(parentProjection?.regions??[]).flatMap(region=>region.content??[]),
      ...(parentRecord?.relationships??[]).filter(item=>item?.relationType==="contains"||item?.type==="contains"),
      ...(parentRecord?.information?.content??[]),
    ].flatMap(item=>{
      const value=item?.value;
      if(Array.isArray(value))return value.map(entry=>entry?.objectId??entry?.objectRef).filter(Boolean);
      return [item?.objectRef??item?.objectId??value?.objectId??value?.objectRef].filter(Boolean);
    });
    if(!authorizedGate&&!allowedChildren.includes(objectId))throw new Error("NESTED_OBJECT_NOT_REFERENCED_BY_CANONICAL_PARENT");
    const record=resolveRecord(objectId);
    if(!record||objectIdOf(record)!==objectId)throw new Error("NESTED_OBJECT_NOT_FOUND");
    const projection=await project(record,{seal});
    seal=projection.kind==="seal";
    const region=itemsForRegion(projection,options.regionId??null);
    const nextArtifacts=createInformationArtifacts({THREE,contentItems:region.items.map(item=>({...item,id:item.id,kind:typedVisualKind(item.kind)})),objectId,regionId:region.regionId,onInspect});
    // Keep the parent artifacts mounted until child movement completes.
    const childGroup=nextArtifacts.group;
    const parentMount=artifactMount;
    const depthBefore=runtime.getInsideSnapshot()?.depth??0;
    let childMountAttempted=false;
    try {
      childMountAttempted=true;
      sceneAdapter.mount(childGroup);
      // Call #219's public enterInside facade directly. It invokes the same
      // nested camera stack without pre-pushing a second hierarchy breadcrumb.
      const result=await runtime.enterInside(objectId);
      if(result===false)throw new Error("CANONICAL_NESTED_ENTRY_REJECTED");
      if(typeof sceneAdapter.reparent==="function")sceneAdapter.reparent(childGroup,objectId);
      const targetDisposers=registerArtifactTargets(nextArtifacts);
      artifactMount={group:childGroup,artifacts:nextArtifacts,objectId,regionId:region.regionId,parentMount,projection,seal,targetDisposers};
      activeProjection={objectId,projection,seal};
      movement.setSelectedObjectId?.(objectId);
      await publishCurrent();
      onState?.({state:"nested-entered",objectId,snapshot:runtime.getInsideSnapshot()});
      return runtime.getInsideSnapshot();
    } catch(error) {
      await rollbackFailedEntry(depthBefore,true,objectId);
      if(childMountAttempted)try{sceneAdapter.unmount(childGroup)}finally{nextArtifacts.dispose();}
      else nextArtifacts.dispose();
      throw error;
    }
  }
  function openContent(contentId) {
    if(!artifactMount||!activeProjection)throw new Error("OBJECT_SPACE_NOT_INSIDE");
    let item=null;
    if(activeProjection.seal) {
      for(const region of activeProjection.projection.regions??[]) {
        item=region.content.find(entry=>entry.contentId===contentId);
        if(item)break;
      }
    } else {
      const p=activeProjection.projection.projection;
      item=p.evidenceStates.find(entry=>entry.id===contentId)
        ??p.history.find(entry=>entry.id===contentId)
        ??p.nestedObjects.find(entry=>entry.id===contentId)
        ??p.resources.find(entry=>entry.resourceId===contentId);
    }
    if(!item)throw new Error("CANONICAL_INFORMATION_ITEM_NOT_FOUND");
    movement.setSelectedObjectId?.(artifactMount.objectId);
    const result=Object.freeze({objectId:artifactMount.objectId,contentId,content:item,sourcePath:item.sourcePath??null,
      sourceRevision:item.sourceRevision??null,present:item.present??true,kind:item.kind??"record",readOnly:true});
    try{onInspect?.(result)}catch{}
    return result;
  }
  async function selectRegion(regionId) {
    if(!artifactMount||!activeProjection)throw new Error("OBJECT_SPACE_NOT_INSIDE");
    const record=resolveRecord(artifactMount.objectId);
    const region=itemsForRegion(activeProjection.projection,regionId);
    if(!region.items.length)throw new Error("EMPTY_OBJECT_INTERIOR_REGION");
    if(!activeProjection.seal&&typeof runtime.selectRegion==="function") {
      const runtimeRegionId=({information:"identity",nested:"nested-objects"})[regionId]??regionId;
      if(["identity","evidence","history","nested-objects","provenance"].includes(runtimeRegionId)) {
        const selected=await runtime.selectRegion(runtimeRegionId);
        if(selected===false)throw new Error("CANONICAL_RUNTIME_REGION_SELECTION_REJECTED");
      }
    }
    const nextArtifacts=createInformationArtifacts({
      THREE,contentItems:region.items.map(item=>({...item,id:item.id,kind:typedVisualKind(item.kind)})),
      objectId:artifactMount.objectId,regionId:region.region.regionId,
      radius:regionRadius(region.region.regionId),onInspect,
    });
    let attempted=false;
    try {
      attempted=true;sceneAdapter.mount(nextArtifacts.group);
      if(typeof sceneAdapter.reparent==="function")sceneAdapter.reparent(nextArtifacts.group,artifactMount.objectId);
      const targetDisposers=registerArtifactTargets(nextArtifacts);
      const previous=artifactMount;
      artifactMount={group:nextArtifacts.group,artifacts:nextArtifacts,objectId:previous.objectId,
        regionId:region.region.regionId,parentMount:previous.parentMount,projection:previous.projection,
        seal:previous.seal,targetDisposers};
      disposeMount(previous);
      movement.setSelectedObjectId?.(artifactMount.objectId);
      await publishCurrent();
      onState?.({state:"region-selected",objectId:record?.id,regionId});
      return snapshot();
    } catch(error) {
      if(attempted)try{sceneAdapter.unmount(nextArtifacts.group)}catch{}
      nextArtifacts.dispose();throw error;
    }
  }
  async function enterGate(gateId) {
    if(typeof runtime.enterGate!=="function")throw new Error("AUTHENTICATED_INTERIOR_GATE_HANDLER_REQUIRED");
    // The runtime owns prepare/authorize, movement, resource commit and durable
    // history. Presentation must never call the registry's eager enter path.
    const result=await runtime.enterGate(gateId);
    const state=runtime.getInsideSnapshot();
    const objectId=state.objectPath?.at(-1)?.objectId;
    if(!objectId)throw new Error("CANONICAL_GATE_DESTINATION_NOT_COMMITTED");
    let existing=artifactMount;
    while(existing&&existing.objectId!==objectId)existing=existing.parentMount;
    if(existing) {
      while(artifactMount!==existing){const child=artifactMount;artifactMount=child.parentMount;disposeMount(child);}
      activeProjection={objectId,projection:existing.projection,seal:existing.seal};
    } else {
      const record=await resolveRecord(objectId);
      if(!record||objectIdOf(record)!==objectId)throw new Error("CANONICAL_GATE_OBJECT_NOT_FOUND");
      const projection=await project(record),seal=projection.kind==="seal";
      const regionId=state.current?.region?.id??state.current?.currentRegionId??null;
      const region=itemsForRegion(projection,regionId);
      const artifacts=createInformationArtifacts({THREE,contentItems:region.items.map(item=>({...item,id:item.id,kind:typedVisualKind(item.kind)})),
        objectId,regionId:region.region.regionId,onInspect});
      try {
        sceneAdapter.mount(artifacts.group);
        if(typeof sceneAdapter.reparent==="function")sceneAdapter.reparent(artifacts.group,objectId);
        const targetDisposers=registerArtifactTargets(artifacts);
        artifactMount={group:artifacts.group,artifacts,objectId,regionId:region.region.regionId,
          parentMount:artifactMount,projection,seal,targetDisposers};
        activeProjection={objectId,projection,seal};
      } catch(error) {
        try{sceneAdapter.unmount(artifacts.group);}finally{artifacts.dispose();}
        onState?.({state:"gate-presentation-unavailable",objectId,error:String(error?.message??error)});
        throw error;
      }
    }
    movement.setSelectedObjectId?.(objectId,{publishChange:false});
    await publishCurrent();
    return result;
  }
  async function exit() {
    if(!artifactMount)return false;
    const before=runtime.getInsideSnapshot();
    const event=before.depth>1?"nested-interior-exited":"interior-exited";
    const completed=waitForMovement(movement,event);
    const started=await runtime.exitInside();
    if(!started){completed.catch(()=>{});return false;}
    await completed;
    const child=artifactMount;
    artifactMount=child.parentMount??null;
    disposeMount(child);
    movement.setSelectedObjectId?.(artifactMount?.objectId??null);
    activeProjection=artifactMount?{objectId:artifactMount.objectId,projection:artifactMount.projection,seal:artifactMount.seal}:null;
    await publishCurrent().catch(()=>null);
    onState?.({state:"exited",snapshot:runtime.getInsideSnapshot()});
    return true;
  }
  function snapshot(){return Object.freeze({runtime:runtime.getInsideSnapshot(),mountedObjectId:artifactMount?.objectId??null,regionId:artifactMount?.regionId??null,endpointIds:Object.freeze(endpoints.map(x=>x.id))});}
  const unsubscribeMovement=movement.subscribe("view",()=> {
    // Defer until #219 has committed its matching hierarchy/stack transition.
    // This prevents a start-event snapshot from publishing the parent while a
    // nested entry is still synchronously constructing the child frame.
    queueMicrotask(()=>{
      if(artifactMount&&publisherRef)publishCurrent().catch(error=>onState?.({state:"endpoint-update-failed",error:String(error?.message??error)}));
    });
  });
  async function destroy({exitRuntime=true}={}){
    if(disposed)return;
    if(!exitRuntime){while(artifactMount){const child=artifactMount;artifactMount=child.parentMount??null;disposeMount(child);}}
    while(artifactMount){
      const ok=await exit();
      if(!ok)throw new Error("OBJECT_SPACE_EXIT_REQUIRED_BEFORE_HOST_DESTROY");
    }
    unsubscribeMovement?.();disposed=true;activeProjection=null;
  }
  return Object.freeze({enterSelected,enterNested,selectRegion,enterGate,openContent,exit,publishCurrent,snapshot,destroy});
}
