/**
 * Transactional owner/CAS operations over Eli's canonical home-anchor registry.
 * This is an adapter, not a second registry. Durable transaction storage is
 * mandatory; #219's browser-local registry is a cache only.
 */
const id=(v,l)=>{if(typeof v!=="string"||!v.trim())throw new TypeError(l+" required");return v;};
const freeze=v=>Object.freeze(v);
export function createCanonicalHomeAnchorOperations({registry,durableStore,appendMovementDeed,applyTransform,restoreTransform}={}){
 if(!registry||typeof registry.getAnchors!=="function"||typeof registry.relocate!=="function")throw new TypeError("Eli's canonical home-anchor registry required");
 if(!durableStore||typeof durableStore.transaction!=="function")throw new TypeError("durable transactional anchor store required; browser-local storage is cache only");
 if(typeof appendMovementDeed!=="function"||typeof applyTransform!=="function"||typeof restoreTransform!=="function")throw new TypeError("movement deed and renderer adapters required");
 const locks=new Map();
 const serialize=async(key,fn)=>{const prev=locks.get(key)??Promise.resolve();let release;const next=new Promise(r=>release=r);locks.set(key,next);await prev;try{return await fn();}finally{release();if(locks.get(key)===next)locks.delete(key);}};
 const find=objectId=>registry.getAnchors().find(a=>a.objectId===objectId)??null;
 async function relocate({objectId,actorId,expectedRevision,proposed}={}){
  id(objectId,"objectId");id(actorId,"actorId");
  return serialize(objectId,async()=>{
   const current=find(objectId);if(!current)throw new Error("HOME_ANCHOR_NOT_FOUND");
   if(current.ownerId!==actorId)throw new Error("HOME_ANCHOR_OWNER_REQUIRED");
   if(current.revision!==expectedRevision)throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
   return durableStore.transaction(async tx=>{
    const persisted=await tx.getAnchor(objectId);
    if(!persisted||persisted.revision!==expectedRevision)throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
    const next=await tx.compareAndSwapAnchor({objectId,expectedRevision,actorId,proposed});
    if(!next||next.revision!==expectedRevision+1)throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
    await tx.appendMovementDeed({objectId,actorId,kind:"home-anchor-relocated",previousRevision:expectedRevision,nextRevision:next.revision,from:persisted,to:next});
    return freeze(next);
   }).then(async next=>{
    registry.relocate(objectId,{localTransform:proposed.localTransform??proposed},{expectedRevision,principalId:actorId});
    await applyTransform({objectId,anchor:next});
    return next;
   });
  });
 }
 async function returnToHome({objectId,actorId,expectedRevision}={}){
  id(objectId,"objectId");id(actorId,"actorId");
  return serialize(objectId,async()=>{
   const current=find(objectId);if(!current)throw new Error("HOME_ANCHOR_NOT_FOUND");
   if(current.ownerId!==actorId)throw new Error("HOME_ANCHOR_OWNER_REQUIRED");
   if(current.revision!==expectedRevision)throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
   const result=await durableStore.transaction(async tx=>{
    const persisted=await tx.getAnchor(objectId);
    if(!persisted||persisted.revision!==expectedRevision)throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
    const next=await tx.compareAndSwapAnchor({objectId,expectedRevision,actorId,proposed:persisted.localTransform});
    if(!next||next.revision!==expectedRevision+1)throw new Error("HOME_ANCHOR_REVISION_CONFLICT");
    await tx.appendMovementDeed({objectId,actorId,kind:"home-anchor-returned",previousRevision:expectedRevision,nextRevision:next.revision,from:persisted,to:next});
    return freeze({anchor:next,previous:persisted});
   });
   // Canonical state and deed commit together first. If renderer application
   // fails, restore the previous renderer pose and surface a recoverable error.
   try{
    registry.relocate(objectId,{localTransform:result.anchor.localTransform},{expectedRevision,principalId:actorId});
    await applyTransform({objectId,anchor:result.anchor});
   }catch(error){
    try{await restoreTransform({objectId,anchor:result.previous});}catch(restoreError){error.recoveryError=String(restoreError);}
    error.code="HOME_ANCHOR_RENDER_RECOVERY_REQUIRED";
    throw error;
   }
   return freeze({objectId,status:"returned",revision:result.anchor.revision,anchor:result.anchor});
  });
 }
 return Object.freeze({relocate,returnToHome,get:find});
}
