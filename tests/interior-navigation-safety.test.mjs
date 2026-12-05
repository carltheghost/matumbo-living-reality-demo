import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../vendor/three-r179.1/build/three.module.js";
import { createObjectInteriorNavigation } from "../src/render/interior-navigation-safety.js";

function fixture({size=2,clearance=.08}={}) {
  const objectRoot=new THREE.Group();objectRoot.name="original-seal";
  const shell=new THREE.Mesh(new THREE.BoxGeometry(size,size,size),new THREE.MeshBasicMaterial());
  shell.userData.interiorOccluder=true;objectRoot.add(shell);
  const interiorRoot=new THREE.Group();interiorRoot.visible=false;objectRoot.add(interiorRoot);
  const marker=new THREE.Mesh(new THREE.SphereGeometry(.1),new THREE.MeshBasicMaterial());interiorRoot.add(marker);
  const camera=new THREE.PerspectiveCamera();camera.position.set(0,0,6);
  const controls={target:new THREE.Vector3(0,0,0),enabled:true,minDistance:1,maxDistance:100,update(){}};
  const bounds=new THREE.Box3(new THREE.Vector3(-size/2,-size/2,-size/2),new THREE.Vector3(size/2,size/2,size/2));
  const nav=createObjectInteriorNavigation({THREE,camera,controls,objectRoot,interiorRoot,bounds,clearance});
  return {objectRoot,shell,interiorRoot,marker,camera,controls,bounds,nav};
}

test("enter hides only designated occluding shell and exposes the supplied interior",()=>{
 const f=fixture();
 const before=f.camera.position.clone();
 assert.equal(f.nav.enter(),true);
 assert.equal(f.nav.active,true);
 assert.equal(f.shell.visible,false);
 assert.equal(f.interiorRoot.visible,true);
 assert.equal(f.marker.visible,true);
 assert.notDeepEqual(f.camera.position.toArray(),before.toArray());
 f.nav.exit();
 assert.equal(f.shell.visible,true);
 assert.equal(f.interiorRoot.visible,false);
 assert.deepEqual(f.camera.position.toArray(),before.toArray());
 assert.equal(f.controls.enabled,true);
});

test("interior translation remains inside clearance bounds even with oversized movement",()=>{
 const f=fixture();
 f.nav.enter();
 assert.equal(f.nav.move(new THREE.Vector3(100,-100,100)),true);
 const p=f.nav.getSnapshot().localPosition;
 assert.ok(p[0] <= .92 && p[0] >= -.92);
 assert.ok(p[1] <= .92 && p[1] >= -.92);
 assert.ok(p[2] <= .92 && p[2] >= -.92);
 f.nav.exit();
});

test("exit restores camera orientation, target, controls and distance limits exactly",()=>{
 const f=fixture();f.camera.rotation.set(.2,.4,.1);f.controls.target.set(1,2,3);f.controls.enabled=false;f.controls.minDistance=2;f.controls.maxDistance=40;
 const pos=f.camera.position.clone(),quat=f.camera.quaternion.clone(),target=f.controls.target.clone();
 f.nav.enter();f.nav.move(new THREE.Vector3(.2,.1,-.2));f.nav.exit();
 assert.deepEqual(f.camera.position.toArray(),pos.toArray());
 assert.deepEqual(f.camera.quaternion.toArray(),quat.toArray());
 assert.deepEqual(f.controls.target.toArray(),target.toArray());
 assert.equal(f.controls.enabled,false);assert.equal(f.controls.minDistance,2);assert.equal(f.controls.maxDistance,40);
});

test("tiny interiors and clearance-collapsed interiors fail closed",()=>{
 const objectRoot=new THREE.Group(),interiorRoot=new THREE.Group(),camera=new THREE.PerspectiveCamera(),controls={target:new THREE.Vector3(),enabled:true};
 const tinyBounds=new THREE.Box3(new THREE.Vector3(-.025,-.025,-.025),new THREE.Vector3(.025,.025,.025));
 assert.throws(()=>createObjectInteriorNavigation({THREE,camera,controls,objectRoot,interiorRoot,bounds:tinyBounds}),/Interior is too small/);
 const normalBounds=new THREE.Box3(new THREE.Vector3(-1,-1,-1),new THREE.Vector3(1,1,1));
 assert.throws(()=>createObjectInteriorNavigation({THREE,camera,controls,objectRoot,interiorRoot,bounds:normalBounds,clearance:1}),/clearance consumes/);
});

test("repeated enter and exit are idempotent and destroy restores geometry",()=>{
 const f=fixture();
 assert.equal(f.nav.enter(),true);assert.equal(f.nav.enter(),false);
 assert.equal(f.nav.exit(),true);assert.equal(f.nav.exit(),false);
 assert.equal(f.nav.enter(),true);f.nav.destroy();
 assert.equal(f.nav.active,false);assert.equal(f.shell.visible,true);
 assert.equal(f.nav.enter(),false);
});

test("invalid/non-finite movement cannot poison the interior camera",()=>{
 const f=fixture();f.nav.enter();const before=f.camera.position.clone();
 assert.equal(f.nav.move(new THREE.Vector3(NaN,0,0)),false);
 assert.deepEqual(f.camera.position.toArray(),before.toArray());
});
