import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {createRealityTimeline} from '../src/domains/reality-timeline.js';
import {buildRealityAssemblyScene} from '../src/render/reality-assembly-scene.js';
import {createAssemblyTrackingBridge} from '../src/render/assembly-tracking-bridge.js';

function fixture(){
  const parent=new THREE.Scene(),camera=new THREE.PerspectiveCamera(60,4/3,.1,1000);
  camera.position.set(0,0,12);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const owner=createRealityTimeline({objects:[{id:'contracts',shape:'cube',position:[0,0,0]},
    {id:'neighbor',shape:'sphere',position:[18,0,0],locked:true}]});
  const spatial=buildRealityAssemblyScene({THREE,parent,features:[
    {id:'contracts',assemblyTier:'tab',initialTabShape:'cube',initialPosition:[0,0,0],sources:[]},
    {id:'neighbor',assemblyTier:'tab',initialTabShape:'sphere',initialPosition:[18,0,0],sources:[]},
  ]});
  spatial.layer.visible=true;spatial.setActiveGroup('*');
  const update=()=>spatial.update(.1,0,{reducedMotion:true,cameraDistance:12,cameraPosition:camera.position});
  const restore=()=>{spatial.apply(owner.getSnapshot());update();};restore();
  const canvas={getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
  const controls={enabled:false},calls=[];let arrange=false,active=true;
  const bridge=createAssemblyTrackingBridge({THREE,canvas,camera,controls,spatial,
    documentRoot:{elementFromPoint:()=>canvas},getPanel:()=>null,getOwner:()=>owner,
    isActive:()=>active,getArrange:()=>arrange,setArrange:value=>{arrange=value;},
    select:id=>owner.select(id),
    previewFeature:(id,patch)=>{const state=owner.getSnapshot();spatial.apply({...state,objects:state.objects.map(row=>row.id===id?{...row,...patch}:row)});update();},
    commitFeature:(id,patch)=>owner.transform(id,patch),restore,
    activateFeature:id=>calls.push(id),activateSpace:id=>calls.push(id),
  });
  return {bridge,owner,spatial,parent,controls,calls,setActive:value=>{active=value;},dispose:()=>{bridge.destroy();spatial.destroy();}};
}

test('camera pinch selects the current native scene object without synthetic canvas input',()=>{
  const f=fixture();
  try{
    assert.equal(f.bridge.handle({type:'hover',x:.5,y:.5}).target.id,'contracts');
    f.bridge.handle({type:'down',x:.5,y:.5});f.bridge.handle({type:'up',x:.5,y:.5});
    assert.deepEqual(f.calls,['contracts']);assert.equal(f.owner.getSnapshot().frames.length,1);
  }finally{f.dispose();}
});

test('tracked position, scale and roll preview the same mesh and commit one owner frame',()=>{
  const f=fixture();
  try{
    const original=f.owner.getSnapshot(),mesh=f.spatial.nodes.get('contracts').tabMesh;
    const neighbor=f.spatial.nodes.get('neighbor').root.position.clone();
    f.bridge.setArrange(true);f.bridge.handle({type:'down',x:.5,y:.5});
    f.bridge.handle({type:'move',x:.55,y:.5});f.bridge.handle({type:'scale',x:.55,y:.5,factor:1.1});
    f.bridge.handle({type:'rotate',x:.55,y:.5,radians:.3});
    assert.deepEqual(f.owner.getSnapshot(),original);
    assert.equal(f.spatial.nodes.get('contracts').tabMesh,mesh);
    assert.equal(f.spatial.nodes.get('contracts').root.rotation.z,.3);
    f.bridge.handle({type:'up',x:.55,y:.5});
    const next=f.owner.getSnapshot();assert.equal(next.frames.length,2);assert.equal(next.objects[0].size,1.1);
    assert.deepEqual(next.objects[0].rotation,[0,0,.3]);assert.ok(next.objects[0].position[0]>0);
    assert.deepEqual(f.spatial.nodes.get('neighbor').root.position,neighbor);
    assert.equal(f.controls.enabled,false,'the previous control owner remains disabled after camera release');
  }finally{f.dispose();}
});

test('a proposed branch edit or inactive assembly cancels a held preview without overwriting the new owner state',()=>{
  const f=fixture();
  try{
    f.owner.propose('User proposal');f.bridge.setArrange(true);f.bridge.handle({type:'down',x:.5,y:.5});
    f.bridge.handle({type:'move',x:.55,y:.5});f.owner.configureMany([{id:'contracts',shape:'phone'}]);
    assert.equal(f.bridge.handle({type:'up',x:.55,y:.5}).reason,'owner-changed-or-read-only');
    assert.equal(f.owner.getSnapshot().objects[0].shape,'phone');
    assert.deepEqual(f.owner.getSnapshot().objects[0].position,[0,0,0]);
    f.setActive(false);assert.equal(f.bridge.handle({type:'down',x:.5,y:.5}).handled,false);
  }finally{f.dispose();}
});

test('bounded Home marker transforms retain native group nodes and original feature positions',()=>{
  const f=fixture();
  try{
    const group=[...f.spatial.groupParents.values()][0],root=group.root,source=f.owner.getSnapshot();
    f.spatial.setGroupTransform(group.id,{offset:[2,1,0],size:1.2,rotation:[0,0,.2]});
    f.spatial.update(.1,0,{reducedMotion:true,cameraDistance:12});
    assert.equal(group.root,root);assert.equal(group.root.scale.x,1.2);assert.equal(group.root.rotation.z,.2);
    assert.deepEqual(group.root.position.clone().sub(group.basePosition).toArray(),[2,1,0]);
    assert.deepEqual(f.owner.getSnapshot(),source);
    assert.throws(()=>f.spatial.setGroupTransform(group.id,{offset:[Infinity,0,0],size:1,rotation:[0,0,0]}),/bounded/);
  }finally{f.dispose();}
});
