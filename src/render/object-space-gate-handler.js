/**
 * Authenticated adapter for #219's ObjectSpace onEnterGate callback.
 * Gate authorization is prepared before movement and committed only after the
 * canonical runtime completes its camera/resource transaction.
 */
export function createObjectSpaceGateHandler({gateRegistry,movement=null,getAuthenticatedSession,resolveDestinationGeometry}={}){
 if(!gateRegistry||typeof gateRegistry.prepareEntry!=="function"||typeof gateRegistry.commitEntry!=="function"||
    typeof gateRegistry.abortEntry!=="function")throw new TypeError("durable transactional Interior Gate registry required");
 if(movement&&typeof movement.enterNestedInterior!=="function")throw new TypeError("#219 worldMovement.enterNestedInterior required");
 if(typeof getAuthenticatedSession!=="function"||typeof resolveDestinationGeometry!=="function")throw new TypeError("authenticated session and destination geometry resolvers required");
 return async function onEnterGate(gate,{enterDestination=null}={}){
  const session=await getAuthenticatedSession();
  if(!session||session.revoked||typeof session.sessionId!=="string"||!session.sessionId||
     typeof session.principalId!=="string"||!session.principalId||!Number.isFinite(session.expiresAt)||
     session.expiresAt<=Date.now())throw new Error("INTERIOR_GATE_SESSION_INVALID");
  if(gate?.sessionId&&gate.sessionId!==session.sessionId)throw new Error("INTERIOR_GATE_SESSION_MISMATCH");
  if(gate?.worldVersion&&session.worldVersion!==gate.worldVersion)throw new Error("INTERIOR_GATE_WORLD_VERSION_MISMATCH");
  const transition=await gateRegistry.prepareEntry({gateId:gate.gateId,sessionId:session.sessionId,principalId:session.principalId});
  let finished=false;
  const commit=async()=>{if(finished)throw new Error("INTERIOR_GATE_TRANSACTION_ALREADY_FINISHED");const result=await gateRegistry.commitEntry(transition);finished=true;return result;};
  const abort=async()=>{if(finished)return false;finished=true;return gateRegistry.abortEntry(transition);};
  try{
   const geometry=await resolveDestinationGeometry({objectId:transition.destination.objectId,regionId:transition.destination.regionId,worldVersion:session.worldVersion});
   if(!geometry||geometry.objectId!==transition.destination.objectId||geometry.regionId!==transition.destination.regionId||
      (geometry.worldVersion!==undefined&&geometry.worldVersion!==session.worldVersion))throw new Error("INTERIOR_GATE_DESTINATION_GEOMETRY_MISMATCH");
   const boundGeometry=Object.freeze({...geometry,worldVersion:session.worldVersion});
   if(typeof enterDestination==="function"){
    const result=await enterDestination({transition,geometry:boundGeometry,session,commit,abort});
    return Object.freeze({...transition,geometryBound:true,result});
   }
   if(!movement)throw new Error("INTERIOR_GATE_CANONICAL_MOVEMENT_CALLBACK_REQUIRED");
   const moved=movement.enterNestedInterior({objectId:transition.destination.objectId,entry:boundGeometry.entry,inside:boundGeometry.inside,
    target:boundGeometry.target,solids:boundGeometry.solids??[],clearanceRadius:boundGeometry.clearanceRadius});
   if(moved!==true)throw new Error("INTERIOR_GATE_MOVEMENT_REJECTED");
   const committed=await commit();
   return Object.freeze({...committed,geometryBound:true});
  }catch(error){await abort();throw error;}
 };
}
