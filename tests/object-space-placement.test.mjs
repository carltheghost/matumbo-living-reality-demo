import test from "node:test";
import assert from "node:assert/strict";
import {
  createObjectSpacePlacement,scaleAwareDriftLimit,measureHomeAnchorDrift,
  authorizeAnchorRelocation,adaptLegacyAllowedDrift,
} from "../src/domains/object-space-placement.js";

const base=()=>createObjectSpacePlacement({
 objectId:"seal",parentObjectId:"gallery",ownerId:"tumbo",anchorId:"anchor:seal",
 coordinateFrame:"parent-relative",placementRevision:7,
 localTransform:{position:{x:-10,y:-2,z:-4},rotation:{x:0,y:0,z:0,w:1},scale:{x:2,y:1,z:1}},
});
function repository(initial=base()){
 let stored=structuredClone(initial);
 return {
  async get(id){if(id!==stored.objectId)throw new Error("NOT_FOUND");return structuredClone(stored);},
  async compareAndSwap({objectId,ownerId,expectedPlacementRevision,nextPlacement}){
   if(objectId!==stored.objectId||ownerId!==stored.ownerId)throw new Error("OWNER_OR_OBJECT_MISMATCH");
   if(expectedPlacementRevision!==stored.placementRevision)throw new Error("PLACEMENT_REVISION_CONFLICT");
   stored=structuredClone(nextPlacement);return structuredClone(stored);
  },
  snapshot(){return structuredClone(stored);},
 };
}
const observed=(overrides={})=>({
 parentObjectId:"gallery",
 localTransform:{position:{x:-10,y:-2,z:-4},rotation:{x:0,y:0,z:0,w:1},scale:{x:2,y:1,z:1}},
 ...overrides,
});

test("scaleAwareDriftLimit accepts scalar, vector and canonical placement inputs",()=>{
 assert.equal(scaleAwareDriftLimit(2),.1);
 assert.equal(scaleAwareDriftLimit([2,1,1]),.1);
 assert.equal(scaleAwareDriftLimit({x:.5,y:.25,z:.1}),.025);
 assert.equal(scaleAwareDriftLimit(base()),.1);
 assert.throws(()=>scaleAwareDriftLimit(0),/positive/);
 assert.throws(()=>scaleAwareDriftLimit([1,2]),/three components/);
});

test("measurement binds Dmax to the stored home scale, never caller scale",()=>{
 const anchor=base();
 const result=measureHomeAnchorDrift(anchor,observed({localTransform:{...observed().localTransform,position:{x:-9.91,y:-2,z:-4}}}));
 assert.equal(result.Dmax,.1);
 assert.equal(result.status,"at-home");
 for (const callerScale of [[100,100,100],[1e9,1e9,1e9],[0,0,0]]) {
  assert.equal(measureHomeAnchorDrift(anchor,observed(),callerScale).Dmax,.1);
  const scaled=observed({localTransform:{...observed().localTransform,scale:{x:callerScale[0]||1,y:callerScale[1]||1,z:callerScale[2]||1}}});
  assert.equal(measureHomeAnchorDrift(anchor,scaled).Dmax,.1);
 }
});

test("Euclidean diagonal boundary rejects axis-wise false acceptance",()=>{
 const anchor=createObjectSpacePlacement({...base(),localTransform:{...base().localTransform,scale:{x:1,y:1,z:1}}});
 const limit=.05;
 const inside=measureHomeAnchorDrift(anchor,observed({localTransform:{position:{x:-10+limit/Math.sqrt(3),y:-2+limit/Math.sqrt(3),z:-4+limit/Math.sqrt(3)},rotation:{x:0,y:0,z:0,w:1},scale:{x:1,y:1,z:1}}}));
 const outside=measureHomeAnchorDrift(anchor,observed({localTransform:{position:{x:-10+.04,y:-2+.04,z:-4+.04},rotation:{x:0,y:0,z:0,w:1},scale:{x:1,y:1,z:1}}}));
 assert.equal(inside.status,"at-home");
 assert.equal(outside.status,"misplaced");
});

test("parent frame mismatch is rejected even when coordinates match",()=>{
 const result=measureHomeAnchorDrift(base(),observed({parentObjectId:"different-parent"}));
 assert.equal(result.status,"wrong-parent-frame");
 assert.equal(result.correction,null);
});

test("rotation and anisotropic scale drift are checked as well as position",()=>{
 const anchor=base();
 const rotated=measureHomeAnchorDrift(anchor,observed({localTransform:{...observed().localTransform,rotation:{x:0,y:0,z:.01,w:.99995}}}));
 const scaled=measureHomeAnchorDrift(anchor,observed({localTransform:{...observed().localTransform,scale:{x:2.01,y:1,z:1}}}));
 assert.equal(rotated.status,"misplaced");
 assert.equal(scaled.status,"misplaced");
});

test("parent rotation and parent scaling do not change parent-relative anchor measurement",()=>{
 const anchor=base();
 const localPose=observed({parentObjectId:"gallery"});
 const result=measureHomeAnchorDrift(anchor,localPose);
 assert.equal(result.status,"at-home");
 assert.equal(result.coordinateFrame,"parent-relative");
 // Parent world transform is deliberately not accepted as an observed local pose.
 assert.equal(measureHomeAnchorDrift(anchor,{...localPose,parentObjectId:"rotated-gallery-world"}).status,"wrong-parent-frame");
});

test("negative coordinates are valid parent-relative positions",()=>{
 const result=measureHomeAnchorDrift(base(),observed({localTransform:{...observed().localTransform,position:{x:-9.95,y:-2,z:-4}}}));
 assert.equal(result.status,"at-home");
});

test("durable relocation authenticates canonical owner, persists transform and increments one revision",async()=>{
 const repo=repository();
 const next=await authorizeAnchorRelocation({
  repository:repo,objectId:"seal",principalId:"tumbo",expectedPlacementRevision:7,
  nextLocalTransform:{position:{x:-8,y:-2,z:-4},rotation:{x:0,y:0,z:0,w:1},scale:{x:2,y:1,z:1}},
 });
 assert.equal(next.placementRevision,8);
 assert.equal(repo.snapshot().localTransform.position.x,-8);
 assert.equal(repo.snapshot().placementRevision,8);
 assert.equal(repo.snapshot().ownerId,"tumbo");
});

test("unauthorized relocation cannot modify canonical record",async()=>{
 const repo=repository(),before=repo.snapshot();
 await assert.rejects(()=>authorizeAnchorRelocation({
  repository:repo,objectId:"seal",principalId:"visitor",expectedPlacementRevision:7,
  nextLocalTransform:{position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0,w:1},scale:{x:2,y:1,z:1}},
 }),/OWNER_REQUIRED/);
 assert.deepEqual(repo.snapshot(),before);
});

test("stale concurrent writes allow one commit and reject the other",async()=>{
 const repo=repository();
 const proposal=position=>authorizeAnchorRelocation({
  repository:repo,objectId:"seal",principalId:"tumbo",expectedPlacementRevision:7,
  nextLocalTransform:{position,rotation:{x:0,y:0,z:0,w:1},scale:{x:2,y:1,z:1}},
 });
 const outcomes=await Promise.allSettled([
  proposal({x:-9,y:-2,z:-4}),proposal({x:-8,y:-2,z:-4}),
 ]);
 assert.equal(outcomes.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(outcomes.filter(x=>x.status==="rejected").length,1);
 assert.equal(repo.snapshot().placementRevision,8);
});

test("reload reads persisted canonical transform and the single placementRevision",async()=>{
 const repo=repository();
 await authorizeAnchorRelocation({repository:repo,objectId:"seal",principalId:"tumbo",expectedPlacementRevision:7,
  nextLocalTransform:{position:{x:-7,y:-2,z:-4},rotation:{x:0,y:0,z:0,w:1},scale:{x:2,y:1,z:1}}});
 const reloaded=await repo.get("seal");
 assert.equal(reloaded.localTransform.position.x,-7);
 assert.equal(reloaded.placementRevision,8);
});

test("legacy per-axis drift is accepted only through explicit safe adapter",()=>{
 const adapted=adaptLegacyAllowedDrift({
  objectId:"seal",parentObjectId:"gallery",ownerId:"tumbo",anchorId:"anchor:seal",
  anchorPosition:{x:-10,y:-2,z:-4},scale:{x:1,y:1,z:1},
  allowedDrift:{x:.02,y:.02,z:.02},
 });
 assert.equal(adapted.tolerance,.05);
 assert.throws(()=>adaptLegacyAllowedDrift({
  objectId:"seal",ownerId:"tumbo",anchorId:"a",anchorPosition:{x:0,y:0,z:0},
  scale:{x:1,y:1,z:1},allowedDrift:{x:.05,y:.05,z:.05},
 }),/exceeds canonical Euclidean/);
});
