/** Same-origin projection of the PC-local authority. No private browser cache. */
export function musicSpaceDiagnosticSnapshot(state={}) {
  const statuses=['disconnected','connecting','ready','locked','error','unavailable'];
  const role=state.session?.role;
  const revision=value=>Number.isSafeInteger(value)&&value>=0?value:null;
  // Diagnostics cross the object boundary into world snapshots. Admit only
  // status metadata; Studio text, grant records, signed relics and errors stay
  // inside the authorized client and its owning view.
  return Object.freeze({
    status:statuses.includes(state.status)?state.status:'unavailable',
    role:role==='owner'||role==='listener'?role:null,
    revision:revision(state.space?.revision),
    policyEpoch:revision(state.space?.policyEpoch),
    pending:state.pending===true,
    hasError:Boolean(state.error),
    hasRelic:Boolean(state.space?.relic),
  });
}

export function createMusicSpaceClient({identity,fetchFn=globalThis.fetch,location=globalThis.location,history=globalThis.history,randomId=()=>globalThis.crypto.randomUUID()}={}) {
  let state={status:'disconnected',session:null,crypto:null,space:null,error:null,pending:false,lastReceipt:null};
  let pending=null,connecting=null,inflightCommand=null,destroyed=false,readGeneration=0,authGeneration=0;
  const listeners=new Set();
  const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
  const snapshot=()=>freeze(JSON.parse(JSON.stringify(state)));
  function publish(patch){if(destroyed)return;state={...state,...patch};for(const listener of listeners){try{listener(snapshot());}catch{}}}
  async function request(path,body) {
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    try {
      const response=await fetchFn('/api/music/spaces'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal,
        headers:body===undefined?{}:{'Content-Type':'application/json','X-MaTumbo-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
      let data;try{data=await response.json();}catch{throw Error('The local Music service did not return a valid response.');}
      if(!response.ok){const error=Error(data.error?.message??(typeof data.error==='string'?data.error:null)??data.message??'The local Music request was rejected.');error.status=response.status;error.code=data.error?.code??data.code;throw error;}
      return data;
    } finally {clearTimeout(timer);}
  }
  function setSession(info){
    const key=session=>session?session.role+':'+(session.objectId??identity.objectId):null;
    if(key(state.session)!==key(info.session))authGeneration++;
    publish({session:info.session,crypto:info.cryptography,space:null,error:null,pending:Boolean(pending),...(info.session?{}:{lastReceipt:null})});
  }
  function failed(error){if([401,403].includes(error.status)){++readGeneration;setSession({session:null,cryptography:state.crypto});publish({status:'locked',error:error.message});}else publish({error:error.message,status:state.session?'error':'unavailable'});}
  async function refresh({fromConnect=false}={}) {
    if(connecting&&!fromConnect)return connecting;
    const generation=++readGeneration;
    publish({status:'connecting',space:null,error:null});
    try {
      const info=await request('/session');
      if(generation!==readGeneration||destroyed)return snapshot();
      setSession(info);
      if(!info.session){publish({status:'locked',space:null});return snapshot();}
      const objectId=info.session.role==='owner'?identity.objectId:info.session.objectId;
      const space=await request('/'+encodeURIComponent(objectId));
      if(generation!==readGeneration||destroyed)return snapshot();
      publish({status:'ready',space,error:null});return snapshot();
    } catch(error){if(generation!==readGeneration||destroyed)return snapshot();failed(error);throw error;}
  }
  async function connect({ticket}={}) {
    if(inflightCommand)throw Error('Wait for the current command before reconnecting.');
    // Consume a fresh launcher link even while an earlier connection is pending.
    // Serialize claims (cookies are shared) and invalidate the old private read.
    if(!ticket&&location?.hash?.startsWith('#music-ticket=')){
      ticket=new URLSearchParams(location.hash.slice(1)).get('music-ticket');
      history?.replaceState?.(history.state,'',location.pathname+location.search);
    }
    if(connecting){
      if(!ticket)return connecting;
      const previous=connecting;
      ++readGeneration;setSession({session:null,cryptography:state.crypto});publish({status:'connecting'});
      await previous.catch(()=>{});
      if(destroyed)return snapshot();
      return connect({ticket});
    }
    const generation=++readGeneration;
    connecting=(async()=>{
      try {
        setSession({session:null,cryptography:state.crypto});publish({status:'connecting'});
        if(ticket)await request('/session',{ticket});
        if(generation!==readGeneration||destroyed)return snapshot();
        const info=await request('/session');if(generation!==readGeneration||destroyed)return snapshot();setSession(info);
        if(info.session?.role==='owner')await request('/register',{objectId:identity.objectId,lineageId:identity.lineageId});
        if(generation!==readGeneration||destroyed)return snapshot();
        return await refresh({fromConnect:true});
      } catch(error){if(!destroyed&&generation===readGeneration)failed(error);throw error;}
      finally{connecting=null;}
    })();
    return connecting;
  }
  async function sendPending() {
    if(inflightCommand)return inflightCommand;
    if(!pending)throw Error('There is no unresolved command.');
    if(state.session?.role!=='owner')throw Error('Reopen the owner launcher, then Connect to resolve the previous command.');
    const command=pending,authorityGeneration=authGeneration;
    publish({pending:true,error:null});
    inflightCommand=(async()=>{try {
      const receipt=await request('/'+encodeURIComponent(identity.objectId)+'/command',command);
      if(receipt.status!=='accepted'||receipt.scope!=='local-service'||receipt.objectId!==identity.objectId||receipt.commandId!==command.commandId||receipt.revision!==command.expectedRevision+1||!Number.isSafeInteger(receipt.policyEpoch)||receipt.policyEpoch<0||!receipt.result||typeof receipt.result!=='object'||Array.isArray(receipt.result))throw Error('The service receipt did not match this command. Its outcome is still unresolved.');
      pending=null;
      publish({pending:false});
      if(destroyed||authorityGeneration!==authGeneration)throw Error('The session changed while the command was running. Refresh with the owner session to inspect the result.');
      // Capability tokens are returned only to the explicit invitation action.
      // They do not enter the observable/debug state or browser backups.
      publish({pending:false,lastReceipt:{status:receipt.status,commandId:receipt.commandId,revision:receipt.revision,policyEpoch:receipt.policyEpoch,scope:receipt.scope}});
      try{await refresh();}catch{/* Receipt remains accepted even if its subsequent read fails. */}
      if(destroyed||authorityGeneration!==authGeneration)throw Error('The command was accepted, but the session changed. Reopen the owner session to inspect it.');
      return receipt;
    } catch(error) {
      if(destroyed||authorityGeneration!==authGeneration)throw error;
      if(error.status>=400&&error.status<500&&![401,403].includes(error.status)){pending=null;publish({pending:false});}
      else publish({pending:true});
      failed(error);throw error;
    }finally{inflightCommand=null;}})();
    return inflightCommand;
  }
  async function command(operation,payload) {
    if(pending)throw Error('Resolve the previous command first. Retry uses the same command ID.');
    if(state.session?.role!=='owner'||!state.space)throw Error('Open this object using the local owner launcher first.');
    pending=freeze(JSON.parse(JSON.stringify({commandId:randomId(),expectedRevision:state.space.revision,operation,payload})));
    return sendPending();
  }
  return Object.freeze({getSnapshot:snapshot,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},connect,refresh,command,retry:sendPending,
    async verify(){if(!state.space?.relic)throw Error('Seal the protected interior first.');return request('/'+encodeURIComponent(identity.objectId)+'/verify',state.space.relic);},
    destroy(){destroyed=true;++readGeneration;pending=null;state={status:'disconnected',session:null,space:null,crypto:null,error:null,pending:false,lastReceipt:null};listeners.clear();},
  });
}
