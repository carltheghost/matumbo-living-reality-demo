/**
 * Production host seam for #219 ObjectSpaceRuntime.
 *
 * This module does not own movement, hierarchy, breadcrumbs or camera state.
 * It validates canonical content, prepares artifacts before entry, delegates
 * entry/nested/exit to #219, and publishes the runtime's actual current path.
 */
import {projectObjectInformation,projectOriginalSealRegions,projectObjectInformationRegion,normalizeObjectSpacePresentationContent,objectSpacePresentationKind as typedVisualKind} from "../render/object-space-information.js";
import {createInformationArtifacts} from "../render/object-space-artifacts.js";
import {assertUnprotectedObjectSpaceProjection} from "../render/protected-objectspace-inspection.js";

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
function runtimeRegionIdFor(record,regionId) {
  if(regionId==null)return null;
  const objectOne=record?.schema==="matumbo.living-object"&&record?.version==="3.1";
  if(regionId==="object:information")return objectOne?"object:identity":"information";
  return ({information:"object:identity",identity:"object:identity",evidence:"object:evidence",history:"object:history",
    nested:objectOne?"object:contents":"object:nested-objects",
    "nested-objects":objectOne?"object:contents":"object:nested-objects",
    provenance:objectOne?"object:integrity":"object:provenance",operations:objectOne?"object:contents":"object:operations"})[regionId]??regionId;
}
function runtimeRegionOf(snapshot) {
  return snapshot?.current?.region?.id??snapshot?.current?.currentRegionId??snapshot?.current?.navigation?.currentNodeId??null;
}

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
  let artifactMount=null,activeProjection=null,disposed=false,transactionDepth=0;
  const publisherRef=publisher;
  const endpoints=[...endpointAdapters];
  async function project(record,{seal=false}={}) {
    assertUnprotectedObjectSpaceProjection(record);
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
    return projectObjectInformationRegion(projection.projection,regionId);
  }

  function regionRadius(regionId) {
    return ({
      "seal:ring:outer":1.65,
      "seal:ring:inner":1.2,
      "seal:chamber":0.78,
      "seal:core":0.38,
    })[regionId]??1.4;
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
  let pendingPublication=null,publicationRequested=false;
  function publishCurrent() {
    publicationRequested=true;
    if(pendingPublication)return pendingPublication;
    // A slow display needs the newest accepted view, not a queue of obsolete
    // camera poses. The host still owns all ordered navigation transactions.
    const promise=(async()=>{
      let result=null;
      while(publicationRequested&&!disposed){publicationRequested=false;result=await publishCurrentOnce();}
      return result;
    })();
    pendingPublication=promise;
    promise.finally(()=>{if(pendingPublication===promise)pendingPublication=null;}).catch(()=>{});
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
    // Back to the exterior is a canonical view change too. Otherwise the
    // display keeps showing the interior that the phone has already left.
    if(!current&&!snapshot.objectPath?.length)return publisherRef.clear();
    const navigation=current?.navigation??current;
    const objectId=snapshot.objectPath?.at(-1)?.objectId;
    if(!objectId||!current)throw new Error("CANONICAL_RUNTIME_INTERIOR_SNAPSHOT_MISSING");
    const record=resolveRecord(objectId);
    assertUnprotectedObjectSpaceProjection(record);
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
    const content=normalizeObjectSpacePresentationContent(regionData.items,{objectId,
      sourceRevision:projection.projection?.sourceRevision??null});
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
    transactionDepth++;
    try {
      const group=artifacts.group;
      mountAttempted=true;sceneAdapter.mount(group);mounted=true;
      artifactMount={group,artifacts,objectId,regionId:initialRegion.region.regionId,projection,seal};
      // #219 performs canonical object geometry mount and owns camera transitions.
      const result=await runtime.enterInside(objectId,runtimeRegionIdFor(record,regionId));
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
    } finally {transactionDepth--;}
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
    if(!region.items.length)throw new Error("EMPTY_OBJECT_INTERIOR_REGION");
    const nextArtifacts=createInformationArtifacts({THREE,contentItems:region.items.map(item=>({...item,id:item.id,kind:typedVisualKind(item.kind)})),objectId,regionId:region.region.regionId,radius:regionRadius(region.region.regionId),onInspect});
    // Keep the parent artifacts mounted until child movement completes.
    const childGroup=nextArtifacts.group;
    const parentMount=artifactMount,priorActiveProjection=activeProjection;
    const depthBefore=runtime.getInsideSnapshot()?.depth??0;
    const childMount={group:childGroup,artifacts:nextArtifacts,objectId,regionId:region.region.regionId,
      parentMount,projection,seal,targetDisposers:[]};
    transactionDepth++;
    try {
      sceneAdapter.mount(childGroup);
      // Call #219's public enterInside facade directly. It invokes the same
      // nested camera stack without pre-pushing a second hierarchy breadcrumb.
      const result=await runtime.enterInside(objectId,runtimeRegionIdFor(record,options.regionId??null));
      if(result===false)throw new Error("CANONICAL_NESTED_ENTRY_REJECTED");
      if(typeof sceneAdapter.reparent==="function")sceneAdapter.reparent(childGroup,objectId);
      childMount.targetDisposers=registerArtifactTargets(nextArtifacts);
      artifactMount=childMount;
      activeProjection={objectId,projection,seal};
      movement.setSelectedObjectId?.(objectId);
      await publishCurrent();
      onState?.({state:"nested-entered",objectId,snapshot:runtime.getInsideSnapshot()});
      return runtime.getInsideSnapshot();
    } catch(error) {
      try {await rollbackFailedEntry(depthBefore,true,objectId);}
      catch(rollbackError){error.rollbackError=String(rollbackError?.message??rollbackError);}
      finally {
        artifactMount=parentMount;activeProjection=priorActiveProjection;
        disposeMount(childMount);
        movement.setSelectedObjectId?.(parentId,{publishChange:false});
      }
      throw error;
    } finally {transactionDepth--;}
  }
  function openContent(contentId) {
    if(!artifactMount||!activeProjection)throw new Error("OBJECT_SPACE_NOT_INSIDE");
    assertUnprotectedObjectSpaceProjection(resolveRecord(artifactMount.objectId));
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
    const previous=artifactMount,previousProjection=activeProjection;
    const previousRuntimeRegion=runtimeRegionOf(runtime.getInsideSnapshot());
    const record=resolveRecord(previous.objectId);
    const region=itemsForRegion(previousProjection.projection,regionId);
    if(!region.items.length)throw new Error("EMPTY_OBJECT_INTERIOR_REGION");
    const nextArtifacts=createInformationArtifacts({
      THREE,contentItems:region.items.map(item=>({...item,id:item.id,kind:typedVisualKind(item.kind)})),
      objectId:previous.objectId,regionId:region.region.regionId,
      radius:regionRadius(region.region.regionId),onInspect,
    });
    const nextMount={group:nextArtifacts.group,artifacts:nextArtifacts,objectId:previous.objectId,
      regionId:region.region.regionId,parentMount:previous.parentMount,projection:previous.projection,
      seal:previous.seal,targetDisposers:[]};
    let runtimeChanged=false;
    transactionDepth++;
    try {
      const runtimeRegionId=runtimeRegionIdFor(record,regionId);
      if(runtimeRegionId!==null) {
        if(typeof runtime.selectRegion!=="function")throw new Error("CANONICAL_RUNTIME_REGION_SELECTION_REQUIRED");
        const selected=await runtime.selectRegion(runtimeRegionId);
        if(selected===false)throw new Error("CANONICAL_RUNTIME_REGION_SELECTION_REJECTED");
        runtimeChanged=true;
      }
      sceneAdapter.mount(nextArtifacts.group);
      if(typeof sceneAdapter.reparent==="function")sceneAdapter.reparent(nextArtifacts.group,previous.objectId);
      nextMount.targetDisposers=registerArtifactTargets(nextArtifacts);
      artifactMount=nextMount;
      movement.setSelectedObjectId?.(previous.objectId);
      await publishCurrent();
      disposeMount(previous);
      onState?.({state:"region-selected",objectId:record?.id,regionId});
      return snapshot();
    } catch(error) {
      artifactMount=previous;activeProjection=previousProjection;
      try {
        if(runtimeChanged&&previousRuntimeRegion!==null)await runtime.selectRegion(previousRuntimeRegion);
      } catch(rollbackError){error.rollbackError=String(rollbackError?.message??rollbackError);}
      finally {
        disposeMount(nextMount);
        movement.setSelectedObjectId?.(previous.objectId,{publishChange:false});
      }
      throw error;
    } finally {transactionDepth--;}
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
    transactionDepth++;
    try {
    const before=runtime.getInsideSnapshot();
    const event=before.depth>1?"nested-interior-exited":"interior-exited";
    const completed=waitForMovement(movement,event);
    const started=await runtime.exitInside();
    if(!started){completed.catch(()=>{});return false;}
    await completed;
    const child=artifactMount;
    artifactMount=child.parentMount??null;
    disposeMount(child);
    // The runtime restores its parent/exterior selection with its camera pose.
    activeProjection=artifactMount?{objectId:artifactMount.objectId,projection:artifactMount.projection,seal:artifactMount.seal}:null;
    await publishCurrent().catch(()=>null);
    onState?.({state:"exited",snapshot:runtime.getInsideSnapshot()});
    return true;
    } finally {transactionDepth--;}
  }
  function snapshot(){return Object.freeze({runtime:runtime.getInsideSnapshot(),mountedObjectId:artifactMount?.objectId??null,regionId:artifactMount?.regionId??null,endpointIds:Object.freeze(endpoints.map(x=>x.id))});}
  const unsubscribeMovement=movement.subscribe("view",()=> {
    // Defer until #219 has committed its matching hierarchy/stack transition.
    // This prevents a start-event snapshot from publishing the parent while a
    // nested entry is still synchronously constructing the child frame.
    queueMicrotask(()=>{
      if(transactionDepth===0&&publisherRef&&(artifactMount||(publisherRef.getSnapshot?.().lastRevision??-1)>=0))publishCurrent().catch(error=>onState?.({state:"endpoint-update-failed",error:String(error?.message??error)}));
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
