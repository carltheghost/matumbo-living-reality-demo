/**
 * Browser bootstrap hook for the converged #219 runtime.
 * #219 dispatches matumbo:object-space-runtime-ready after publishing the
 * canonical runtime, movement controller and canonical record resolver.
 */
import {createObjectSpacePresentationHost} from "./object-space-presentation-host.js";
import {
  createGoogleCastSenderAdapter,createPresentationApiSenderAdapter,createQrRelayEndpointAdapter,createXrObserverAdapter,
  mountOneTapPresentationControl,
} from "./platform-endpoint-adapters.js";
import {createMultiEndpointObjectSpacePublisher} from "./object-space-presentation.js";

export function installObjectSpacePresentationBootstrap({
  globalRoot=globalThis.window,THREE,scene,onStatus=()=>{},onInspect=null,
}={}) {
  if(!globalRoot?.addEventListener||!scene||!THREE)throw new TypeError("Browser world bootstrap dependencies required");
  let host=null,hostRuntime=null,disposed=false,castControl=null;
  const priorDescriptor=Object.getOwnPropertyDescriptor(globalRoot,"__TUMBO_OBJECT_SPACE__");
  let runtimeValue=globalRoot.__TUMBO_OBJECT_SPACE__??null;
  const dispatchRuntimeReady=runtime=>{
    const projection=globalRoot.__SIMFABRIC_PROJECTION__??{};
    const records=globalRoot.__TUMBO_CANONICAL_OBJECT_RECORDS__??[
      ...(projection.entities??[]),...(projection.evidence??[]),...(projection.capabilities??[]),
    ].filter(record=>typeof record?.id==="string");
    const recordId=record=>record?.identity?.objectId??record?.objectId??record?.id;
    const recordMap=new Map(records.map(record=>[recordId(record),record]));
    queueMicrotask(()=>globalRoot.dispatchEvent(new CustomEvent("matumbo:object-space-runtime-ready",{detail:{
      runtime,movement:globalRoot.__TUMBO_WORLD_MOVEMENT__,
      resolveRecord:id=>(globalRoot.__TUMBO_CANONICAL_OBJECT_RECORDS__??records).find(record=>recordId(record)===id)??null,
      resolveChildren:parentId=>(globalRoot.__TUMBO_CANONICAL_OBJECT_RECORDS__??records).filter(record=>(record.parentObjectId??record.identity?.parentObjectId)===parentId),
      resolveSealSnapshot:globalRoot.__TUMBO_ORIGINAL_SEAL_SNAPSHOT__??null,
      publisher:globalRoot.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__??null,
      endpointAdapters:globalRoot.__MATUMBO_PRESENTATION_ENDPOINTS__??[],
      gateRegistry:globalRoot.__MATUMBO_INTERIOR_GATE_REGISTRY__??null,
      getSessionContext:globalRoot.__MATUMBO_GET_SESSION_CONTEXT__??null,
      getViewContext:globalRoot.__MATUMBO_GET_VIEW_CONTEXT__??(()=>globalRoot.__TUMBO_WORLD_MOVEMENT__?.getSnapshot?.()?.viewContext),
      getObjectIndex:()=>({worldVersion:globalRoot.__TUMBO_WORLD_MOVEMENT__?.getSnapshot?.()?.worldVersion,
        objectIds:new Set((globalRoot.__TUMBO_CANONICAL_OBJECT_RECORDS__??records).map(recordId))}),
    }})));
  };
  // #219 assigns this global only after constructing its canonical runtime.
  // Intercept that exact bootstrap publication and attach the Stage 3 host.
  Object.defineProperty(globalRoot,"__TUMBO_OBJECT_SPACE__",{
    configurable:true,enumerable:true,get:()=>runtimeValue,
    set:value=>{runtimeValue=value;if(value)dispatchRuntimeReady(value);},
  });
  if(runtimeValue)dispatchRuntimeReady(runtimeValue);
  const mountEvent=async event=>{
    if(disposed)return;
    const detail=event?.detail??{};
    try {
      const runtime=detail.runtime??globalRoot.__TUMBO_OBJECT_SPACE__;
      const movement=detail.movement??globalRoot.__TUMBO_WORLD_MOVEMENT__;
      const canonicalRecords=()=>globalRoot.__TUMBO_CANONICAL_OBJECT_RECORDS__??[];
      const recordId=record=>record?.identity?.objectId??record?.objectId??record?.id;
      const resolveRecord=detail.resolveRecord??(id=>canonicalRecords().find(record=>recordId(record)===id)??null);
      const resolveChildren=detail.resolveChildren??(id=>canonicalRecords().filter(record=>(record.parentObjectId??record.identity?.parentObjectId)===id));
      if(host&&runtime===hostRuntime)return;
      if(host){await host.destroy();castControl?.destroy?.();castControl=null;}
      if(typeof resolveRecord!=="function")throw new Error("CANONICAL_OBJECT_RECORD_RESOLVER_NOT_EXPOSED_BY_RUNTIME_BOOTSTRAP");
      const staging=new THREE.Group();
      const findContentRoot=objectId=>{
        let found=null;
        scene.traverse?.(node=>{
          if(node?.userData?.objectInterior===true&&node.userData.canonicalObjectId===objectId){
            found=node.children?.find(child=>child?.userData?.interiorContent===true)??null;
          }
        });
        return found;
      };
      const sceneAdapter=detail.sceneAdapter??{
        mount:group=>staging.add(group),
        reparent:(group,objectId)=>{
          const target=findContentRoot(objectId);
          if(!target)throw new Error("CANONICAL_INTERIOR_CONTENT_ROOT_NOT_MOUNTED");
          target.add(group);
        },
        unmount:group=>group.parent?.remove(group),
        registerTarget:target=>globalRoot.__TUMBO_REGISTER_INTERIOR_CONTENT_TARGET__?.(target),
      };
      const endpoints=[...(detail.endpointAdapters??globalRoot.__MATUMBO_PRESENTATION_ENDPOINTS__??[])];
      const castAppId=detail.castApplicationId??globalRoot.__MATUMBO_CAST_APPLICATION_ID__;
      let presentationUrl=detail.presentationReceiverUrl??globalRoot.__MATUMBO_PRESENTATION_RECEIVER_URL__??null;
      if(presentationUrl==null&&typeof globalRoot.PresentationRequest==="function"&&globalRoot.location?.href) {
        const automaticReceiverUrl=new URL("./presentation-receiver.html",globalRoot.location.href);
        // HTTP preview can expose PresentationRequest without a usable HTTPS
        // receiver. Optional discovery must not disable the canonical host.
        if(automaticReceiverUrl.protocol==="https:")presentationUrl=automaticReceiverUrl.href;
      }
      const qrClient=detail.qrRelayClient??globalRoot.__MATUMBO_QR_RELAY_CLIENT__;
      if(castAppId&&!endpoints.some(x=>x.id==="cast-receiver"))endpoints.push(createGoogleCastSenderAdapter({applicationId:castAppId,castRoot:globalRoot.cast}));
      if(presentationUrl&&typeof globalRoot.PresentationRequest==="function"&&!endpoints.some(x=>x.id==="presentation-projector"))endpoints.push(createPresentationApiSenderAdapter({url:presentationUrl,PresentationRequestRoot:globalRoot.PresentationRequest}));
      if(qrClient&&!endpoints.some(x=>x.id==="qr-browser-receiver"))endpoints.push(createQrRelayEndpointAdapter({relayClient:qrClient}));
      const immersiveSession=detail.immersiveSession??globalRoot.__TUMBO_IMMERSIVE_SESSION__;
      const applyXrSnapshot=detail.applyXrSnapshot??globalRoot.__TUMBO_APPLY_XR_PRESENTATION_SNAPSHOT__;
      const existingXrObserver=globalRoot.__TUMBO_XR_PRESENTATION_OBSERVER__;
      if(existingXrObserver&&!endpoints.some(x=>x.id===existingXrObserver.id))endpoints.push(existingXrObserver);
      if(immersiveSession&&typeof applyXrSnapshot==="function"&&!endpoints.some(x=>x.id==="local-xr-observer")) {
        endpoints.push(createXrObserverAdapter({immersiveSession,applySnapshot:applyXrSnapshot}));
      }
      const publisher=detail.publisher??globalRoot.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__??(detail.getViewContext&&detail.getObjectIndex&&endpoints.length
        ?createMultiEndpointObjectSpacePublisher({getViewContext:detail.getViewContext,getObjectIndex:detail.getObjectIndex,endpoints})
        :null);
      if(publisher&&!globalRoot.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__)globalRoot.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__=publisher;
      host=createObjectSpacePresentationHost({
        runtime,movement,THREE,resolveRecord,resolveChildren,
        resolveSealSnapshot:detail.resolveSealSnapshot,sceneAdapter,
        publisher,endpointAdapters:endpoints,
        gateRegistry:detail.gateRegistry??globalRoot.__MATUMBO_INTERIOR_GATE_REGISTRY__,
        getSessionContext:detail.getSessionContext??globalRoot.__MATUMBO_GET_SESSION_CONTEXT__,
        onInspect,onState:detail.onState,
      });
      hostRuntime=runtime;
      globalRoot.__TUMBO_OBJECT_SPACE_PRESENTATION__=host;
      if(publisher&&endpoints.some(x=>x.id==="cast-receiver"||x.id==="presentation-projector"||x.id==="qr-browser-receiver")) {
        const container=globalRoot.document?.querySelector?.("#hud")??globalRoot.document?.body;
        castControl=mountOneTapPresentationControl({
          container,
          castAdapter:endpoints.find(x=>x.id==="cast-receiver"),
          presentationAdapter:endpoints.find(x=>x.id==="presentation-projector"),
          qrAdapter:endpoints.find(x=>x.id==="qr-browser-receiver"),
          onConnected:()=>host.snapshot().runtime.inside?host.publishCurrent():null,
          onStatus:detail.onEndpointStatus,
        });
      }
      globalRoot.__TUMBO_OPEN_OBJECT_INFORMATION__=(objectId,options)=>host.enterSelected(objectId,options);
      globalRoot.__TUMBO_ENTER_NESTED_INFORMATION__=(objectId,options)=>host.enterNested(objectId,options);
      globalRoot.__TUMBO_INSPECT_INFORMATION__=contentId=>host.openContent(contentId);
      globalRoot.__TUMBO_SELECT_INFORMATION_REGION__=regionId=>host.selectRegion(regionId);
      globalRoot.__TUMBO_EXIT_INFORMATION__=()=>host.exit();
      globalRoot.dispatchEvent(new CustomEvent("matumbo:object-space-presentation-ready",{detail:{host}}));
      onStatus({state:"ready",runtime:"object-space-runtime",movement:"world-movement"});
    } catch(error) {
      castControl?.destroy?.();castControl=null;
      globalRoot.__TUMBO_OBJECT_SPACE_PRESENTATION__=null;
      globalRoot.__TUMBO_OPEN_OBJECT_INFORMATION__=null;
      globalRoot.__TUMBO_ENTER_NESTED_INFORMATION__=null;
      globalRoot.__TUMBO_INSPECT_INFORMATION__=null;
      globalRoot.__TUMBO_SELECT_INFORMATION_REGION__=null;
      globalRoot.__TUMBO_EXIT_INFORMATION__=null;
      onStatus({state:"unavailable",reason:String(error?.message??error)});
    }
  };
  globalRoot.addEventListener("matumbo:object-space-runtime-ready",mountEvent);
  return Object.freeze({
    async destroy(options={}){
      if(disposed)return;disposed=true;
      globalRoot.removeEventListener("matumbo:object-space-runtime-ready",mountEvent);
      castControl?.destroy?.();castControl=null;
      await host?.destroy?.(options);host=null;hostRuntime=null;
      globalRoot.__TUMBO_OBJECT_SPACE_PRESENTATION__=null;
      globalRoot.__TUMBO_OPEN_OBJECT_INFORMATION__=null;
      globalRoot.__TUMBO_ENTER_NESTED_INFORMATION__=null;
      globalRoot.__TUMBO_INSPECT_INFORMATION__=null;
      globalRoot.__TUMBO_EXIT_INFORMATION__=null;
      if(priorDescriptor)Object.defineProperty(globalRoot,"__TUMBO_OBJECT_SPACE__",priorDescriptor);
      else delete globalRoot.__TUMBO_OBJECT_SPACE__;
    },
    get host(){return host;},
  });
}
