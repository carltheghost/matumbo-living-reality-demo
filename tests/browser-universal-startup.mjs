// This function is serialized by Playwright into the page. Keep its dependencies
// inside the function so the same completion observation is testable in Node.
export async function observeUniversalStartup({timeoutMs,scope=globalThis}){
  const bridge=scope.__TUMBO_UNIVERSAL_OBJECTS__;
  let sync={status:'unavailable'};
  if(bridge?.sync&&Number.isFinite(timeoutMs)&&timeoutMs>0){
    let timer;
    try{
      sync=await Promise.race([
        Promise.resolve().then(()=>bridge.sync()).then(
          value=>({status:'completed',value}),
          error=>({status:'error',message:String(error?.message??error)}),
        ),
        new Promise(resolve=>{timer=setTimeout(()=>resolve({status:'timeout'}),timeoutMs);}),
      ]);
    }finally{clearTimeout(timer);}
  }
  // Capture in the completion microtask, before another automatic sync timer.
  // A replaced bridge cannot borrow the preceding bridge's success receipt.
  const current=scope.__TUMBO_UNIVERSAL_OBJECTS__;
  return {
    runtime:scope.__MATUMBO_RUNTIME__?.getState?.()??null,
    hasAssembly:Boolean(scope.__TUMBO_REALITY_ASSEMBLY__),
    assemblyActive:Boolean(scope.__TUMBO_REALITY_ASSEMBLY__?.active),
    hasUniversal:Boolean(current),
    universal:current?.getSnapshot?.()??null,
    runtimeBanner:scope.document?.getElementById('runtime-status-message')?.textContent??null,
    sync,
    sameBridge:Boolean(bridge&&bridge===current),
  };
}
