import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBounds, planInsideView, createInsideNavigation } from "../src/render/inside-navigation.js";

class Vec3 {
  constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}
  clone(){return new Vec3(this.x,this.y,this.z);}
  copy(v){this.x=v.x;this.y=v.y;this.z=v.z;return this;}
  toArray(){return [this.x,this.y,this.z];}
}
const bounds={min:[-5,-3,-4],max:[5,3,4]};
test("normalizes bounds and rejects zero-volume, inverted or non-finite objects",()=>{
  assert.deepEqual(normalizeBounds(bounds).size,[10,6,8]);
  assert.throws(()=>normalizeBounds({min:[0,0,0],max:[0,1,1]}),/positive volume/);
  assert.throws(()=>normalizeBounds({min:[2,0,0],max:[1,1,1]}),/positive volume/);
  assert.throws(()=>normalizeBounds({min:[0,0,NaN],max:[1,1,1]}),/finite/);
});
test("plans inside camera poses for all six faces and center",()=>{
  for(const entry of ["front","back","left","right","top","bottom","center"]){
    const plan=planInsideView(bounds,{entry});
    assert.equal(plan.entry,entry);
    assert.ok(plan.position.every(Number.isFinite));
    assert.ok(plan.target.every(Number.isFinite));
    assert.ok(plan.near>0 && plan.far>plan.near);
    assert.ok(plan.position.every((v,i)=>v>=bounds.min[i]&&v<=bounds.max[i]));
  }
});
test("clamps untrusted ratios and rejects unknown entry faces",()=>{
  const plan=planInsideView(bounds,{depthRatio:99,marginRatio:-5,verticalRatio:99});
  assert.ok(plan.margin>0);
  assert.throws(()=>planInsideView(bounds,{entry:"outside"}),/Unknown interior entry/);
  assert.throws(()=>planInsideView(bounds,{depthRatio:Infinity}),/finite/);
});
test("enters selected object interior and restores exact outside camera state",()=>{
  const camera={position:new Vec3(0,0,20),near:.1,far:220,zoom:1,updateProjectionMatrix(){this.updated=true;}};
  const controls={target:new Vec3(0,0,0),minDistance:7,maxDistance:65,update(){this.updated=true;}};
  const changes=[];
  const nav=createInsideNavigation({camera,controls,getWorldBounds:()=>bounds,resolveObject:id=>({id}),onChange:x=>changes.push(x)});
  const result=nav.enter("seal-coin",{entry:"front"});
  assert.equal(result.objectId,"seal-coin");
  assert.equal(nav.getSnapshot().inside,true);
  assert.ok(camera.position.z<bounds.max[2]);
  assert.throws(()=>nav.enter("nested"),/Exit the current interior/);
  assert.equal(nav.exit(),true);
  assert.deepEqual(camera.position.toArray(),[0,0,20]);
  assert.deepEqual(controls.target.toArray(),[0,0,0]);
  assert.equal(camera.near,.1);assert.equal(camera.far,220);
  assert.equal(controls.minDistance,7);assert.equal(controls.maxDistance,65);
  assert.equal(nav.exit(),false);
  assert.deepEqual(changes.map(x=>x.state),["inside","outside"]);
});
test("refuses stale/missing object resolution before moving the camera",()=>{
  const camera={position:new Vec3(0,0,20),near:.1,far:220,zoom:1};
  const controls={target:new Vec3(),minDistance:7,maxDistance:65};
  const nav=createInsideNavigation({camera,controls,getWorldBounds:()=>bounds,resolveObject:()=>null});
  assert.throws(()=>nav.enter("deleted-object"),/does not exist/);
  assert.deepEqual(camera.position.toArray(),[0,0,20]);
});
