const OWNERS=Object.freeze([
  ['paycore-console','PAYCORE','services'],
  ['t402-console','T402','services'],
  ['ledger-proof-console','Prime Ledger','proof'],
]);

function fundedAmount(value){
  if(!Number.isSafeInteger(value)||value<0)throw new Error('Funded pool amount is unavailable');
  const fluff=BigInt(value);return `${(fluff/1000n).toLocaleString('en-US')}.${String(fluff%1000n).padStart(3,'0')}`;
}

/** Read-only summaries and explicit navigation inside the existing native owners. */
export function mountEconomicOwnerLinks({documentRoot=globalThis.document,runtime,error=null,onOpen}={}){
  const records=[];let disposed=false;
  for(const [id,label,tab] of OWNERS){
    const host=documentRoot.getElementById(id);if(!host)continue;
    const section=documentRoot.createElement('section');section.dataset.economicOwnerLinks=id;
    const summary=documentRoot.createElement('p');summary.dataset.sharedEconomicSummary='true';summary.setAttribute('role','status');
    summary.style.cssText='padding:12px;color:#c6e7ff;background:#07182a;border-left:3px solid #39b9ff;overflow-wrap:anywhere';
    const button=documentRoot.createElement('button');button.type='button';button.dataset.openSharedEconomy=tab;
    button.textContent=tab==='proof'?'Inspect shared local receipts':'Open shared local service payment';
    button.style.cssText='min-height:44px;padding:10px 12px;max-width:100%;white-space:normal';
    const open=async()=>{
      if(disposed||button.disabled)return;
      try{if(await onOpen?.(tab)===false)throw new Error('The existing Creator economic owner is unavailable');}
      catch(failure){summary.textContent=`Cannot open shared local economics: ${failure?.message??failure}`;}
    };
    button.addEventListener('click',open);section.append(summary,button);host.append(section);
    records.push({id,label,section,summary,button,open});
  }
  function refresh(provided){
    if(disposed)return;
    let snapshot,failure;
    try{
      if(error)throw error;
      snapshot=provided??runtime?.snapshot();
      if(!snapshot||!Number.isSafeInteger(snapshot.canonicalReceiptCount)||snapshot.canonicalReceiptCount<0
        ||!Number.isSafeInteger(snapshot.commandCount)||snapshot.commandCount<0||typeof snapshot.canonicalChainValid!=='boolean')throw new Error('Shared canonical history is unavailable');
      fundedAmount(snapshot.pools?.rewards?.amountFluff);
    }catch(reason){failure=reason;}
    for(const record of records){
      record.button.disabled=Boolean(failure)||typeof onOpen!=='function';
      record.summary.textContent=failure?`${record.label}: shared local history unavailable. ${failure.message??failure}`
        :`${record.label} observes the shared canonical economy: ${snapshot.canonicalReceiptCount} journals; ${snapshot.commandCount} economic transitions; ${fundedAmount(snapshot.pools.rewards.amountFluff)} TUMBO-SIM in the funded reward pool. Chain ${snapshot.canonicalChainValid?'valid':'invalid'}. Local simulation; external settlement unavailable.`;
    }
  }
  refresh();
  return Object.freeze({refresh,getSnapshot:()=>Object.freeze({owners:records.map(row=>row.id),source:'shared-canonical-economic-runtime',simulation:true}),
    dispose(){if(disposed)return;disposed=true;for(const record of records){record.button.removeEventListener('click',record.open);record.section.remove();}},
  });
}
