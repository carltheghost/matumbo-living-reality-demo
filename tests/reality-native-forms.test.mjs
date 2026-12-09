import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {REALITY_TAB_FORMS,REALITY_NATIVE_READING_FACETS,realityTabRadius} from '../src/domains/reality-tab-layout.js';
import {createLivingSurfaceMap,livingReadingProjection,readingFrameForLivingObject,composeLivingSurface,surfaceLayout,solveLivingLayout} from '../src/domains/living-surface-layout-engine.js';
import {createRealityNativeFormGeometry} from '../src/render/reality-native-form-geometry.js';
import {buildRealityAssemblyScene} from '../src/render/reality-assembly-scene.js';
import {nativeReadingFocusPose,turnLivingSurfaceTowardCamera} from '../src/render/reality-assembly.js';
import {createRealityTimeline} from '../src/domains/reality-timeline.js';
import {createCreatorSceneAdapter} from '../src/render/creator-scene-adapter.js';

const shapes=Object.keys(REALITY_NATIVE_READING_FACETS);
const epsilon=1e-6;

test('new native bodies retain original dimensions, closed caps, bounded geometry and the torus hole',()=>{
  for(const shape of shapes){
    const geometry=createRealityNativeFormGeometry(THREE,shape),form=REALITY_TAB_FORMS[shape];
    const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    const bounds=geometry.boundingBox,positions=geometry.getAttribute('position');
    assert.equal(geometry.userData.nativeForm,shape);
    assert.ok(Math.abs(bounds.max.x-bounds.min.x-form.width)<epsilon);
    assert.ok(Math.abs(bounds.max.y-bounds.min.y-form.height)<epsilon);
    assert.ok(bounds.min.z>=-form.depth/2-epsilon&&bounds.max.z<=form.depth/2+epsilon);
    assert.ok(positions.count<1300,'forms have bounded native geometry for phone rendering');
    assert.ok(Number.isFinite(geometry.boundingSphere.radius));
    for(let index=0;index<positions.count;index++){
      const point=new THREE.Vector3().fromBufferAttribute(positions,index);
      assert.ok([point.x,point.y,point.z].every(Number.isFinite));
      assert.ok(point.length()<=realityTabRadius({shape,size:1})+epsilon,`${shape} collision bounds contain its actual mesh`);
    }
    const face=createLivingSurfaceMap(shape).primary;
    // Every control-viewport point has real material immediately behind it.
    // This checks triangle corners and the torus inner edge independently of
    // the descriptor, using Three's actual mesh intersection implementation.
    for(let row=0;row<=8;row++)for(let column=0;column<=8;column++){
      const origin=new THREE.Vector3(face.position[0]+(column/8-.5)*face.width,face.position[1]+(row/8-.5)*face.height,face.position[2]);
      const hits=new THREE.Raycaster(origin,new THREE.Vector3(0,0,-1),0,.03).intersectObject(mesh);
      assert.ok(hits.length,`${shape} has material behind reading point ${column}/${row}`);
      assert.ok(Math.abs(hits[0].distance-.018)<epsilon,`${shape} reading area stays flush on its body`);
    }
    if(shape==='torus'){
      assert.equal(new THREE.Raycaster(new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,-1)).intersectObject(mesh).length,0,'the annulus retains its actual open center');
      assert.ok(new THREE.Raycaster(new THREE.Vector3(.64,0,1),new THREE.Vector3(0,0,-1)).intersectObject(mesh).length>0);
    }
    geometry.dispose();mesh.material.dispose();
  }
});

test('real camera framing keeps readable native controls attached on desktop, phone, and landscape',()=>{
  for(const shape of shapes)for(const [viewportWidth,viewportHeight] of [[1440,900],[390,844],[844,390]])for(const vector of [[0,0,1],[1,.3,.7],[-1,.2,-.8]]){
    const position=new THREE.Vector3(3,-2,-7),scale=2.6,face=createLivingSurfaceMap(shape).primary;
    const projection=livingReadingProjection({shape,viewportWidth,viewportHeight});
    const frame=readingFrameForLivingObject({shape,size:1,approachScale:scale,viewportWidth,viewportHeight,...projection});
    const camera=new THREE.PerspectiveCamera(60,viewportWidth/viewportHeight,.01,1000);
    const pose=nativeReadingFocusPose({position,direction:new THREE.Vector3(...vector),up:camera.up,face,worldScale:scale,distance:frame.distance});
    camera.position.copy(pose.position);camera.lookAt(pose.target);camera.updateMatrixWorld(true);
    const rig=new THREE.Group(),skin=new THREE.Group();rig.position.copy(position);rig.scale.setScalar(scale);skin.position.set(...face.position);rig.add(skin);
    turnLivingSurfaceTowardCamera(rig,camera.position,face.position);
    const worldCenter=skin.getWorldPosition(new THREE.Vector3()),toward=camera.position.clone().sub(worldCenter).normalize();
    const normal=new THREE.Vector3(0,0,1).applyQuaternion(skin.getWorldQuaternion(new THREE.Quaternion()));
    assert.ok(normal.dot(toward)>.99999,`${shape} facet faces the viewer`);
    assert.ok(worldCenter.distanceTo(pose.target)<epsilon,`${shape} focuses the attached reading area`);
    assert.deepEqual(rig.position,position);assert.deepEqual(skin.position.toArray(),face.position);assert.equal(skin.parent,rig);
    const points=[[-.5,-.5],[-.5,.5],[.5,-.5],[.5,.5]].map(([x,y])=>skin.localToWorld(new THREE.Vector3(x*face.width,y*face.height,0)).project(camera));
    for(const point of points){
      const x=(point.x+1)/2*viewportWidth,y=(1-point.y)/2*viewportHeight;
      assert.ok(x>=projection.safeSide-1&&x<=viewportWidth-projection.safeSide+1);
      assert.ok(y>=Math.max(projection.safeTop,projection.safeBottom)-1&&y<=viewportHeight-Math.max(projection.safeTop,projection.safeBottom)+1);
    }
    const composition=composeLivingSurface({shape,worldScale:scale,distance:camera.position.distanceTo(worldCenter),viewportWidth,viewportHeight});
    assert.ok(composition.actualHeight>=44*2+12,'at least two full touch rows fit without shrinking text');
    const renderedTouchHeight=44*composition.actualHeight/composition.height;
    assert.ok(renderedTouchHeight>=42&&renderedTouchHeight<=46,'CSS3D density preserves a physical 44px action');
  }
});

test('native form changes preserve canonical owners, pinned neighbours, collision bounds and scene resource ownership',()=>{
  const objects=[{id:'web-ai',shape:'rectangle',position:[-8,0,0]},{id:'neighbor',shape:'sphere',position:[8,0,0],pinned:true}];
  const owner=createRealityTimeline({objects,selectedId:'web-ai'}),adapter=createCreatorSceneAdapter({getTimeline:()=>owner});
  const scene=new THREE.Scene(),targets=[],native=buildRealityAssemblyScene({THREE,parent:scene,features:objects.map(({id})=>({id,assemblyTier:'tab',sources:[]})),targets});
  const original=owner.getSnapshot().objects[1];let oldGeometry=null,disposed=0;
  for(const shape of shapes){
    const receipt=adapter.apply({surface:{scope:'all',shape}});native.apply(owner.getSnapshot());
    const node=native.nodes.get('web-ai');
    assert.equal(receipt.applied,true);assert.equal(node.shape,shape);assert.equal(node.tabMesh.geometry.userData.nativeForm,shape);
    assert.deepEqual(owner.getSnapshot().objects[1],original,'a pinned neighbor retains its geometry and position');
    if(oldGeometry)assert.equal(disposed,1,'reshaping releases the preceding native geometry once');
    oldGeometry=node.tabMesh.geometry;disposed=0;oldGeometry.addEventListener('dispose',()=>disposed++);
    assert.ok(targets.includes(node.tabMesh));assert.equal(native.resolve(node.tabMesh),'web-ai');
    const layout=surfaceLayout({id:'current',shape});assert.ok(Math.abs(layout.radius-realityTabRadius({shape,size:1}))<epsilon);
    const solved=solveLivingLayout([{id:'fixed',position:[0,0,0],shape,size:2,locked:true},{id:'moved',position:[0,0,0],shape,size:2}],{gap:.3});
    const [a,b]=solved.objects;
    assert.deepEqual(a.position,[0,0,0]);assert.ok(new THREE.Vector3(...a.position).distanceTo(new THREE.Vector3(...b.position))>=a.radius+b.radius+.3-.001);
  }
  native.destroy();assert.equal(disposed,1);assert.equal(targets.length,0);assert.equal(scene.children.length,0);
  adapter.apply(null);assert.equal(owner.getSnapshot().objects[0].shape,'rectangle');
});
