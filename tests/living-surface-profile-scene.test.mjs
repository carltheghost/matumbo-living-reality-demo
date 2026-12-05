import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { buildRealityAssemblyScene } from '../src/render/reality-assembly-scene.js';
import { createRealityWorkspace } from '../src/domains/reality-workspace.js';
import { createLivingSurfaceMap, livingSurfaceClipPath, livingReadingProjection, readingFrameForLivingObject, resolveLivingTabPosition } from '../src/domains/living-surface-layout-engine.js';
import { realityObjectSurfaceEngine } from '../src/domains/reality-object-engine.js';
import { livingReadingInsets } from '../src/render/reality-assembly.js';

const profile={body:{width:3,height:1.8,depth:.25},contour:'polygon',coverage:.9,
  outline:[[-.5,0],[-.25,.5],[.25,.5],[.5,0],[.25,-.5],[-.25,-.5]]};

test('registered curved profiles keep the same machined body, advertised face and live skin',()=>{
  for(const contour of ['circle','cylinder']){
    const curved={body:{width:2,height:contour==='circle'?2:3,depth:2},contour};
    const scene=buildRealityAssemblyScene({THREE,parent:new THREE.Scene(),features:[
      {id:'curved',assemblyTier:'tab',initialTabShape:'custom-curved',surfaceProfiles:{'custom-curved':curved},sources:[]},
    ]});
    try{
      const node=scene.nodes.get('curved'),skin=createLivingSurfaceMap('custom-curved',{profile:curved}).primary;
      node.tabMesh.geometry.computeBoundingBox();
      assert.deepEqual(node.profileLayout.primarySurface.position,skin.position);
      assert.ok(Math.abs(node.tabMesh.geometry.boundingBox.max.z-(skin.position[2]-.018))<.00001);
      assert.ok(skin.position[2]<curved.body.depth/2);
      assert.throws(()=>createLivingSurfaceMap('custom-curved',{profile:curved,clearance:-1}),/clearance/);
    }finally{scene.destroy();}
  }
});

test('phone focus uses measured chrome and keeps the reading skin inside the free band',()=>{
  const viewportWidth=390,viewportHeight=844;
  const projection=livingReadingProjection({shape:'hex-archive',profile,viewportWidth,viewportHeight});
  const insets=livingReadingInsets({viewportHeight,projection,chromeRects:[{top:0,bottom:216},{top:620,bottom:844}]});
  assert.deepEqual(insets,{safeTop:224,safeBottom:232,safeSide:20});
  const frame=readingFrameForLivingObject({shape:'hex-archive',profile,viewportWidth,viewportHeight,
    approachScale:2.6,stretch:projection.stretch,...insets});
  assert.equal(frame.availableHeight,388);assert.equal(frame.capped,false);
  assert.ok(frame.targetYOffset>0);
  assert.deepEqual(livingReadingInsets({viewportHeight,projection,chromeRects:[{top:-100,bottom:-10}]}),
    {safeTop:projection.safeTop,safeBottom:projection.safeBottom,safeSide:projection.safeSide});
});

test('registered convex shape uses the existing scene, live face and workspace without replacing a neighbor',()=>{
  const profiles={archive:{'hex-archive':profile}};
  const objects=[{id:'archive',shape:'hex-archive',size:1,position:[0,0,0]},
    {id:'neighbor',shape:'sphere',size:1,position:[12,0,0],locked:true}];
  const workspace=createRealityWorkspace({objects,selectedId:'archive',shapeProfiles:profiles});
  const parent=new THREE.Scene(),targets=[];
  const scene=buildRealityAssemblyScene({THREE,parent,targets,features:[
    {id:'archive',assemblyTier:'tab',initialTabShape:'hex-archive',surfaceProfiles:profiles.archive,sources:[]},
    {id:'neighbor',assemblyTier:'tab',initialTabShape:'sphere',sources:[]},
  ]});
  try{
    scene.apply(workspace.timeline.getSnapshot());
    const node=scene.nodes.get('archive'),neighbor=scene.nodes.get('neighbor');
    const neighborMesh=neighbor.tabMesh,neighborPosition=neighbor.position.clone();
    assert.equal(node.shape,'hex-archive');
    assert.equal(node.tabMesh.name,'archive/spatial-tab/hex-archive');
    assert.equal(node.tabMesh.geometry.type,'ExtrudeGeometry');
    assert.deepEqual(node.profileLayout.bodyBounds,profile.body);
    const skin=realityObjectSurfaceEngine.wrapLayout('hex-archive',{profile})[0];
    assert.deepEqual(skin,createLivingSurfaceMap('hex-archive',{profile}).primary);
    assert.match(livingSurfaceClipPath('hex-archive',profile),/^polygon\(/);
    assert.equal(skin.position[2],node.profileLayout.primarySurface.position[2]);
    const oldGeometry=node.tabMesh.geometry;let disposed=false;
    oldGeometry.addEventListener('dispose',()=>{disposed=true;});
    scene.apply(workspace.timeline.configure('archive',{shape:'phone'}));
    assert.equal(node.shape,'phone');assert.equal(disposed,true);
    scene.apply(workspace.timeline.configure('archive',{shape:'hex-archive'}));
    assert.equal(node.shape,'hex-archive');
    assert.equal(neighbor.tabMesh,neighborMesh);assert.deepEqual(neighbor.position,neighborPosition);
    const preview=resolveLivingTabPosition('archive',[11,0,0],workspace.timeline.getSnapshot().objects,{shapeProfiles:profiles});
    const committed=workspace.timeline.move('archive',preview).objects.find(item=>item.id==='archive').position;
    assert.deepEqual(committed,preview);
    assert.deepEqual(workspace.timeline.getSnapshot().objects.find(item=>item.id==='neighbor').position,[12,0,0]);
    assert.doesNotMatch(workspace.timeline.exportHistory(),/"coverage"|"outline"|"body"/);
  }finally{scene.destroy();}
  assert.equal(parent.children.length,0);assert.equal(targets.length,0);
});

test('custom profile keeps finite native reading frames on phone, desktop and reduced-motion scene updates',()=>{
  for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}]){
    const projection=livingReadingProjection({shape:'hex-archive',profile,viewportWidth:viewport.width,viewportHeight:viewport.height});
    const frame=readingFrameForLivingObject({shape:'hex-archive',profile,size:1,approachScale:2.6,
      stretch:projection.stretch,viewportWidth:viewport.width,viewportHeight:viewport.height,
      safeTop:projection.safeTop,safeBottom:projection.safeBottom,safeSide:projection.safeSide});
    assert.ok(Number.isFinite(frame.distance)&&frame.distance>0);
    assert.equal(frame.capped,false);
    const face=createLivingSurfaceMap('hex-archive',{profile}).primary;
    const readable=realityObjectSurfaceEngine.compose({shape:'hex-archive',profile,worldScale:2.6*projection.stretch[0],
      verticalScale:2.6*projection.stretch[1],distance:frame.distance-face.position[2]*2.6,
      viewportWidth:viewport.width,viewportHeight:viewport.height});
    assert.equal(readable.textPx,16);assert.equal(readable.touchPx,44);assert.equal(readable.bodyMutation,false);
    assert.ok(readable.actualWidth<=frame.availableWidth+1&&readable.actualHeight<=frame.availableHeight+1);
  }
  const scene=buildRealityAssemblyScene({THREE,parent:new THREE.Scene(),features:[
    {id:'archive',assemblyTier:'tab',initialTabShape:'hex-archive',surfaceProfiles:{'hex-archive':profile},sources:[]},
  ]});
  try{
    scene.setLensMode(true);scene.focus('archive');
    scene.update(.016,100,{reducedMotion:true,cameraPosition:new THREE.Vector3(0,0,12),cameraDistance:12});
    const node=scene.nodes.get('archive');
    assert.equal(node.root.rotation.x,0);assert.equal(node.root.rotation.y,0);
    assert.ok(node.root.scale.toArray().every(Number.isFinite));
  }finally{scene.destroy();}
});
