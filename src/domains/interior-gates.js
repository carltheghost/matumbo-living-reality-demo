/**
 * Canonical Interior Gates — verified travel between Object-One interiors.
 * This is a domain resolver only; camera authority remains PR #205's runtime.
 */
const freeze = value => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") return Object.freeze(Object.fromEntries(Object.entries(value).map(([k,v])=>[k,freeze(v)])));
  return value;
};
const requiredId = (value,label) => {
  if(typeof value!=="string" || !value.trim() || value.length>256) throw new TypeError(label+" must be a bounded ID");
  return value;
};

export const INTERIOR_GATE_SCHEMA = "matumbo.interior-gate/1";

export function createInteriorGateRegistry({ resolveObject, authorizeDestination } = {}) {
  if(typeof resolveObject!=="function" || typeof authorizeDestination!=="function") {
    throw new TypeError("canonical object resolver and destination authorizer are required");
  }
  const gates = new Map();

  function register({ gateId, sourceObjectId, sourceRegionId, destinationObjectId, destinationRegionId, relationId, relationType, createdBy } = {}) {
    const gate = freeze({
      schema: INTERIOR_GATE_SCHEMA,
      gateId: requiredId(gateId,"gateId"),
      sourceObjectId: requiredId(sourceObjectId,"sourceObjectId"),
      sourceRegionId: requiredId(sourceRegionId,"sourceRegionId"),
      destinationObjectId: requiredId(destinationObjectId,"destinationObjectId"),
      destinationRegionId: requiredId(destinationRegionId,"destinationRegionId"),
      relationId: requiredId(relationId,"relationId"),
      relationType: requiredId(relationType,"relationType"),
      createdBy: requiredId(createdBy,"createdBy"),
    });
    if(gates.has(gate.gateId)) throw new Error("INTERIOR_GATE_ID_EXISTS");
    if(gate.sourceObjectId===gate.destinationObjectId && gate.sourceRegionId===gate.destinationRegionId) throw new Error("INTERIOR_GATE_SELF_LOOP");
    const source=resolveObject(gate.sourceObjectId);
    const destination=resolveObject(gate.destinationObjectId);
    if(!source || !destination) throw new Error("INTERIOR_GATE_OBJECT_NOT_FOUND");
    if(!source.hasRegion(gate.sourceRegionId) || !destination.hasRegion(gate.destinationRegionId)) throw new Error("INTERIOR_GATE_REGION_NOT_FOUND");
    const relation=source.resolveRelation(gate.relationId);
    if(!relation || relation.targetObjectId!==gate.destinationObjectId || relation.type!==gate.relationType) {
      throw new Error("INTERIOR_GATE_RELATION_UNVERIFIED");
    }
    gates.set(gate.gateId,gate);
    return gate;
  }

  async function enter({ gateId, sessionId, principalId, returnPath = [] } = {}) {
    const gate=gates.get(requiredId(gateId,"gateId"));
    if(!gate) throw new Error("INTERIOR_GATE_NOT_FOUND");
    const source=resolveObject(gate.sourceObjectId);
    const destination=resolveObject(gate.destinationObjectId);
    if(!source || !source.hasRegion(gate.sourceRegionId) || !destination || !destination.hasRegion(gate.destinationRegionId)) throw new Error("INTERIOR_GATE_DESTINATION_CHANGED");
    const relation=source.resolveRelation(gate.relationId);
    if(!relation || relation.targetObjectId!==gate.destinationObjectId || relation.type!==gate.relationType) throw new Error("INTERIOR_GATE_RELATION_UNVERIFIED");
    const allowed=await authorizeDestination({sessionId,principalId,objectId:gate.destinationObjectId,regionId:gate.destinationRegionId,action:"view.inspect"});
    if(allowed!==true) throw new Error("INTERIOR_GATE_DESTINATION_DENIED");
    // Revalidate after the asynchronous authorization boundary: a relationship
    // revoked while authorization was pending must not become a live portal.
    const latestSource=resolveObject(gate.sourceObjectId);
    const latestDestination=resolveObject(gate.destinationObjectId);
    const latestRelation=latestSource?.resolveRelation(gate.relationId);
    if(!latestSource||!latestSource.hasRegion(gate.sourceRegionId)||!latestDestination||
       !latestDestination.hasRegion(gate.destinationRegionId)||!latestRelation||
       latestRelation.targetObjectId!==gate.destinationObjectId||latestRelation.type!==gate.relationType) {
      throw new Error("INTERIOR_GATE_RELATION_CHANGED_DURING_AUTH");
    }
    const frame=freeze({
      objectId:gate.destinationObjectId,
      regionId:gate.destinationRegionId,
      viaGateId:gate.gateId,
      relationId:gate.relationId,
      breadcrumbDepth:returnPath.length+1,
    });
    return freeze({
      destination:frame,
      breadcrumbs:[...returnPath,freeze({objectId:gate.sourceObjectId,regionId:gate.sourceRegionId,gateId:gate.gateId}),frame],
      returnPath:[...returnPath,freeze({objectId:gate.sourceObjectId,regionId:gate.sourceRegionId})],
    });
  }

  function returnToPrevious(route) {
    if(!route || !Array.isArray(route.returnPath) || route.returnPath.length===0) throw new Error("INTERIOR_GATE_NO_RETURN_PATH");
    const previous=route.returnPath[route.returnPath.length-1];
    return freeze({destination:previous,returnPath:route.returnPath.slice(0,-1),breadcrumbs:route.breadcrumbs.slice(0,-1)});
  }

  function get(gateId){return gates.get(gateId)??null;}
  function listFor(objectId){return Object.freeze([...gates.values()].filter(g=>g.sourceObjectId===objectId));}
  return Object.freeze({register,enter,returnToPrevious,get,listFor});
}
