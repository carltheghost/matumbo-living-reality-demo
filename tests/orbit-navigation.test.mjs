import test from 'node:test';
import assert from 'node:assert/strict';
import {orbitCamera,orbitPointerDelta,mountOrbitNavigation} from '../src/render/orbit-navigation.js';
import {element} from './dom-adapter.mjs';
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} differs from ${b}`);
test('orbit turns around the current target while preserving distance and source',()=>{
  const position=[4,5,16],target=[4,5,6],result=orbitCamera({position,target,yaw:Math.PI/2});
  result.position.forEach((v,i)=>near(v,[14,5,6][i]));near(result.distance,10);
  assert.deepEqual(target,[4,5,6]);assert.deepEqual(position,[4,5,16]);assert.notEqual(result.target,target);
});
test('pointer rotation crosses the circular seam without a full spin',()=>{
  near(orbitPointerDelta(179*Math.PI/180,-179*Math.PI/180),2*Math.PI/180);
  near(orbitPointerDelta(-179*Math.PI/180,179*Math.PI/180),-2*Math.PI/180);
  assert.equal(orbitPointerDelta(NaN,0),0);
});
test('travel respects limits and elevation avoids polar singularities',()=>{
  const input={position:[0,0,10],target:[0,0,0],minDistance:3,maxDistance:20};
  near(orbitCamera({...input,zoom:.001}).distance,3);near(orbitCamera({...input,zoom:100}).distance,20);
  const result=orbitCamera({...input,pitch:100});assert(result.position.every(Number.isFinite));assert(result.position[2]>0);near(result.distance,10);
});
test('invalid orbit state fails before emitting a camera change',()=>{
  for(const input of [{position:[0,0,0],target:[0,0,0]},{position:[0,0,10],target:[0,0,0],zoom:0},{position:[NaN,0,10],target:[0,0,0]},{position:[0,0,10],target:[0,0,0],maxDistance:1,minDistance:3}])assert.throws(()=>orbitCamera(input),TypeError);
});
test('mounted keyboard and touch dial use one camera and release capture on close',async()=>{
  const documentRoot={createElement:tag=>element(tag,documentRoot)},host=element('section',documentRoot);
  let pose={position:[0,0,10],target:[0,0,0]},changes=0,captured=null;
  const mounted=mountOrbitNavigation({documentRoot,host,readCamera:()=>pose,onChange:next=>{pose=next;changes++;}});
  const dial=host.querySelector('[role="slider"]');dial.getBoundingClientRect=()=>({left:0,top:0,width:60,height:60});
  dial.setPointerCapture=id=>{captured=id;};dial.hasPointerCapture=id=>captured===id;dial.releasePointerCapture=()=>{captured=null;};
  await dial.fire('keydown',{key:'ArrowLeft'});assert.equal(changes,1);near(Math.hypot(...pose.position),10);
  assert.match(dial.getAttribute('aria-valuetext'),/degrees/);
  await dial.fire('pointerdown',{pointerId:1,button:0,clientX:60,clientY:30,isPrimary:true});
  await dial.fire('pointerdown',{pointerId:2,button:0,clientX:30,clientY:60,isPrimary:false});
  assert.equal(captured,1);await dial.fire('pointermove',{pointerId:2,clientX:0,clientY:30});assert.equal(changes,1);
  await dial.fire('pointermove',{pointerId:1,clientX:30,clientY:60});assert.equal(changes,2);
  mounted.cancel();assert.equal(captured,null);
  await dial.fire('pointermove',{pointerId:1,clientX:0,clientY:30});assert.equal(changes,2);
  await dial.fire('wheel',{deltaY:100,ctrlKey:true});assert.equal(changes,2);
  mounted.destroy();await dial.fire('keydown',{key:'ArrowRight'});assert.equal(changes,2);assert.equal(host.children.length,0);
});
