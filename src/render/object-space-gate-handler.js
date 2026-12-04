/**
 * Adapter for #219 createObjectInteriorHierarchy({ onEnterGate }).
 * Authenticates and resolves the gate before delegating camera movement to
 * the one canonical #219 worldMovement instance.
 */
export function createObjectSpaceGateHandler({gateRegistry,movement,getAuthenticatedSession,resolveDestinationGeometry}={}){
 if(!gateRegistry||typeof gateRegistry.enter!=="function")throw new TypeError("durable Interior Gate registry required");
 if(!movement||typeof movement.enterNestedInterior!=="function")throw new TypeError("#219 worldMovement.enterNestedInterior required");
 if(typeof getAuthenticatedSession!=="function"||typeof resolveDestinationGeometry!=="function")throw new TypeError("authenticated session and destination geometry resolvers required");
 return async function onEnterGate(gate){
  const session=await getAuthenticatedSession();
  if(!session||session.revoked||session.expiresAt<=Date.now())throw new Error("INTERIOR_GATE_SESSION_INVALID");
  const transition=await gateRegistry.enter({gateId:gate.gateId,sessionId:session.sessionId,principalId:session.principalId});
  const geometry=await resolveDestinationGeometry({objectId:transition.destination.objectId,regionId:transition.destination.regionId,worldVersion:session.worldVersion});
  if(!geometry||geometry.objectId!==transition.destination.objectId||geometry.regionId!==transition.destination.regionId)throw new Error("INTERIOR_GATE_DESTINATION_GEOMETRY_MISMATCH");
  const moved=movement.enterNestedInterior({
   objectId:transition.destination.objectId,
   entry:geometry.entry,inside:geometry.inside,target:geometry.target,
   solids:geometry.solids,clearanceRadius:geometry.clearanceRadius,
  });
  if(moved!==true)throw new Error("INTERIOR_GATE_MOVEMENT_REJECTED");
  return Object.freeze({...transition,geometryBound:true});
 };
}
