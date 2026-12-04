/**
 * Browser bootstrap hook for the converged #219 runtime.
 * #219 dispatches matumbo:object-space-runtime-ready after publishing the
 * canonical runtime, movement controller and canonical record resolver.
 */
import {createObjectSpacePresentationHost} from "./object-space-presentation-host.js";

export function installObjectSpacePresentationBootstrap({
  globalRoot=globalThis.window,THREE,scene,onStatus=()=>{},onInspect=null,
}={}) {
  if(!globalRoot?.addEventListener||!scene||!THREE)throw new TypeError("Browser world bootstrap dependencies required");
  let host=null,disposed=false;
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
      const sceneAdapter=detail.sceneAdapter??{
        mount:group=>scene.add(group),
        unmount:group=>scene.remove(group),
      };
      host=createObjectSpacePresentationHost({
        runtime,movement,THREE,resolveRecord,resolveChildren,
        resolveSealSnapshot:detail.resolveSealSnapshot,sceneAdapter,
        publisher:detail.publisher??null,endpointAdapters:detail.endpointAdapters??[],
        onInspect,onState:detail.onState,
      });
      globalRoot.__TUMBO_OBJECT_SPACE_PRESENTATION__=host;
      globalRoot.dispatchEvent(new CustomEvent("matumbo:object-space-presentation-ready",{detail:{host}}));
      onStatus({state:"ready",runtime:"object-space-runtime",movement:"world-movement"});
    } catch(error) {
      globalRoot.__TUMBO_OBJECT_SPACE_PRESENTATION__=null;
      onStatus({state:"unavailable",reason:String(error?.message??error)});
    }
  };
  globalRoot.addEventListener("matumbo:object-space-runtime-ready",mountEvent);
  return Object.freeze({
    async destroy(){
      if(disposed)return;disposed=true;
      globalRoot.removeEventListener("matumbo:object-space-runtime-ready",mountEvent);
      await host?.destroy?.();host=null;
      globalRoot.__TUMBO_OBJECT_SPACE_PRESENTATION__=null;
    },
    get host(){return host;},
  });
}
