import assert from "node:assert/strict";
import { test } from "node:test";
import { createWorldMovement } from "../src/render/world-movement.js";

class Vector3 {
  constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}
  toArray(){return [this.x,this.y,this.z];}
  clone(){return new Vector3(this.x,this.y,this.z);}
  copy(v){this.x=v.x;this.y=v.y;this.z=v.z;return this;}
  add(v){this.x+=v.x;this.y+=v.y;this.z+=v.z;return this;}
  sub(v){this.x-=v.x;this.y-=v.y;this.z-=v.z;return this;}
  addScaledVector(v,s){this.x+=v.x*s;this.y+=v.y*s;this.z+=v.z*s;return this;}
  multiplyScalar(s){this.x*=s;this.y*=s;this.z*=s;return this;}
  length(){return Math.hypot(this.x,this.y,this.z);}
  lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z;}
  normalize(){const n=this.length()||1;return this.multiplyScalar(1/n);}
  crossVectors(a,b){this.x=a.y*b.z-a.z*b.y;this.y=a.z*b.x-a.x*b.z;this.z=a.x*b.y-a.y*b.x;return this;}
  setFromSpherical(s){this.x=-Math.sin(s.phi)*Math.sin(s.theta)*s.radius;this.y=Math.cos(s.phi)*s.radius;this.z=-Math.sin(s.phi)*Math.cos(s.theta)*s.radius;return this;}
  setFromMatrixColumn(){return this.set(1,0,0);}
}
class Spherical {
  setFromVector3(v){this.radius=v.length();this.phi=Math.acos(v.y/(this.radius||1));this.theta=Math.atan2(v.x,v.z);return this;}
}
class Raycaster {
  constructor(){this.near=0;this.far=Infinity;this.hits=[];}
  set(origin,direction){this.origin=origin.clone();this.direction=direction.clone();}
  intersectObjects(objects){return objects.length ? [{distance:0.1}] : this.hits;}
}
const THREE={Vector3,Spherical,Raycaster};
function harness({collision=false,sessionId="session:test",now}={}){
  const camera={
    position:new Vector3(0,2,0),
    quaternion:{x:0,y:0,z:0,w:1},
    up:new Vector3(0,1,0),
    matrix:{},
    getWorldDirection(out){return out.set(0,0,-1);},
  };
  const handlers=new Map();
  const controls={
    target:new Vector3(0,2,-1),enabled:true,minDistance:1,maxDistance:100,
    addEventListener(type,fn){handlers.set(type,fn);},
    removeEventListener(type){handlers.delete(type);},
    update(){},
    fire(type){handlers.get(type)?.();}
  };
  const documentRoot={activeElement:null,body:null,addEventListener(){},removeEventListener(){}};
  const movement=createWorldMovement({
    THREE,camera,controls,documentRoot,
    getColliders:()=>collision?[{solid:true}]:[],
    getObjectIndex:()=>({worldVersion:"test-v1",objectIds:new Set(["object:verified","object:child"])}),
    worldId:"world:test",worldVersion:"test-v1",sessionId,presenterId:"phone:test",now,
  });
  return {camera,controls,movement};
}

test("walk mode translates the existing camera and controls target together",()=>{
  const {camera,controls,movement}=harness();
  movement.setMode("walk");
  assert.equal(controls.enabled,false);
  const beforeTarget=controls.target.clone();
  assert.equal(movement.move({x:0,y:0,z:1},0.2),true);
  assert.ok(camera.position.z<0,"forward movement follows the camera's forward vector");
  assert.equal(camera.position.y,0.38);
  assert.equal(controls.target.z-beforeTarget.z,camera.position.z);
  assert.equal(movement.getLivePose().avatarPosition.z,camera.position.z);
  movement.destroy();
});

test("fly mode supports vertical movement and preserves camera offset",()=>{
  const {camera,controls,movement}=harness();
  movement.setMode("fly");
  const before=camera.position.clone();
  assert.equal(movement.move({x:0,y:1,z:0},0.1),true);
  assert.ok(camera.position.y>before.y);
  assert.ok(controls.target.y>2);
  movement.destroy();
});

test("teleport moves the same camera and target without constructing another world",()=>{
  const {camera,controls,movement}=harness();
  assert.equal(movement.teleport({x:8,y:4,z:-6}),true);
  assert.deepEqual([camera.position.x,camera.position.y,camera.position.z],[8,4,-6]);
  assert.deepEqual([controls.target.x,controls.target.y,controls.target.z],[8,4,-7]);
  assert.equal(movement.getSnapshot().reason,"teleport");
  assert.equal(movement.getSnapshot().viewContext.schema,"matumbo.view-context/v1");
  movement.destroy();
});

test("walk teleport snaps to configured floor height",()=>{
  const {camera,movement}=harness();
  assert.equal(movement.teleport({x:2,y:99,z:3},{mode:"walk"}),true);
  assert.equal(camera.position.y,0.38);
  movement.destroy();
});

test("collision blocks movement and teleport without mutating the camera",()=>{
  const {camera,movement}=harness({collision:true});
  movement.setMode("fly");
  const before=camera.position.clone();
  assert.equal(movement.move({x:0,y:0,z:1},0.2),false);
  assert.equal(movement.teleport({x:10,y:4,z:10}),false);
  assert.deepEqual([camera.position.x,camera.position.y,camera.position.z],[before.x,before.y,before.z]);
  movement.destroy();
});

test("orbit mode retains existing OrbitControls and publishes camera changes",()=>{
  const {controls,movement}=harness();
  const updates=[];
  const unsubscribe=movement.subscribe("view",event=>updates.push(event.detail));
  movement.setMode("orbit");
  controls.fire("change");
  assert.ok(updates.length>=1);
  assert.equal(controls.enabled,true);
  unsubscribe();
  movement.destroy();
});

test("six independent lens subscribers receive coalesced view context updates",()=>{
  const {movement}=harness();
  const received=new Map();
  const stops=["lens-a","lens-b","lens-c","lens-d","lens-e","lens-f"].map(id=>
    movement.subscribeLens(id,event=>received.set(id,event.context.viewRevision))
  );
  movement.setMode("fly");
  movement.move({x:1,y:0,z:0},0.1);
  assert.equal(received.size,6);
  assert.ok([...received.values()].every(value=>value===2));
  stops.forEach(stop=>stop());
  movement.destroy();
});

test("selected-object context is synchronized without mutating world objects",()=>{
  const {movement}=harness();
  const events=[];
  movement.subscribe("view",event=>events.push(event.detail.view.selectedObjectId));
  movement.setSelectedObjectId("object:verified");
  assert.equal(events.at(-1),"object:verified");
  assert.equal(movement.getSnapshot().view.worldMutation,false);
  assert.equal(movement.getSnapshot().viewContext.schema,"matumbo.view-context/v1");
  assert.equal(movement.getSnapshot().viewContext.selectedObjectId,"object:verified");
  movement.destroy();
});

test("mode changes reject unknown movement modes",()=>{
  const {movement}=harness();
  assert.throws(()=>movement.setMode("teleport"),/unsupported movement mode/);
  movement.destroy();
});

test("destroy removes listeners and stops subsequent movement updates",()=>{
  const {camera,controls,movement}=harness();
  movement.setMode("fly");
  movement.destroy();
  const before=camera.position.clone();
  assert.equal(movement.move({x:1,y:0,z:0},0.1),false);
  controls.fire("change");
  assert.deepEqual([camera.position.x,camera.position.y,camera.position.z],[before.x,before.y,before.z]);
});

test("subscribers receive the initial pinned snapshot before later ordered updates",()=>{
  const {movement}=harness();
  const received=[];
  const stop=movement.subscribeLens("lens-one",event=>received.push(event.context));
  assert.equal(received[0].viewContext.schema,"matumbo.view-context/v1");
  assert.equal(received[0].viewContext.viewRevision,1);
  movement.setMode("fly");
  assert.equal(received.at(-1).viewUpdate.baseRevision,1);
  assert.equal(received.at(-1).viewUpdate.viewRevision,2);
  stop();
  movement.destroy();
});

test("teleports to a canonical object only when it belongs to the pinned world version",()=>{
  const {camera,movement}=harness();
  assert.equal(movement.teleportToObject("object:verified",()=>({x:4,y:2,z:-3})),true);
  assert.deepEqual([camera.position.x,camera.position.y,camera.position.z],[4,3.2,0]);
  assert.throws(()=>movement.teleportToObject("object:foreign",()=>({x:0,y:0,z:0})),/pinned world version/);
  movement.destroy();
});

test("each local movement instance receives an isolated session identifier",()=>{
  const first=harness({sessionId:null});
  const second=harness({sessionId:null});
  assert.notEqual(first.movement.getSnapshot().sessionId,second.movement.getSnapshot().sessionId);
  first.movement.destroy();
  second.movement.destroy();
});

test("external canonical camera motion is coalesced into the shared view context",async()=>{
  const {camera,movement}=harness();
  camera.position.set(6,7,8);
  assert.equal(movement.syncFromRenderer("camera-tween"),true);
  assert.deepEqual(movement.getLivePose().avatarPosition,{x:6,y:7,z:8});
  assert.deepEqual(movement.getLivePose().avatarOrientation,{x:0,y:0,z:0,w:1});
  await new Promise((resolve)=>setTimeout(resolve,90));
  movement.update(1/60);
  assert.equal(movement.getSnapshot().reason,"camera-tween");
  movement.destroy();
});

test("coalesces rapid locomotion into bounded lens updates",async()=>{
  const {movement}=harness();
  const revisions=[];
  const stop=movement.subscribeLens("bounded-lens",event=>revisions.push(event.context.viewRevision));
  movement.setMode("fly");
  for(let i=0;i<8;i++) movement.move({x:1,y:0,z:0},0.01);
  await new Promise((resolve)=>setTimeout(resolve,90));
  movement.update(1/60);
  assert.deepEqual(revisions,[1,2,3]);
  stop();
  movement.destroy();
});

test("enters and exits a canonical object interior with smooth camera transitions",()=>{
  const {camera,controls,movement}=harness();
  const exterior=[camera.position.x,camera.position.y,camera.position.z];
  assert.equal(movement.enterInterior({
    objectId:"object:verified",
    entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:0.5},
    solids:[],
    durationMs:200,
  }),true);
  assert.equal(movement.isInsideObject,true);
  assert.equal(movement.interiorObjectId,"object:verified");
  for(let i=0;i<4;i++) movement.update(0.05);
  assert.ok(Math.abs(camera.position.z-0.5)<1e-6);
  assert.equal(controls.enabled,true);
  assert.equal(movement.exitInterior({solids:[],durationMs:200}),true);
  for(let i=0;i<4;i++) movement.update(0.05);
  assert.deepEqual([camera.position.x,camera.position.y,camera.position.z],exterior);
  assert.equal(movement.isInsideObject,false);
  assert.equal(movement.interiorObjectId,null);
  movement.destroy();
});

test("sparse frames finish root and nested navigation on elapsed time while retaining the original camera",()=>{
  let now=1000;
  const {camera,controls,movement}=harness({now:()=>now});
  const exterior=camera.position.toArray(),outsideTarget=controls.target.toArray();
  const events=[];
  for(const type of ["interior-entered","nested-interior-entered","nested-interior-exited","interior-exited"])
    movement.subscribe(type,()=>events.push(type));
  const step=milliseconds=>{now+=milliseconds;movement.update(.035);};
  assert.equal(movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:2},target:{x:0,y:2,z:1},durationMs:900}),true);
  step(300);step(300);
  assert.deepEqual(events,[],"a partial flight must not commit early");
  step(300);
  assert.deepEqual(events,["interior-entered"]);
  assert.deepEqual(camera.position.toArray(),[0,2,2]);
  assert.equal(movement.enterNestedInterior({objectId:"object:child",entry:{x:0,y:2,z:3},
    inside:{x:0,y:2,z:4},target:{x:0,y:2,z:3},durationMs:900}),true);
  step(900);
  assert.equal(movement.interiorDepth,2);
  assert.equal(movement.exitNestedInterior({durationMs:650}),true);
  step(650);
  assert.equal(movement.interiorDepth,1);
  assert.deepEqual(camera.position.toArray(),[0,2,2]);
  assert.equal(movement.exitInterior({durationMs:760}),true);
  step(760);
  assert.deepEqual(events,["interior-entered","nested-interior-entered","nested-interior-exited","interior-exited"]);
  assert.deepEqual(camera.position.toArray(),exterior);
  assert.deepEqual(controls.target.toArray(),outsideTarget);
  assert.equal(controls.enabled,true);
  movement.destroy();
});

test("reduced motion completes within 160 ms even when the host scales its decorative animation delta",()=>{
  let now=0;
  const {camera,movement}=harness({now:()=>now});
  let entered=0;
  movement.subscribe("interior-entered",()=>entered++);
  movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:2},durationMs:900,reducedMotion:true});
  now=80;movement.update(.035*.22);
  assert.equal(entered,0);
  now=160;movement.update(.035*.22);
  assert.equal(entered,1);
  assert.deepEqual(camera.position.toArray(),[0,2,2]);
  movement.destroy();
});

test("the first resumed frame completes an active flight but cannot resurrect a cancelled flight",()=>{
  let now=0;
  const {camera,movement}=harness({now:()=>now});
  const exterior=camera.position.toArray(),shell={visible:true};
  let entered=0;
  movement.subscribe("interior-entered",()=>entered++);
  const enter=()=>movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:2},occluders:[shell],durationMs:900});
  assert.equal(enter(),true);
  now=3000;movement.update(0);
  assert.equal(entered,1);
  assert.equal(movement.rollbackInteriorEntry(),true);
  assert.deepEqual(camera.position.toArray(),exterior);
  assert.equal(enter(),true);
  now=3300;movement.update(.035);
  assert.equal(movement.cancelInteriorTransition(),true);
  now=9000;movement.update(.035);
  assert.equal(entered,1);
  assert.equal(movement.isInsideObject,false);
  assert.equal(shell.visible,true);
  assert.deepEqual(camera.position.toArray(),exterior);
  assert.equal(enter(),true);
  movement.update(.035);
  assert.equal(entered,1,"a new flight must have its own clock origin");
  movement.destroy();
});

test("rejects entry through a solid ring while allowing the central aperture",()=>{
  const {movement}=harness();
  const ring=[{x:0,y:2,z:0.5,radius:0.4}];
  assert.equal(movement.enterInterior({
    objectId:"object:verified",
    entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:0},
    solids:ring,
    clearanceRadius:0.18,
  }),false);
  assert.equal(movement.isInsideObject,false);
  assert.equal(movement.enterInterior({
    objectId:"object:verified",
    entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:0},
    solids:[{x:2.4,y:0,z:0.5,radius:0.24}],
    clearanceRadius:0.18,
  }),true);
  movement.destroy();
});

test("rejects interior navigation for an object outside the pinned world",()=>{
  const {movement}=harness();
  assert.throws(()=>movement.enterInterior({
    objectId:"object:foreign",
    entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:0},
  }),/pinned world version/);
  movement.destroy();
});

test("interior orbit cannot cross declared solid ring geometry",()=>{
  const {camera,controls,movement}=harness();
  const solids=[{x:0.5,y:2,z:0,radius:0.35}];
  assert.equal(movement.enterInterior({
    objectId:"object:verified",
    entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:0},
    solids,
    clearanceRadius:0.12,
    durationMs:100,
  }),true);
  movement.update(0.05); movement.update(0.05);
  const before=camera.position.clone();
  camera.position.set(0.5,2,0);
  controls.fire("change");
  assert.deepEqual([camera.position.x,camera.position.y,camera.position.z],[before.x,before.y,before.z]);
  movement.destroy();
});

test("failed interior exit through solid geometry keeps viewer inside",()=>{
  const {movement}=harness();
  assert.equal(movement.enterInterior({
    objectId:"object:verified",
    entry:{x:0,y:2,z:1},
    inside:{x:0,y:2,z:0},
    solids:[],
    durationMs:100,
  }),true);
  movement.update(0.05); movement.update(0.05);
  assert.equal(movement.exitInterior({
    solids:[{x:0,y:2,z:0.5,radius:0.8}],
    clearanceRadius:0.18,
  }),false);
  assert.equal(movement.isInsideObject,true);
  movement.destroy();
});

test("interior mode rejects exterior movement and preserves the exit route",()=>{
  const {movement}=harness();
  assert.equal(movement.enterInterior({
    objectId:"object:verified",entry:{x:0,y:2,z:1},inside:{x:0,y:2,z:0},
    solids:[],durationMs:100,
  }),true);
  movement.update(0.05); movement.update(0.05);
  assert.equal(movement.mode,"interior");
  assert.equal(movement.move({x:1,y:0,z:0},0.1),false);
  assert.equal(movement.teleport({x:4,y:2,z:4}),false);
  assert.equal(movement.setMode("fly"),false);
  assert.equal(movement.exitInterior({solids:[],durationMs:100}),true);
  movement.update(0.05); movement.update(0.05);
  assert.equal(movement.mode,"orbit");
  movement.destroy();
});

test("nested interior dive and return preserve the same camera and exterior snapshot",()=>{
  const {camera,controls,movement}=harness();
  const exterior=camera.position.clone();
  assert.equal(movement.enterInterior({
    objectId:"object:verified",entry:{x:0,y:2,z:1},inside:{x:0,y:2,z:2},
    target:{x:0,y:2,z:1},solids:[],durationMs:1,reducedMotion:true,
  }),true);
  movement.update(0.05);
  assert.equal(movement.isInsideObject,true);
  assert.equal(movement.interiorDepth,1);
  assert.equal(movement.enterNestedInterior({
    objectId:"object:child",entry:{x:0,y:2,z:3},inside:{x:0,y:2,z:4},
    target:{x:0,y:2,z:3},solids:[],durationMs:1,reducedMotion:true,
  }),true);
  movement.update(0.05);
  assert.equal(movement.interiorObjectId,"object:child");
  assert.equal(movement.interiorDepth,2);
  assert.equal(movement.exitNestedInterior({durationMs:1,reducedMotion:true}),true);
  movement.update(0.05);
  assert.equal(movement.interiorObjectId,"object:verified");
  assert.equal(movement.interiorDepth,1);
  assert.equal(movement.exitInterior({solids:[],durationMs:1,reducedMotion:true}),true);
  movement.update(0.05);
  assert.equal(movement.isInsideObject,false);
  assert.deepEqual([camera.position.x,camera.position.y,camera.position.z],[exterior.x,exterior.y,exterior.z]);
  assert.equal(controls.enabled,true);
  movement.destroy();
});

test("inside movement is collision bounded and translates the same camera target",()=>{
  const {camera,controls,movement}=harness();
  movement.enterInterior({
    objectId:"object:verified",entry:{x:0,y:2,z:1},inside:{x:0,y:2,z:2},
    target:{x:0,y:2,z:1},solids:[],durationMs:1,reducedMotion:true,
  });
  movement.update(0.05);
  const before=camera.position.clone();
  assert.equal(movement.moveInside({x:0.2,y:0,z:0}),true);
  assert.equal(camera.position.x,before.x+0.2);
  assert.equal(controls.target.x,before.x+0.2);
  movement.destroy();
});

test("root exit restores the exact camera projection, orientation, OrbitControls state and designated occluders",()=>{
 const {camera,controls,movement}=harness();
 camera.quaternion={x:.1,y:.2,z:.3,w:.9,set(x,y,z,w){this.x=x;this.y=y;this.z=z;this.w=w;}};
 for(const key of ["x","y","z","w"])camera.quaternion[key]/=Math.sqrt(.95);
 camera.zoom=1.7;camera.near=.15;camera.far=1200;camera.fov=52;camera.aspect=1.6;
 camera.updateProjectionMatrix=()=>{camera.projectionUpdates=(camera.projectionUpdates??0)+1;};
 controls.enabled=false;controls.minDistance=2;controls.maxDistance=70;controls.minZoom=.4;controls.maxZoom=3;
 controls.enableRotate=false;controls.enablePan=true;controls.enableZoom=false;controls.enableDamping=true;controls.dampingFactor=.18;
 const before={position:camera.position.clone(),quaternion:{...camera.quaternion},up:camera.up.clone(),zoom:camera.zoom,near:camera.near,far:camera.far,
  fov:camera.fov,aspect:camera.aspect,target:controls.target.clone(),enabled:controls.enabled,minDistance:controls.minDistance,
  maxDistance:controls.maxDistance,minZoom:controls.minZoom,maxZoom:controls.maxZoom,enableRotate:controls.enableRotate,
  enablePan:controls.enablePan,enableZoom:controls.enableZoom,enableDamping:controls.enableDamping,dampingFactor:controls.dampingFactor};
 const shell={visible:true};
 assert.equal(movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},inside:{x:0,y:2,z:2},
  target:{x:0,y:2,z:1},solids:[],occluders:[shell],durationMs:1,reducedMotion:true}),true);
 movement.update(.05);assert.equal(shell.visible,false);
 camera.position.set(8,9,10);camera.quaternion.set(0,0,0,1);camera.zoom=4;camera.near=.5;camera.far=500;
 controls.target.set(7,8,9);controls.enabled=true;controls.minDistance=.1;controls.maxDistance=4;
 controls.minZoom=.1;controls.maxZoom=10;controls.enableRotate=true;controls.enablePan=false;controls.enableZoom=true;
 assert.equal(movement.exitInterior({solids:[],durationMs:1,reducedMotion:true}),true);
 movement.update(.05);
 assert.equal(shell.visible,true);
 assert.deepEqual(camera.position.toArray(),before.position.toArray());
 assert.deepEqual(camera.quaternion,before.quaternion);
 assert.deepEqual(camera.up.toArray(),before.up.toArray());
 for(const key of ["zoom","near","far","fov","aspect"])assert.equal(camera[key],before[key]);
 assert.deepEqual(controls.target.toArray(),before.target.toArray());
 for(const key of ["enabled","minDistance","maxDistance","minZoom","maxZoom","enableRotate","enablePan","enableZoom","enableDamping","dampingFactor"])
  assert.equal(controls[key],before[key]);
 movement.destroy();
});

test("nested return restores parent observer state and only the child occluder",()=>{
 const {camera,controls,movement}=harness();
 const parentShell={visible:true},childShell={visible:true};
 movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},inside:{x:0,y:2,z:2},
  target:{x:0,y:2,z:1},solids:[],occluders:[parentShell],durationMs:1,reducedMotion:true});
 movement.update(.05);
 camera.quaternion={x:.2,y:.1,z:0,w:.95,set(x,y,z,w){Object.assign(this,{x,y,z,w});}};
 for(const key of ["x","y","z","w"])camera.quaternion[key]/=Math.sqrt(.9525);
 camera.zoom=2.2;controls.target.set(1,2,3);controls.minDistance=.3;controls.maxDistance=9;
 const parent={position:camera.position.clone(),quaternion:{...camera.quaternion},zoom:camera.zoom,target:controls.target.clone(),
  minDistance:controls.minDistance,maxDistance:controls.maxDistance};
 movement.enterNestedInterior({objectId:"object:child",entry:{x:0,y:2,z:3},inside:{x:0,y:2,z:4},
  target:{x:0,y:2,z:3},solids:[],occluders:[childShell],durationMs:1,reducedMotion:true});
 movement.update(.05);
 assert.equal(parentShell.visible,false);assert.equal(childShell.visible,false);
 camera.zoom=5;controls.target.set(9,9,9);
 movement.exitNestedInterior({durationMs:1,reducedMotion:true});movement.update(.05);
 assert.equal(movement.interiorObjectId,"object:verified");
 assert.equal(parentShell.visible,false);assert.equal(childShell.visible,true);
 assert.deepEqual(camera.position.toArray(),parent.position.toArray());
 assert.deepEqual(camera.quaternion,parent.quaternion);assert.equal(camera.zoom,parent.zoom);
 assert.deepEqual(controls.target.toArray(),parent.target.toArray());
 assert.equal(controls.minDistance,parent.minDistance);assert.equal(controls.maxDistance,parent.maxDistance);
 movement.exitInterior({solids:[],durationMs:1,reducedMotion:true});movement.update(.05);
 assert.equal(parentShell.visible,true);movement.destroy();
});

test("destroy during an active interior restores the exterior camera and occluder state",()=>{
 const {camera,controls,movement}=harness();
 const shell={visible:true};const position=camera.position.clone();const target=controls.target.clone();
 movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},inside:{x:0,y:2,z:2},
  target:{x:0,y:2,z:1},solids:[],occluders:[shell],durationMs:1,reducedMotion:true});
 movement.update(.05);assert.equal(shell.visible,false);
 movement.destroy();
 assert.equal(shell.visible,true);assert.equal(movement.isInsideObject,false);
 assert.deepEqual(camera.position.toArray(),position.toArray());assert.deepEqual(controls.target.toArray(),target.toArray());
});

test("cancelled root entry restores exact exterior observer, controls and occluders",()=>{
 const {camera,controls,movement}=harness();
 const shell={visible:true};
 const before={position:camera.position.clone(),target:controls.target.clone(),enabled:controls.enabled,
  minDistance:controls.minDistance,maxDistance:controls.maxDistance};
 assert.equal(movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},
  inside:{x:0,y:2,z:2},target:{x:0,y:2,z:1},solids:[],occluders:[shell],durationMs:5000}),true);
 assert.equal(shell.visible,false);
 assert.equal(movement.cancelInteriorTransition(),true);
 assert.equal(movement.isInsideObject,false);
 assert.equal(shell.visible,true);
 assert.deepEqual(camera.position.toArray(),before.position.toArray());
 assert.deepEqual(controls.target.toArray(),before.target.toArray());
 assert.equal(controls.enabled,before.enabled);
 assert.equal(controls.minDistance,before.minDistance);
 assert.equal(controls.maxDistance,before.maxDistance);
 movement.destroy();
});

test("cancelled exit restores the exact inside observer and keeps hierarchy active",()=>{
 const {camera,controls,movement}=harness();
 movement.enterInterior({objectId:"object:verified",entry:{x:0,y:2,z:1},
  inside:{x:0,y:2,z:2},target:{x:0,y:2,z:1},solids:[],durationMs:1,reducedMotion:true});
 movement.update(.05);
 const inside={position:camera.position.clone(),target:controls.target.clone()};
 assert.equal(movement.exitInterior({solids:[],durationMs:5000}),true);
 assert.equal(movement.cancelInteriorTransition(),true);
 assert.equal(movement.isInsideObject,true);
 assert.equal(movement.interiorObjectId,"object:verified");
 assert.deepEqual(camera.position.toArray(),inside.position.toArray());
 assert.deepEqual(controls.target.toArray(),inside.target.toArray());
 movement.destroy();
});

test("silent selection commit advances ViewContext revision without publishing a competing frame",()=>{
 const {movement}=harness();let views=0;
 movement.subscribe("view",()=>views++);
 views=0; // subscribe immediately replays the current view; measure only this commit.
 const before=movement.getSnapshot().viewRevision;
 movement.setSelectedObjectId("object:child",{publishChange:false});
 const after=movement.getSnapshot();
 assert.equal(after.viewRevision,before+1);
 assert.equal(after.viewContext.selectedObjectId,"object:child");
 assert.equal(views,0);
 movement.destroy();
});
