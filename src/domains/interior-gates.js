/**
 * Durable, version-pinned Interior Gate registry.
 * Canonical relationship records are the source of truth; this module stores
 * only gate bindings and authenticated navigation history. No camera authority.
 */
const freeze=v=>{if(Array.isArray(v))return Object.freeze(v.map(freeze));if(v&&typeof v==="object")return Object.freeze(Object.fromEntries(Object.entries(v).map(([k,x])=>[k,freeze(x)])));return v;};
const id=(v,l)=>{if(typeof v!=="string"||!v.trim()||v.length>256)throw new TypeError(l+" must be a bounded identifier");return v;};
export const INTERIOR_GATE_SCHEMA="matumbo.interior-gate/2";

export function createInteriorGateRegistry({worldId,worldVersion,repository,resolveObject,resolveRelationship,authorizeDestination,sessionHistory,now=()=>Date.now()}={}){
 for(const [v,l] of [[worldId,"worldId"],[worldVersion,"worldVersion"]])id(v,l);
 for(const [v,l] of [[repository,"durable repository"],[resolveObject,"canonical object resolver"],[resolveRelationship,"canonical relationship resolver"],[authorizeDestination,"destination authorizer"],[sessionHistory,"authenticated session history"]]){
  if(!v)throw new TypeError(l+" required");
 }
 for(const m of ["get","putIfAbsent","compareAndSwap","delete","list"])if(typeof repository[m]!=="function")throw new TypeError("durable repository."+m+" required");
 if(typeof resolveObject!=="function"||typeof resolveRelationship!=="function"||typeof authorizeDestination!=="function")throw new TypeError("canonical resolver and authorizer functions required");
 if(typeof sessionHistory.get!=="function"||typeof sessionHistory.append!=="function")throw new TypeError("authenticated session history adapter required");
 const mutexes=new Map(),preparedEntries=new Map();
 let preparedSequence=0;
 const serialize=async(key,fn)=>{const previous=mutexes.get(key)??Promise.resolve();let release;const current=new Promise(r=>release=r);mutexes.set(key,current);await previous;try{return await fn();}finally{release();if(mutexes.get(key)===current)mutexes.delete(key);}};
 async function resolveGate(gateId){
  const gate=await repository.get(gateId);
  if(!gate||gate.schema!==INTERIOR_GATE_SCHEMA||gate.worldId!==worldId||gate.worldVersion!==worldVersion)throw new Error("INTERIOR_GATE_NOT_FOUND_OR_STALE");
  return gate;
 }
 async function verifyBinding(gate){
  const source=await resolveObject(gate.sourceObjectId),destination=await resolveObject(gate.destinationObjectId);
  if(!source||!destination||source.deleted||destination.deleted)throw new Error("INTERIOR_GATE_OBJECT_DELETED");
  if(source.objectId!==gate.sourceObjectId||destination.objectId!==gate.destinationObjectId||
     source.worldId!==worldId||destination.worldId!==worldId||source.worldVersion!==worldVersion||destination.worldVersion!==worldVersion)throw new Error("INTERIOR_GATE_WORLD_VERSION_CHANGED");
  if(!source.hasRegion(gate.sourceRegionId)||!destination.hasRegion(gate.destinationRegionId))throw new Error("INTERIOR_GATE_REGION_CHANGED");
  const relation=await resolveRelationship({sourceObjectId:gate.sourceObjectId,relationId:gate.relationId});
  if(!relation||relation.deleted||relation.revision!==gate.relationshipRevision||relation.targetObjectId!==gate.destinationObjectId||relation.type!==gate.relationType||relation.worldVersion!==worldVersion)throw new Error("INTERIOR_GATE_RELATION_STALE");
  return {source,destination,relation};
 }
 async function assertAcyclic(sourceObjectId,destinationObjectId){
  const all=await repository.list({worldId,worldVersion});
  const graph=new Map();
  for(const g of all??[]){const list=graph.get(g.sourceObjectId)??[];list.push(g.destinationObjectId);graph.set(g.sourceObjectId,list);}
  const visiting=new Set(),visited=new Set();
  const visit=node=>{if(node===sourceObjectId)return true;if(visiting.has(node))return false;if(visited.has(node))return false;visiting.add(node);for(const next of graph.get(node)??[])if(visit(next))return true;visiting.delete(node);visited.add(node);return false;};
  if(visit(destinationObjectId))throw new Error("INTERIOR_GATE_CYCLE");
 }
 async function register({gateId,sourceObjectId,sourceRegionId,destinationObjectId,destinationRegionId,relationId,relationType,createdBy}={}){
  const gate=freeze({schema:INTERIOR_GATE_SCHEMA,gateId:id(gateId,"gateId"),worldId,worldVersion,sourceObjectId:id(sourceObjectId,"sourceObjectId"),sourceRegionId:id(sourceRegionId,"sourceRegionId"),destinationObjectId:id(destinationObjectId,"destinationObjectId"),destinationRegionId:id(destinationRegionId,"destinationRegionId"),relationId:id(relationId,"relationId"),relationType:id(relationType,"relationType"),createdBy:id(createdBy,"createdBy")});
  if(gate.sourceObjectId===gate.destinationObjectId&&gate.sourceRegionId===gate.destinationRegionId)throw new Error("INTERIOR_GATE_SELF_LOOP");
  const relation=await resolveRelationship({sourceObjectId:gate.sourceObjectId,relationId:gate.relationId});
  if(!relation||relation.deleted||relation.targetObjectId!==gate.destinationObjectId||relation.type!==gate.relationType||relation.worldVersion!==worldVersion)throw new Error("INTERIOR_GATE_RELATION_UNVERIFIED");
  const source=await resolveObject(gate.sourceObjectId),destination=await resolveObject(gate.destinationObjectId);
  if(!source||!destination||source.deleted||destination.deleted||source.worldId!==worldId||destination.worldId!==worldId||
     source.worldVersion!==worldVersion||destination.worldVersion!==worldVersion||
     !source.hasRegion(gate.sourceRegionId)||!destination.hasRegion(gate.destinationRegionId))throw new Error("INTERIOR_GATE_REGION_NOT_FOUND");
  await assertAcyclic(gate.sourceObjectId,gate.destinationObjectId);
  const record=freeze({...gate,relationshipRevision:relation.revision,createdAt:now()});
  if(await repository.putIfAbsent(record.gateId,record)!==true)throw new Error("INTERIOR_GATE_ID_EXISTS");
  return record;
 }
 function validSession(prior){
  return !!prior&&!prior.revoked&&Number.isFinite(prior.expiresAt)&&prior.expiresAt>now()&&
   prior.worldId===worldId&&prior.worldVersion===worldVersion;
 }
 async function authorize(gate,sessionId,principalId){
  const result=await authorizeDestination({sessionId,principalId,objectId:gate.destinationObjectId,regionId:gate.destinationRegionId,action:"view.inspect"});
  if(result!==true&&result?.authorized!==true)throw new Error("INTERIOR_GATE_DESTINATION_DENIED");
 }
 async function prepareEntry({gateId,sessionId,principalId}={}){
  id(sessionId,"sessionId");id(principalId,"principalId");
  return serialize("session:"+sessionId,async()=>{
   const gate=await resolveGate(id(gateId,"gateId"));
   const {destination}=await verifyBinding(gate);
   const prior=await sessionHistory.get(sessionId);
   if(!validSession(prior))throw new Error("INTERIOR_GATE_SESSION_INVALID");
   if(!prior.current||prior.current.objectId!==gate.sourceObjectId||prior.current.regionId!==gate.sourceRegionId)throw new Error("INTERIOR_GATE_SOURCE_CONTEXT_MISMATCH");
   await authorize(gate,sessionId,principalId);
   // Revalidate after authorization; a revoked relation or changed destination
   // must not survive the asynchronous permission boundary.
   const latest=await verifyBinding(gate);
   const latestSession=await sessionHistory.get(sessionId);
   if(!validSession(latestSession)||latestSession.sequence!==(prior.sequence??0)||
      latestSession.current?.objectId!==gate.sourceObjectId||latestSession.current?.regionId!==gate.sourceRegionId)throw new Error("INTERIOR_GATE_SESSION_CONTEXT_CHANGED");
   const token="gate-entry:"+sessionId+":"+(++preparedSequence)+":"+now();
   const frame=freeze({objectId:latest.destination.objectId,regionId:gate.destinationRegionId,gateId:gate.gateId,
    relationshipRevision:gate.relationshipRevision});
   const prepared=freeze({prepared:true,token,gateId:gate.gateId,sessionId,principalId,worldId,worldVersion,
    source:freeze({objectId:gate.sourceObjectId,regionId:gate.sourceRegionId}),
    destination:frame,expectedSequence:prior.sequence??0});
   preparedEntries.set(token,prepared);
   return prepared;
  });
 }
 async function commitEntry(prepared){
  if(!prepared||prepared.prepared!==true||typeof prepared.token!=="string")throw new Error("INTERIOR_GATE_PREPARED_ENTRY_REQUIRED");
  return serialize("session:"+prepared.sessionId,async()=>{
   const stored=preparedEntries.get(prepared.token);
   if(!stored||stored!==prepared)throw new Error("INTERIOR_GATE_PREPARED_ENTRY_STALE");
   const gate=await resolveGate(stored.gateId);
   const {destination}=await verifyBinding(gate);
   await authorize(gate,stored.sessionId,stored.principalId);
   await verifyBinding(gate);
   const prior=await sessionHistory.get(stored.sessionId);
   if(!validSession(prior)||prior.sequence!==(stored.expectedSequence??0)||
      prior.current?.objectId!==stored.source.objectId||prior.current?.regionId!==stored.source.regionId)throw new Error("INTERIOR_GATE_SESSION_CONTEXT_CHANGED");
   const frame=freeze({objectId:destination.objectId,regionId:gate.destinationRegionId,gateId:gate.gateId,
    relationshipRevision:gate.relationshipRevision});
   const stack=[...(prior.stack??[])];
   const entry=freeze({sessionId:stored.sessionId,sequence:(prior.sequence??0)+1,from:prior.current??null,to:frame,
    stack,gateId:gate.gateId,worldId,worldVersion,at:now()});
   await sessionHistory.append(stored.sessionId,entry);
   preparedEntries.delete(stored.token);
   return freeze({destination:frame,breadcrumbs:freeze([...(prior.breadcrumbs??[]),prior.current??null,frame].filter(Boolean)),
    historySequence:entry.sequence});
  });
 }
 function abortEntry(prepared){
  if(!prepared||typeof prepared.token!=="string")return false;
  const stored=preparedEntries.get(prepared.token);
  if(!stored||stored!==prepared)return false;
  preparedEntries.delete(prepared.token);return true;
 }
 async function enter(){
  // There is deliberately no one-call gate entry. Authorization must remain
  // prepared until #219 has completed destination movement and resource staging.
  throw new Error("INTERIOR_GATE_COORDINATED_TRANSITION_REQUIRED");
 }
 async function returnToPrevious({sessionId,principalId}={}){
  id(sessionId,"sessionId");id(principalId,"principalId");
  return serialize("session:"+sessionId,async()=>{
   const state=await sessionHistory.get(sessionId);
   if(!validSession(state))throw new Error("INTERIOR_GATE_SESSION_INVALID");
   const stack=state.stack;
   if(!Array.isArray(stack)||stack.length===0)throw new Error("INTERIOR_GATE_NO_RETURN_PATH");
   const previous=stack[stack.length-1];
   const object=await resolveObject(previous.objectId);
   if(!object||object.deleted||object.worldId!==worldId||object.worldVersion!==worldVersion||!object.hasRegion(previous.regionId))throw new Error("INTERIOR_GATE_RETURN_DESTINATION_CHANGED");
   const auth=await authorizeDestination({sessionId,principalId,objectId:previous.objectId,regionId:previous.regionId,action:"view.inspect"});
   if(auth!==true&&auth?.authorized!==true)throw new Error("INTERIOR_GATE_RETURN_DENIED");
   const entry=freeze({sessionId,sequence:(state.sequence??0)+1,from:state.current??null,to:previous,stack:stack.slice(0,-1),kind:"return",worldId,worldVersion,at:now()});
   await sessionHistory.append(sessionId,entry);
   return freeze({destination:previous,historySequence:entry.sequence});
  });
 }
 async function revoke(gateId,{expectedRelationshipRevision}={}){
  return serialize("gate:"+gateId,async()=>{
   const gate=await resolveGate(gateId);
   const relation=await resolveRelationship({sourceObjectId:gate.sourceObjectId,relationId:gate.relationId});
   if(!relation||relation.deleted||relation.revision!==expectedRelationshipRevision||relation.revision!==gate.relationshipRevision)throw new Error("INTERIOR_GATE_RELATION_STALE");
   return repository.delete(gateId,{expectedRevision:gate.relationshipRevision});
  });
 }
 async function listFor(sourceObjectId){
  const all=await repository.list({worldId,worldVersion});
  return freeze((all??[]).filter(gate=>gate.sourceObjectId===sourceObjectId));
 }
 return Object.freeze({register,prepareEntry,commitEntry,abortEntry,enter,returnToPrevious,revoke,get:resolveGate,listFor});
}
