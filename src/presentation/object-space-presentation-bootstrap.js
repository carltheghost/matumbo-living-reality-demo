/**
 * Browser bootstrap hook for the converged #219 runtime.
 * #219 dispatches matumbo:object-space-runtime-ready after publishing the
 * canonical runtime, movement controller and canonical record resolver.
 */
import {createObjectSpacePresentationHost} from "./object-space-presentation-host.js";
import {
  createGoogleCastSenderAdapter,createPresentationApiSenderAdapter,createQrRelayEndpointAdapter,createXrObserverAdapter,
  createMultiEndpointObjectSpacePublisher,mountOneTapPresentationControl,
} from "./platform-endpoint-adapters.js";

export function installObjectSpacePresentationBootstrap({
  globalRoot=globalThis.window,THREE,scene,onStatus=()=>{},onInspect=null,
}={}) {
  if(!globalRoot?.addEventListener||!scene||!THREE)throw new TypeError("Browser world bootstrap dependencies required");
  let host=null,disposed=false,castControl=null;
  const priorDescriptor=Object.getOwnPropertyDescriptor(globalRoot,"__TUMBO_OBJECT_SPACE__");
  let runtimeValue=globalRoot.__TUMBO_OBJECT_SPACE__??null;
  const dispatchRuntimeReady=runtime=>{
    const projection=globalRoot.__SIMFABRIC_PROJECTION__??{};
    const records=globalRoot.__TUMBO_CANONICAL_OBJECT_RECORDS__??[
      ...(projection.entities??[]),...(projection.evidence??[]),...(projection.capabilities??[]),
    ].filter(record=>typeof record?.id==="string");
    const recordMap=new Map(records.map(record=>[record.id,record]));
    queueMicrotask(()=>globalRoot.dispatchEvent(new CustomEvent("matumbo:object-space-runtime-ready",{detail:{
      runtime,movement:globalRoot.__TUMBO_WORLD_MOVEMENT__,
      resolveRecord:id=>recordMap.get(id)??null,
      resolveChildren:parentId=>records.filter(record=>record.parentObjectId===parentId),
      resolveSealSnapshot:globalRoot.__TUMBO_ORIGINAL_SEAL_SNAPSHOT__??null,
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
      if(host)await host.destroy();
      const runtime=detail.runtime??globalRoot.__TUMBO_OBJECT_SPACE__;
      const movement=detail.movement??globalRoot.__TUMBO_WORLD_MOVEMENT__;
      const resolveRecord=detail.resolveRecord;
      const resolveChildren=detail.resolveChildren??(()=>[]);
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
      const endpoints=[...(detail.endpointAdapters??[])];
      const castAppId=detail.castApplicationId??globalRoot.__MATUMBO_CAST_APPLICATION_ID__;
      const presentationUrl=detail.presentationReceiverUrl??globalRoot.__MATUMBO_PRESENTATION_RECEIVER_URL__
        ??(typeof globalRoot.PresentationRequest==="function"&&globalRoot.location?.href
          ?new URL("./presentation-receiver.html",globalRoot.location.href).href:null);
      const qrClient=detail.qrRelayClient??globalRoot.__MATUMBO_QR_RELAY_CLIENT__;
      if(castAppId&&!endpoints.some(x=>x.id==="cast-receiver"))endpoints.push(createGoogleCastSenderAdapter({applicationId:castAppId,castRoot:globalRoot.cast}));
      if(presentationUrl&&typeof globalRoot.PresentationRequest==="function"&&!endpoints.some(x=>x.id==="presentation-projector"))endpoints.push(createPresentationApiSenderAdapter({url:presentationUrl,PresentationRequestRoot:globalRoot.PresentationRequest}));
      if(qrClient&&!endpoints.some(x=>x.id==="qr-browser-receiver"))endpoints.push(createQrRelayEndpointAdapter({relayClient:qrClient}));
      const immersiveSession=detail.immersiveSession??globalRoot.__TUMBO_IMMERSIVE_SESSION__;
      const applyXrSnapshot=detail.applyXrSnapshot??globalRoot.__TUMBO_APPLY_XR_PRESENTATION_SNAPSHOT__;
      if(immersiveSession&&typeof applyXrSnapshot==="function"&&!endpoints.some(x=>x.id==="local-xr-observer")) {
        endpoints.push(createXrObserverAdapter({immersiveSession,applySnapshot:applyXrSnapshot}));
      }
      const publisher=detail.publisher??(detail.getViewContext&&detail.getObjectIndex&&endpoints.length
        ?createMultiEndpointObjectSpacePublisher({getViewContext:detail.getViewContext,getObjectIndex:detail.getObjectIndex,endpoints})
        :null);
      host=createObjectSpacePresentationHost({
        runtime,movement,THREE,resolveRecord,resolveChildren,
        resolveSealSnapshot:detail.resolveSealSnapshot,sceneAdapter,
        publisher,endpointAdapters:endpoints,
        gateRegistry:detail.gateRegistry,getSessionContext:detail.getSessionContext,
        onInspect,onState:detail.onState,
      });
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
    async destroy(){
      if(disposed)return;disposed=true;
      globalRoot.removeEventListener("matumbo:object-space-runtime-ready",mountEvent);
      castControl?.destroy?.();castControl=null;
      await host?.destroy?.();host=null;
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
