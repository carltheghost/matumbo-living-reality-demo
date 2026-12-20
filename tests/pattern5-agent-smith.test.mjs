import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {buildAgentSmithRig} from '../src/render/agent-smith-rig.js';

function geometryBytes(meshes) {
  const unique = new Set(meshes.map(mesh => mesh.geometry));
  return [...unique].reduce((total, geo) =>
    total + Object.values(geo.attributes).reduce((n, a) => n + a.array.byteLength, 0)
    + (geo.index?.array.byteLength ?? 0), 0);
}

function assertSameRig(full, retained) {
  assert.equal(retained.pickMeshes.length, full.pickMeshes.length);
  assert.deepEqual(Object.keys(retained.joints), Object.keys(full.joints));
  full.group.updateMatrixWorld(true);
  retained.group.updateMatrixWorld(true);
  for (const [i, a] of full.pickMeshes.entries()) {
    const b = retained.pickMeshes[i];
    assert.equal(a.userData.smithPart, b.userData.smithPart);
    assert.equal(a.parent.name, b.parent.name);
    assert.deepEqual(a.matrixWorld.elements, b.matrixWorld.elements);
    assert.equal(a.material.color.getHex(), b.material.color.getHex());
    assert.equal(a.material.roughness, b.material.roughness);
    assert.equal(a.material.metalness, b.material.metalness);
    assert.equal(a.geometry.type, b.geometry.type);
    assert.deepEqual(a.geometry.parameters, b.geometry.parameters);
    assert.deepEqual(a.geometry.index.array, b.geometry.index.array);
    for (const key of Object.keys(a.geometry.attributes)) {
      assert.deepEqual(a.geometry.attributes[key].array, b.geometry.attributes[key].array);
    }
  }
}

test('pattern geometry is byte-exact and retains the named mesh, material, world transform and picking', () => {
  const full = buildAgentSmithRig(THREE);
  assert.equal(new Set(full.pickMeshes.map(m=>m.geometry)).size,full.pickMeshes.length,
    "default route remains full allocation until runtime gates pass");
  const retained = buildAgentSmithRig(THREE,{reusePatterns:true});
  try {
    assertSameRig(full, retained);
    assert.ok(geometryBytes(retained.pickMeshes) < geometryBytes(full.pickMeshes));
    // Unique skull stays unique. Eyes are independent objects but share exact local geometry.
    assert.equal(retained.pickMeshes.filter(mesh=>mesh.geometry===retained.headMesh.geometry).length,1);
    const [left,right]=retained.blinkers;
    assert.notEqual(left,right);assert.equal(left.geometry,right.geometry);
    assert.notEqual(left.position.x,right.position.x);
    // Compare actual raycast selection and depth in 3 views and multiple exact poses.
    for(let frame=0;frame<7;frame++){
      for(const rig of [full,retained]){
        rig.joints.head.rotation.y=Math.sin(frame*.4)*.35;
        rig.joints.leftArm.rotation.z=-.3*frame;
        rig.blinkers[0].scale.y=frame%2?.14:1.2;
        rig.group.updateMatrixWorld(true);
      }
      assertSameRig(full,retained);
      const ray=new THREE.Raycaster();
      const hits=(rig)=>ray.intersectObjects(rig.pickMeshes,false).map(hit=>[
        rig.pickMeshes.indexOf(hit.object),hit.distance,hit.point.toArray()]);
      for(const view of [-1,0,1]){
        for(let i=0;i<81;i++){
          const x=(i%9-4)*.115,y=.4+Math.floor(i/9)*.21;
          const origin=new THREE.Vector3(view*2+x,y,4);
          const target=new THREE.Vector3(x,y,0);
          ray.set(origin,target.sub(origin).normalize());
          assert.deepEqual(hits(retained),hits(full));
        }
      }
    }
  } finally {full.dispose();retained.dispose();}
});

test('prototype ownership is per rig and disposing one does not dispose its neighbor',()=>{
  const a=buildAgentSmithRig(THREE,{reusePatterns:true}),b=buildAgentSmithRig(THREE,{reusePatterns:true});
  const aGeos=new Set(a.pickMeshes.map(mesh=>mesh.geometry));
  const bGeos=new Set(b.pickMeshes.map(mesh=>mesh.geometry));
  let aDisposed=0,bDisposed=0;
  for(const geometry of aGeos){
    assert.ok(!bGeos.has(geometry));
    geometry.addEventListener('dispose',()=>aDisposed++);
  }
  for(const geometry of bGeos)geometry.addEventListener('dispose',()=>bDisposed++);
  a.dispose();a.dispose();
  assert.equal(aDisposed,aGeos.size);assert.equal(bDisposed,0);
  assert.ok(b.pickMeshes.every(mesh=>mesh.geometry.attributes.position.count>0));
  b.dispose();assert.equal(bDisposed,bGeos.size);
});
