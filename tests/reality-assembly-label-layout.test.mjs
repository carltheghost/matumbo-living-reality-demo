import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyInputGuidance,placeAssemblyInscriptionTarget,placeAssemblyLabel,shouldShowRealityObjectLabel} from '../src/render/reality-assembly.js';

test('input guidance names the active pointer and the other supported paths',()=>{
  assert.equal(assemblyInputGuidance('mouse').mode,'mouse');
  assert.match(assemblyInputGuidance('touch').text,/touch tap.*hand point \+ pinch.*mouse drag \+ wheel/i);
  assert.equal(assemblyInputGuidance('xr').mode,'hand');
  assert.match(assemblyInputGuidance('mouse').moveText,/Shift.*depth/i);
  assert.doesNotMatch(assemblyInputGuidance('touch').moveText,/Shift/i);
});

const onBody=(overrides={})=>placeAssemblyInscriptionTarget({ndcX:0,ndcY:0,ndcZ:0,viewportWidth:400,viewportHeight:300,safeTop:8,safeBottom:292,...overrides});
test('semantic navigation is centered on the projected body, not beside it',()=>{
  assert.deepEqual(onBody(),{visible:true,x:200,y:150,bounds:{left:178,right:222,top:128,bottom:172}});
  assert.equal(onBody({ndcX:.4}).x,280);
});
test('an occluded native target yields instead of drifting to another object',()=>{
  assert.deepEqual(onBody({occupied:[{left:180,right:220,top:130,bottom:170}]}),{visible:false});
  assert.deepEqual(onBody({ndcX:1}),{visible:false});
  assert.deepEqual(onBody({ndcZ:NaN}),{visible:false});
});

const project=(overrides={})=>placeAssemblyLabel({
  ndcX:0,ndcY:0,ndcZ:0,
  viewportWidth:400,viewportHeight:300,
  safeTop:8,safeBottom:292,
  labelWidth:100,labelHeight:28,
  ...overrides,
});

test('an isolated tab label stays centered on its projected feature',()=>{
  assert.deepEqual(project(),{visible:true,x:200,y:150,preferredX:200,preferredY:150,offset:0});
});

test('colliding labels move to the nearest open screen pocket and retain their anchor point',()=>{
  const placement=project({occupied:[{left:150,right:250,top:136,bottom:164}]});
  assert.equal(placement.visible,true);
  assert.equal(placement.x,200);
  assert.equal(placement.y,112);
  assert.equal(placement.preferredX,200);
  assert.equal(placement.preferredY,150);
  assert.ok(placement.y+14<136);
});

test('tab labels yield to overlays and previously placed labels',()=>{
  const placement=project({occupied:[
    {left:150,right:250,top:136,bottom:164},
    {left:150,right:250,top:98,bottom:126},
  ]});
  assert.equal(placement.visible,true);
  assert.equal(placement.y,188);
  assert.ok(placement.y-14>164);
});

test('a label is hidden only when the viewport has no collision-free slot',()=>{
  const placement=project({viewportWidth:100,viewportHeight:100,safeTop:8,safeBottom:92,labelWidth:80,labelHeight:80,occupied:[{left:0,right:100,top:0,bottom:100}]});
  assert.deepEqual(placement,{visible:false});
});

test('overview keeps feature labels inside their visible domain object',()=>{
  const tab={isTab:true,lensGroup:'network',root:{visible:false},contextOpacity:1,tabReveal:1};
  assert.equal(shouldShowRealityObjectLabel({node:tab,activeGroupId:null,objectId:'web-ai'}),false);
  tab.root.visible=true;
  assert.equal(shouldShowRealityObjectLabel({node:tab,activeGroupId:'network',objectId:'web-ai'}),true);
  assert.equal(shouldShowRealityObjectLabel({node:tab,activeGroupId:'value',objectId:'web-ai'}),false);
});

test('object labels clear when the focused living surface owns attention',()=>{
  const tab={isTab:true,lensGroup:'network',root:{visible:true},contextOpacity:.05,tabReveal:1};
  assert.equal(shouldShowRealityObjectLabel({node:tab,activeGroupId:'*',focusIsolated:true,selectedId:'bot-plaza',objectId:'web-ai'}),false);
  assert.equal(shouldShowRealityObjectLabel({node:tab,activeGroupId:'*',selectedId:'bot-plaza',objectId:'web-ai'}),false);
  assert.equal(shouldShowRealityObjectLabel({node:{...tab,contextOpacity:1},activeGroupId:'*',selectedId:'bot-plaza',objectId:'bot-plaza'}),true);
});
