import { createHash } from "node:crypto";
import { OBJECT_ONE_ID_PATTERNS } from "../src/domains/living-object-identity.js";

export const EVIDENCE_ORDER = Object.freeze([
  "lens:writers", "lens:h2h", "lens:form",
  "lens:transitive", "lens:own-read", "lens:possession"
]);

function canonical(value) {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical JSON requires finite numbers");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  throw new TypeError("Canonical JSON accepts plain JSON values only");
}
export const canonicalJson = canonical;
export function sha256(value) {
  const input = typeof value === "string" ? value : canonical(value);
  return "sha256:" + createHash("sha256").update(input, "utf8").digest("hex");
}
const finite = value => typeof value === "number" && Number.isFinite(value);
const hashOk = value => typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value);
function push(errors, path, message) { errors.push(path + ": " + message); }

export function validateLivingObject(record, { verifyHashes = false } = {}) {
  const errors = [];
  if (!record || typeof record !== "object" || Array.isArray(record)) return { valid:false, errors:["$: object required"] };
  const id = record.identity?.objectId;
  if (record.schema !== "matumbo.living-object" || record.version !== "3.1") push(errors,"$.schema","must be matumbo.living-object/3.1");
  if (typeof id !== "string" || !new RegExp(OBJECT_ONE_ID_PATTERNS.objectId).test(id)) push(errors,"$.identity.objectId","invalid canonical object ID");
  if (typeof record.identity?.lineageId !== "string" || !new RegExp(OBJECT_ONE_ID_PATTERNS.lineageId).test(record.identity.lineageId)) push(errors,"$.identity.lineageId","invalid lineage ID");
  if (!["root","child","transformed-information"].includes(record.identity?.lineageRole)) push(errors,"$.identity.lineageRole","invalid lineage role");
  if (record.identity?.lineageRole === "root" && record.identity.parentObjectId !== null) push(errors,"$.identity.parentObjectId","root must have no parent");
  if (record.identity?.lineageRole !== "root" && !record.identity?.parentObjectId) push(errors,"$.identity.parentObjectId","child requires parent");

  const t=record.transform;
  if (t?.unit!=="world-unit" || t?.rotationUnit!=="dimensionless" || t?.scaleUnit!=="dimensionless") push(errors,"$.transform","invalid units");
  for (const [key,v] of [["position",t?.position],["scale",t?.scale]]) {
    if (!v || !["x","y","z"].every(a=>finite(v[a]))) push(errors,"$.transform."+key,"requires finite named XYZ values");
    else if (key==="scale" && ["x","y","z"].some(a=>v[a]<=0)) push(errors,"$.transform.scale","components must be positive");
  }
  const q=t?.rotation;
  if (!q || !["x","y","z","w"].every(a=>finite(q[a])) || Math.abs(Math.hypot(q.x,q.y,q.z,q.w)-1)>1e-9) push(errors,"$.transform.rotation","must be a normalized quaternion");

  const g=record.geometry;
  if (g?.schema!=="matumbo.geometry" || g?.version!==1 || g?.shapeChangePolicy!=="transform") push(errors,"$.geometry","invalid descriptor or shape-change policy");
  if (!g?.generator?.id || !Number.isInteger(g?.generator?.version)) push(errors,"$.geometry.generator","versioned generator required");
  if (g?.artifact?.format!=="glb" || g?.artifact?.storage!=="content-addressed") push(errors,"$.geometry.artifact","must be content-addressed GLB");
  if (!hashOk(g?.artifact?.contentHash) || g?.artifact?.uri!==("cas://sha256/"+String(g?.artifact?.contentHash??"").slice(7))) push(errors,"$.geometry.artifact.contentHash","hash and CAS URI must match");
  if (g?.artifact?.coordinateUnit!=="meter" || !finite(g?.artifact?.worldUnitsPerMeter) || g.artifact.worldUnitsPerMeter<=0) push(errors,"$.geometry.artifact","invalid geometry units");
  if (!hashOk(g?.topologyHash)) push(errors,"$.geometry.topologyHash","SHA-256 required");

  const surface=record.semanticSurface, regions=surface?.regions;
  if (surface?.ownerObjectId!==id) push(errors,"$.semanticSurface.ownerObjectId","must equal objectId");
  if (JSON.stringify(surface?.evidenceSectionOrder)!==JSON.stringify(EVIDENCE_ORDER)) push(errors,"$.semanticSurface.evidenceSectionOrder","incorrect canonical order");
  if (!Array.isArray(regions)) push(errors,"$.semanticSurface.regions","array required");
  else {
    const seen=new Set();
    for (let i=0;i<regions.length;i++) {
      const r=regions[i], p="$.semanticSurface.regions["+i+"]";
      if (!r.regionId || seen.has(r.regionId)) push(errors,p+".regionId","must be unique within this record");
      seen.add(r.regionId);
      if (r.status==="active" && r.ownerObjectId!==id) push(errors,p+".ownerObjectId","active region must be owned by this object");
      if (r.status==="transformed" && (!r.transformedToObjectId || r.ownerObjectId!==r.transformedToObjectId || r.anchorStatus!=="transformed" || r.topologyAnchor!==null)) push(errors,p,"transformed region must point to its new owner and have no old anchor");
      if (!r.contentKey) push(errors,p+".contentKey","required");
      const a=r.topologyAnchor;
      if (r.anchorStatus==="resolved") {
        if (!a || a.topologyRevision!==g?.topologyRevision) push(errors,p+".topologyAnchor","resolved anchor must match current topology");
        else {
          const b=a.barycentric;
          if (!b || !["a","b","c"].every(k=>finite(b[k])&&b[k]>=0&&b[k]<=1) || Math.abs(b.a+b.b+b.c-1)>1e-9) push(errors,p+".topologyAnchor.barycentric","must be valid normalized barycentric weights");
          if (a.distanceNormalization!=="target-bounding-sphere-radius" || a.distanceError>0.16) push(errors,p+".topologyAnchor.distanceError","must be <= 0.16 target bounding-sphere radii");
          if (a.normalAngleError>25*Math.PI/180) push(errors,p+".topologyAnchor.normalAngleError","must be <= 25 degrees");
        }
      }
    }
    if (record.identity?.kind==="sports-event") for (const section of EVIDENCE_ORDER) if (!regions.some(r=>r.sectionId===section)) push(errors,"$.semanticSurface.regions","missing "+section);
  }

  const six=record.information?.evidence?.sixLenses;
  if (!six || ["writers","h2h","form","transitive","ownRead","possession"].some(k=>!six[k])) push(errors,"$.information.evidence.sixLenses","all six evidence sections required");
  const receipts=record.information?.forecastHistory?.receipts;
  if (!Array.isArray(receipts)) push(errors,"$.information.forecastHistory.receipts","array required");
  else {
    let previous=null;
    receipts.forEach((r,i)=>{
      if (r.schema!=="matumbo.sports-forecast-receipt/1" || r.eventObjectId!==id || r.revision!==i+1) push(errors,"$.information.forecastHistory.receipts["+i+"]","invalid receipt identity or revision");
      if ((r.previousReceiptDigest??null)!==previous || !hashOk(r.receiptDigest)) push(errors,"$.information.forecastHistory.receipts["+i+"]","broken receipt chain");
      previous=r.receiptDigest;
    });
    const head=receipts.at(-1)?.receiptId??null;
    if ((record.information.forecastHistory.headReceiptId??null)!==head) push(errors,"$.information.forecastHistory.headReceiptId","must identify last receipt");
  }

  const live=record.liveState;
  if (["postponed","cancelled","suspended","abandoned","unavailable"].includes(live?.status) && live.score!==null) push(errors,"$.liveState.score","must be null for unavailable event states");
  if (live?.missingRevisions?.length && live.reconciliationRequired!==true) push(errors,"$.liveState.reconciliationRequired","must be true when revisions are missing");

  const dispute=record.settlementCapsule?.disputeResolution;
  if (dispute?.policy!=="algorithms-then-ai-then-human-on-disagreement") push(errors,"$.settlementCapsule.disputeResolution.policy","invalid dispute policy");
  else {
    const a=dispute.algorithmStage, ai=dispute.aiStage, h=dispute.humanStage;
    if (a?.status!=="complete" && ai?.status!=="not-started") push(errors,"$.settlementCapsule.disputeResolution.aiStage","AI must follow completed algorithms");
    if (a?.status==="complete" && ai?.status==="complete") {
      const disagreement=a.result!==ai.result;
      if (h.required!==disagreement) push(errors,"$.settlementCapsule.disputeResolution.humanStage.required","human required only on disagreement");
      if (disagreement && h.status==="not-required") push(errors,"$.settlementCapsule.disputeResolution.humanStage.status","disagreement requires human review");
      if (!disagreement && h.status!=="not-required") push(errors,"$.settlementCapsule.disputeResolution.humanStage.status","human review forbidden when results agree");
    }
  }

  if (record.lifecycle?.recovery?.policy!=="allowed") push(errors,"$.lifecycle.recovery.policy","owner-authorized recovery must be allowed");
  if (["requested","restored"].includes(record.lifecycle?.recovery?.status) && (!record.lifecycle.recovery.authorizedBy || !record.lifecycle.recovery.authorizationId)) push(errors,"$.lifecycle.recovery","explicit owner authorization required");
  if (record.lifecycle?.auditRetention!=="permanent-audit-record") push(errors,"$.lifecycle.auditRetention","audit record retention required");

  for (const [i,a] of (record.actions??[]).entries()) {
    if (a.ownerObjectId!==id || !regions?.some(r=>r.regionId===a.regionId)) push(errors,"$.actions["+i+"]","action must reference an owned region");
    if (!/^[a-z][a-z0-9.-]*$/.test(a.handler??"")) push(errors,"$.actions["+i+"].handler","registered handler ID required");
  }
  if (record.concurrency?.writePolicy!=="optimistic-compare-and-swap" || record.concurrency?.idempotencyKeyRequired!==true || record.concurrency?.eventReplay!=="ordered-idempotent" || record.concurrency?.expectedAggregateRevision!==record.revision?.aggregate) push(errors,"$.concurrency","invalid concurrency contract");

  const integrity=record.integrity;
  if (integrity?.algorithm!=="SHA-256" || integrity?.serialization!=="RFC8785") push(errors,"$.integrity","SHA-256 and RFC8785 required");
  for (const k of ["canonicalHash","surfaceHash","revisionHash"]) if (!hashOk(integrity?.[k])) push(errors,"$.integrity."+k,"SHA-256 required");
  if (integrity?.previousRevisionHash!==null && !hashOk(integrity?.previousRevisionHash)) push(errors,"$.integrity.previousRevisionHash","invalid previous hash");
  if (verifyHashes && errors.length===0) {
    const copy=structuredClone(record); delete copy.integrity;
    const canonicalHash=sha256(copy);
    if (canonicalHash!==integrity.canonicalHash) push(errors,"$.integrity.canonicalHash","mismatch");
    if (sha256(surface)!==integrity.surfaceHash) push(errors,"$.integrity.surfaceHash","mismatch");
    if (sha256({canonicalHash,previousRevisionHash:integrity.previousRevisionHash})!==integrity.revisionHash) push(errors,"$.integrity.revisionHash","mismatch");
  }
  return {valid:errors.length===0,errors};
}

export function validateObjectSet(records) {
  const errors=[], byId=new Map(), activeOwners=new Map();
  if (!Array.isArray(records)) return {valid:false,errors:["$: array required"]};
  for (const record of records) {
    const id=record?.identity?.objectId;
    if (byId.has(id)) errors.push("duplicate objectId: "+id);
    byId.set(id,record);
  }
  for (const record of records) {
    const id=record?.identity?.objectId, parentId=record?.identity?.parentObjectId??null;
    if (parentId) {
      const parent=byId.get(parentId);
      if (!parent) errors.push(id+": missing parent "+parentId);
      else if (parent.identity.lineageId!==record.identity.lineageId) errors.push(id+": child lineage mismatch");
    }
    for (const tx of record?.information?.transformations??[]) {
      if (tx.sourceObjectId!==id || tx.targetRegionId!==tx.sourceRegionId) errors.push(id+": transformation must preserve source regionId");
      const child=byId.get(tx.targetObjectId);
      if (!child || child.identity.parentObjectId!==id || child.identity.lineageId!==record.identity.lineageId || tx.lineageId!==record.identity.lineageId) {
        errors.push(id+": transformed child identity or lineage mismatch"); continue;
      }
      const source=record.semanticSurface?.regions?.find(r=>r.regionId===tx.sourceRegionId);
      const target=child.semanticSurface?.regions?.find(r=>r.regionId===tx.sourceRegionId);
      if (!source || source.status!=="transformed" || source.ownerObjectId!==child.identity.objectId || source.transformedToObjectId!==child.identity.objectId) errors.push(id+": parent must retain transformed historical region reference");
      if (!target || target.status!=="active" || target.ownerObjectId!==child.identity.objectId || target.regionId!==source?.regionId) errors.push(id+": child must own the same active regionId");
      else if (sha256(target.value)!==tx.informationHash) errors.push(id+": transformed information hash mismatch");
    }
    for (const region of record.semanticSurface?.regions??[]) if (region.status==="active") {
      const prior=activeOwners.get(region.regionId);
      if (prior && prior!==id) errors.push("multiple active owners for regionId "+region.regionId);
      else activeOwners.set(region.regionId,id);
    }
  }
  return {valid:errors.length===0,errors};
}
