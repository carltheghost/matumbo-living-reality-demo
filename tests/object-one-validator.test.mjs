import test from "node:test";
import assert from "node:assert/strict";
import {
  createObjectId, createStableObjectId, createLineageId,
  ObjectIdentityRegistry, moveObjectRecord, transferSemanticRegion
} from "../src/domains/living-object-identity.js";
import { validateLivingObject, validateObjectSet, sha256, EVIDENCE_ORDER } from "../scripts/object-one-validator.mjs";

const H="sha256:"+"a".repeat(64);
const keys=["writers","h2h","form","transitive","ownRead","possession"];
function fixture(kind="sports-event"){
 const id="obj_"+"1".repeat(32);
 const six=Object.fromEntries(keys.map(k=>[k,{status:"unavailable",sourceRefs:[],observedAt:null,dataCutoffAt:null,sampleSize:null,coverage:null,value:null,limitations:["not connected"]}]));
 const regions=[
  {regionId:"identity",ownerObjectId:id,sectionId:"identity",contentKey:"information.event.title",kind:"identity",label:"EVENT",value:"Fixture",action:"inspect",topologyAnchor:null,anchorStatus:"pending",status:"active",transformedToObjectId:null},
  ...EVIDENCE_ORDER.map((sectionId,i)=>({regionId:sectionId,ownerObjectId:id,sectionId,contentKey:"information.evidence.sixLenses."+keys[i],kind:"evidence",label:sectionId,value:null,action:"inspect-evidence",topologyAnchor:null,anchorStatus:"pending",status:"active",transformedToObjectId:null}))
 ];
 return {
  schema:"matumbo.living-object",version:"3.1",
  identity:{objectId:id,lineageId:"lin_"+"1".repeat(32),kind,createdAt:"2026-12-01T18:00:00Z",parentObjectId:null,lineageRole:"root"},
  revision:{aggregate:1,information:0,surface:0,live:0,settlement:0},
  transform:{position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0,w:1},rotationUnit:"dimensionless",scale:{x:1,y:1,z:1},scaleUnit:"dimensionless",unit:"world-unit",revision:0},
  geometry:{schema:"matumbo.geometry",version:1,geometryId:"geometry:1",family:"event-orb",shape:"sphere",generator:{id:"universal-object-renderer",version:1},parameters:{radius:{value:1.08,unit:"world-unit"}},artifact:{format:"glb",mediaType:"model/gltf-binary",contentHash:H,uri:"cas://sha256/"+"a".repeat(64),byteLength:1024,coordinateUnit:"meter",worldUnitsPerMeter:1,storage:"content-addressed",vertexCount:100,triangleCount:196},revision:1,topologyRevision:1,topologyHash:H,shapeChangePolicy:"transform"},
  semanticSurface:{ownerObjectId:id,revision:0,evidenceSectionOrder:EVIDENCE_ORDER,layout:{policy:"topology-ranked-six-section",version:1,geometryFamily:"event-orb",status:"unresolved"},regions},
  information:{event:null,evidence:{sixLenses:six},forecastHistory:{headReceiptId:null,receipts:[]},content:[],provenance:[],transformations:[]},
  liveState:{revision:0,sequence:null,status:"scheduled",score:null,period:null,clock:null,providerUpdatedAt:null,observedAt:null,freshness:"unavailable",missingRevisions:[],reconciliationRequired:false,history:[]},
  settlementCapsule:{status:"uncommitted",identityLock:{locked:false,lockedAt:null,commitmentId:null,economicIdentityHash:null},termsCommitment:null,fundingCommitment:null,finalResultId:null,parentCommitment:null,childCommitments:[],participantOwnership:[],feePolicyVersion:null,entitlements:[],claimReceipts:[],voidRecords:[],integrityChain:[],disputeResolution:{policy:"algorithms-then-ai-then-human-on-disagreement",status:"not-disputed",algorithmStage:{status:"pending",algorithmIds:["rules-v1"],result:null,evidenceHash:null},aiStage:{status:"not-started",modelId:null,result:null,evidenceHash:null},humanStage:{required:false,status:"not-required",reviewerId:null,result:null,evidenceHash:null}}},
  lifecycle:{state:"active",archivedAt:null,deletedAt:null,tombstonedAt:null,auditRetention:"permanent-audit-record",recovery:{policy:"allowed",status:"not-requested",authorizedBy:null,authorizationId:null}},
  presentation:{visible:true,visibilityScope:"world",displayMode:"normal"},
  actions:[{actionId:"inspect",ownerObjectId:id,regionId:"identity",handler:"object.inspect",arguments:{},authority:"read",enabled:true}],
  concurrency:{writePolicy:"optimistic-compare-and-swap",expectedAggregateRevision:1,idempotencyKeyRequired:true,eventReplay:"ordered-idempotent"},
  integrity:{algorithm:"SHA-256",serialization:"RFC8785",canonicalHash:H,surfaceHash:H,previousRevisionHash:null,revisionHash:H}
 };
}

test("01 creates unique canonical UUIDv7 object IDs",()=>{const ids=new Set(Array.from({length:64},()=>createObjectId()));assert.equal(ids.size,64);assert.ok([...ids].every(id=>/^obj_[0-9a-f]{32}$/.test(id)));});
test("02 deterministic migration IDs are namespace scoped and reject coordinate keys",()=>{assert.equal(createStableObjectId("legacy","slot-1"),createStableObjectId("legacy","slot-1"));assert.notEqual(createStableObjectId("legacy","slot-1"),createStableObjectId("other","slot-1"));assert.throws(()=>createStableObjectId("legacy","block:1:0:1"),/coordinate-derived/);});
test("03 lineage IDs use the canonical format",()=>assert.match(createLineageId("legacy","slot-1"),/^lin_[0-9a-f]{32}$/));
test("04 identity registry rejects duplicate legacy aliases",()=>{const r=new ObjectIdentityRegistry();r.claim({objectId:"obj_"+"1".repeat(32),lineageId:"lin_"+"1".repeat(32)},"legacy");assert.throws(()=>r.claim({objectId:"obj_"+"2".repeat(32),lineageId:"lin_"+"2".repeat(32)},"legacy"),/LEGACY_ID_COLLISION/);});
test("05 object movement preserves identity and information",()=>{const x=fixture();const y=moveObjectRecord(x,{x:2,y:3,z:4});assert.equal(y.identity.objectId,x.identity.objectId);assert.equal(y.identity.lineageId,x.identity.lineageId);assert.deepEqual(y.information,x.information);assert.deepEqual(y.transform.position,{x:2,y:3,z:4});});
test("06 validates a complete Object-One 3.1 record",()=>assert.equal(validateLivingObject(fixture()).valid,true));
test("07 rejects array position encoding",()=>{const x=fixture();x.transform.position=[0,0,0];assert.equal(validateLivingObject(x).valid,false);});
test("08 rejects non-normalized quaternion",()=>{const x=fixture();x.transform.rotation.w=2;assert.equal(validateLivingObject(x).valid,false);});
test("09 rejects non-positive scale",()=>{const x=fixture();x.transform.scale.x=0;assert.equal(validateLivingObject(x).valid,false);});
test("10 accepts the shared 0.16R and 25-degree boundary",()=>{const x=fixture();const r=x.semanticSurface.regions[0];r.topologyAnchor={cellId:"c",triangleId:"t",barycentric:{a:.2,b:.3,c:.5},topologyRevision:1,mappingAlgorithm:"closest-point-validated",mappingVersion:1,distanceNormalization:"target-bounding-sphere-radius",distanceError:.16,normalAngleError:25*Math.PI/180};r.anchorStatus="resolved";assert.equal(validateLivingObject(x).valid,true);});
test("11 rejects tolerance values above either shared limit",()=>{const x=fixture();const r=x.semanticSurface.regions[0];r.topologyAnchor={cellId:"c",triangleId:"t",barycentric:{a:.2,b:.3,c:.5},topologyRevision:1,mappingAlgorithm:"closest-point-validated",mappingVersion:1,distanceNormalization:"target-bounding-sphere-radius",distanceError:.16001,normalAngleError:0};r.anchorStatus="resolved";assert.equal(validateLivingObject(x).valid,false);});
test("12 enforces six evidence IDs and order",()=>{const x=fixture();x.semanticSurface.evidenceSectionOrder=[...EVIDENCE_ORDER].reverse();assert.equal(validateLivingObject(x).valid,false);});
test("13 permits multiple regions in one evidence section",()=>{const x=fixture();x.semanticSurface.regions.push({...x.semanticSurface.regions[1],regionId:"writers:extra"});assert.equal(validateLivingObject(x).valid,true);});
test("14 rejects fabricated scores for cancelled events",()=>{const x=fixture();x.liveState.status="cancelled";x.liveState.score={home:0,away:0};assert.equal(validateLivingObject(x).valid,false);});
test("15 validates immutable forecast receipt chains",()=>{const x=fixture();const r={schema:"matumbo.sports-forecast-receipt/1",receiptId:"f1",eventObjectId:x.identity.objectId,fixtureId:"fixture-1",revision:1,mode:"pregame",generatedAt:"2026-12-01T19:00:00Z",dataCutoffAt:"2026-12-01T18:55:00Z",probabilities:{home:.5,draw:.2,away:.3},evidenceRevision:0,provenance:{},previousReceiptDigest:null,receiptDigest:H};x.information.forecastHistory={headReceiptId:"f1",receipts:[r]};assert.equal(validateLivingObject(x).valid,true);r.previousReceiptDigest=H;assert.equal(validateLivingObject(x).valid,false);});
test("16 requires human review when algorithm and AI disagree",()=>{const x=fixture();const d=x.settlementCapsule.disputeResolution;d.algorithmStage={status:"complete",algorithmIds:["rules"],result:"home",evidenceHash:H};d.aiStage={status:"complete",modelId:"reviewer",result:"away",evidenceHash:H};d.humanStage={required:true,status:"pending",reviewerId:null,result:null,evidenceHash:null};assert.equal(validateLivingObject(x).valid,true);d.humanStage.required=false;assert.equal(validateLivingObject(x).valid,false);});
test("17 forbids human escalation when algorithm and AI agree",()=>{const x=fixture();const d=x.settlementCapsule.disputeResolution;d.algorithmStage={status:"complete",algorithmIds:["rules"],result:"home",evidenceHash:H};d.aiStage={status:"complete",modelId:"reviewer",result:"home",evidenceHash:H};d.humanStage={required:false,status:"not-required",reviewerId:null,result:null,evidenceHash:null};assert.equal(validateLivingObject(x).valid,true);d.humanStage.required=true;assert.equal(validateLivingObject(x).valid,false);});
test("18 transform operation preserves exact region ID and lineage",()=>{const p=fixture();const r=p.semanticSurface.regions[1], childId="obj_"+"2".repeat(32);const c=fixture("information-fragment");c.identity.objectId=childId;c.identity.parentObjectId=p.identity.objectId;c.identity.lineageId=p.identity.lineageId;c.identity.lineageRole="transformed-information";c.semanticSurface.ownerObjectId=childId;c.semanticSurface.regions=[];c.actions=[];const moved=transferSemanticRegion(p,c,r.regionId,sha256(r.value),"2026-12-01T20:00:00Z");assert.equal(validateObjectSet([moved.parent,moved.child]).valid,true);assert.equal(moved.parent.semanticSurface.regions[1].regionId,moved.child.semanticSurface.regions[0].regionId);assert.equal(moved.parent.semanticSurface.regions[1].ownerObjectId,childId);assert.equal(moved.child.semanticSurface.regions[0].ownerObjectId,childId);assert.equal(moved.requiresAtomicCommit,true);});
test("19 rejects duplicate active region owners and transformed information hash changes",()=>{const p=fixture(),c=fixture("information-fragment");c.identity.objectId="obj_"+"2".repeat(32);c.identity.parentObjectId=p.identity.objectId;c.identity.lineageId=p.identity.lineageId;c.identity.lineageRole="transformed-information";c.semanticSurface.ownerObjectId=c.identity.objectId;c.semanticSurface.regions=p.semanticSurface.regions.map(r=>({...r,ownerObjectId:c.identity.objectId}));c.actions=[];assert.equal(validateObjectSet([p,c]).valid,false);});
