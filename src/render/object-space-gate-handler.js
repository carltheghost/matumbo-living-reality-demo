/**
 * Authenticated adapter for #219's ObjectSpace onEnterGate callback.
 * Durable gate history is committed only by the runtime's completed transition.
 */
export function createObjectSpaceGateHandler({gateRegistry,getAuthenticatedSession,resolveDestinationGeometry}={}){
 if(!gateRegistry||typeof gateRegistry.prepareEntry!=="function"||typeof gateRegistry.commitEntry!=="function"||
    typeof gateRegistry.abortEntry!=="function")throw new TypeError("durable transactional Interior Gate registry required");
 if(typeof getAuthenticatedSession!=="function"||typeof resolveDestinationGeometry!=="function")
  throw new TypeError("authenticated session and destination geometry resolvers required");
 return async function onEnterGate(gate,{enterDestination=null}={}){
  if(typeof enterDestination!=="function")throw new Error("INTERIOR_GATE_COORDINATED_DESTINATION_CALLBACK_REQUIRED");
  const session=await getAuthenticatedSession();
  if(!session||session.revoked||typeof session.sessionId!=="string"||!session.sessionId||
     typeof session.principalId!=="string"||!session.principalId||!Number.isFinite(session.expiresAt)||
     session.expiresAt<=Date.now())throw new Error("INTERIOR_GATE_SESSION_INVALID");
  if(gate?.sessionId&&gate.sessionId!==session.sessionId)throw new Error("INTERIOR_GATE_SESSION_MISMATCH");
  if(gate?.worldVersion&&session.worldVersion&&session.worldVersion!==gate.worldVersion)throw new Error("INTERIOR_GATE_WORLD_VERSION_MISMATCH");
  const worldVersion=session.worldVersion??gate?.worldVersion;
  if(typeof worldVersion!=="string"||!worldVersion)throw new Error("INTERIOR_GATE_WORLD_VERSION_REQUIRED");
  const transition=await gateRegistry.prepareEntry({gateId:gate.gateId,sessionId:session.sessionId,principalId:session.principalId});
  let state="prepared",committedResult=null;
  const commit=async()=>{
   if(state!=="prepared")throw new Error("INTERIOR_GATE_TRANSACTION_ALREADY_FINISHED");
   const result=await gateRegistry.commitEntry(transition);
   if(!result||!result.destination||!Number.isSafeInteger(result.historySequence))throw new Error("INTERIOR_GATE_COMMIT_REJECTED");
   committedResult=result;state="committed";return result;
  };
  const abort=async()=>{
   if(state!=="prepared")return false;
   state="aborted";return gateRegistry.abortEntry(transition);
  };
  try{
   const geometry=await resolveDestinationGeometry({objectId:transition.destination.objectId,regionId:transition.destination.regionId,worldVersion});
   const target=geometry?.target;
   if(!geometry||geometry.objectId!==transition.destination.objectId||geometry.regionId!==transition.destination.regionId||
      String(geometry.worldVersion)!==String(worldVersion)||!target||![target.x,target.y,target.z].every(Number.isFinite))
    throw new Error("INTERIOR_GATE_DESTINATION_GEOMETRY_MISMATCH");
   const boundGeometry=Object.freeze({...geometry,worldVersion:String(worldVersion)});
   const result=await enterDestination({transition,geometry:boundGeometry,session,commit,abort});
   if(state!=="committed")throw new Error("INTERIOR_GATE_TRANSACTION_NOT_COMMITTED");
   return Object.freeze({...committedResult,geometryBound:true,result});
  }catch(error){
   if(state==="prepared"){try{await abort();}catch(abortError){try{error.abortError=abortError;}catch{}}}
   throw error;
  }
 };
}
