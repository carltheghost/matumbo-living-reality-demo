import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import {createRealityTimeline} from '../src/domains/reality-timeline.js';
import {createCreatorSceneAdapter} from '../src/render/creator-scene-adapter.js';
import {buildRealityAssemblyScene} from '../src/render/reality-assembly-scene.js';

const objects=()=>[
  {id:'academy',position:[-9,0,0],shape:'rectangle',open:true},
  {id:'chess',position:[9,0,0],shape:'cube'},
  {id:'neighbor',position:[0,18,0],shape:'sphere',pinned:true},
  {id:'locked',position:[0,-18,0],shape:'phone',locked:true},
];
const design=extra=>({palette:{accent:'#67c9d2',background:'#0a1220'},...extra});

test('Creator uses one native timeline frame, preserves pinned neighbors and never runs workflow steps',()=>{
  const owner=createRealityTimeline({objects:objects(),selectedId:'academy'});
  const adapter=createCreatorSceneAdapter({getTimeline:()=>owner}),before=owner.getSnapshot();
  const receipt=adapter.apply(design({surface:{scope:'all',shape:'cylinder'},
    objects:[{id:'not-installed',kind:'tool',label:'Uninstalled tool'}],
    steps:[{id:'step-1',action:'confirm',target:'not-installed',label:'Explicit user review'}]}));
  const after=owner.getSnapshot();
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.objects.map(o=>o.shape),['cylinder','cylinder','sphere','phone']);
  assert.deepEqual(after.objects.map(o=>o.position),before.objects.map(o=>o.position));
  assert.equal(after.objects[0].open,true);
  assert.deepEqual(receipt.uninstalledObjects,['not-installed']);
  assert.deepEqual(receipt.preservedObjects,['neighbor','locked']);
  assert.equal(receipt.stepsRequireExplicitInteraction,true);assert.equal(receipt.simulation,true);
  assert.equal(after.objects.length,before.objects.length);
});

test('reset restores only design-owned fields and retains subsequent manual edits',()=>{
  const owner=createRealityTimeline({objects:objects(),selectedId:'academy'}),adapter=createCreatorSceneAdapter({getTimeline:()=>owner});
  adapter.apply(design({surface:{scope:'all',shape:'cylinder'}}));
  owner.configure('academy',{shape:'wave'});
  adapter.apply(null);
  assert.deepEqual(owner.getSnapshot().objects.map(o=>o.shape),['wave','cube','sphere','phone']);
  assert.equal(adapter.getDesign(),null);
  adapter.apply(design({surface:{scope:'selected',shape:'phone'}}));adapter.apply(null);
  assert.equal(owner.getSnapshot().objects[0].shape,'wave');
});

test('current realities keep independent design baselines without copying another owner',()=>{
  const first=createRealityTimeline({objects:objects()}),second=createRealityTimeline({objects:objects()});
  let active=first;const adapter=createCreatorSceneAdapter({getTimeline:()=>active});
  adapter.apply(design({surface:{scope:'selected',shape:'wave'}}));
  active=second;assert.equal(adapter.getDesign(),null);adapter.apply(design({surface:{scope:'selected',shape:'phone'}}));
  adapter.apply(null);assert.equal(second.getSnapshot().objects[0].shape,'rectangle');
  active=first;assert.equal(adapter.getDesign().surface.shape,'wave');
  assert.equal(first.getSnapshot().objects[0].shape,'wave');adapter.apply(null);
  assert.equal(first.getSnapshot().objects[0].shape,'rectangle');
});

test('layout and shape rejection is atomic, including a late invalid transform coordinate',()=>{
  const owner=createRealityTimeline({objects:objects()}),adapter=createCreatorSceneAdapter({getTimeline:()=>owner});
  const before=owner.getSnapshot(),history=owner.exportHistory();
  assert.throws(()=>adapter.apply(design({surface:{shape:'unsupported'}})));
  assert.throws(()=>adapter.apply(design({steps:[{id:'bad',action:'execute',target:'chess',label:'Code'}]})));
  assert.throws(()=>owner.transformMany([{id:'academy',shape:'sphere',position:[1,2,3]},{id:'chess',position:[61,0,0]}]));
  assert.deepEqual(owner.getSnapshot(),before);assert.equal(owner.exportHistory(),history);assert.equal(adapter.getDesign(),null);
  owner.propose('Future');assert.throws(()=>adapter.apply(design({surface:{shape:'cube'}})),/present/);
  owner.goTo(0);assert.throws(()=>adapter.apply(null),/present/);
});

test('grid and flow arrangements use native coordinates, preserve neighbors and reset to the current local baseline',()=>{
  const initial=[...objects(),{id:'arena',position:[-12,0,-9],shape:'rectangle'},
    {id:'youtube',position:[12,0,-9],shape:'rectangle'}];
  const owner=createRealityTimeline({objects:initial}),adapter=createCreatorSceneAdapter({getTimeline:()=>owner});
  const before=owner.getSnapshot();adapter.apply(design({layout:'grid',density:'spacious'}));
  const grid=owner.getSnapshot();assert.equal(grid.revision,before.revision+1);
  assert.notDeepEqual(grid.objects.map(o=>o.position),before.objects.map(o=>o.position));
  assert.deepEqual(grid.objects[2],before.objects[2]);assert.deepEqual(grid.objects[3],before.objects[3]);
  adapter.apply(design({layout:'flow'}));assert.equal(owner.getSnapshot().revision,grid.revision+1);
  owner.move('academy',[-35,4,3]);const manual=owner.getSnapshot().objects[0].position;
  adapter.apply(null);const restored=owner.getSnapshot();assert.deepEqual(restored.objects[0].position,manual);
  assert.deepEqual(restored.objects.slice(1).map(o=>o.position),before.objects.slice(1).map(o=>o.position));
});

test('custom native profiles return after reset and visual tints use existing object materials',()=>{
  const profile={body:{width:2.4,height:1.2,depth:.2},contour:'rounded-rectangle',coverage:.9};
  const shapeProfiles={academy:{'wide-archive':profile}};
  const initial=objects();initial[0].shape='wide-archive';
  const owner=createRealityTimeline({objects:initial,shapeProfiles}),adapter=createCreatorSceneAdapter({getTimeline:()=>owner,shapeProfiles});
  const parent=new THREE.Scene(),scene=buildRealityAssemblyScene({THREE,parent,features:initial.map(o=>({id:o.id,assemblyTier:'tab',initialTabShape:o.shape,surfaceProfiles:shapeProfiles[o.id],sources:[]}))});
  try{
    scene.apply(owner.getSnapshot());const root=scene.nodes.get('academy').root,neighbor=scene.nodes.get('neighbor').tabMesh;
    const neighborColor=scene.nodes.get('neighbor').edgeMaterial.color.getHex();
    const receipt=adapter.apply(design({surface:{scope:'selected',shape:'cube'}}));
    scene.apply(owner.getSnapshot());const material=scene.nodes.get('academy').edgeMaterial,base=material.color.getHex();
    scene.setCreatorAppearance(receipt.descriptor);
    assert.equal(scene.nodes.get('academy').root,root);assert.equal(scene.nodes.get('neighbor').tabMesh,neighbor);
    assert.equal(scene.nodes.get('neighbor').edgeMaterial.color.getHex(),neighborColor);
    assert.equal(material.color.getHex(),0x67c9d2);scene.setCreatorAppearance(null);assert.equal(material.color.getHex(),base);
    scene.setCreatorAppearance(receipt.descriptor);material.color.set('#ff2244');scene.setCreatorAppearance(null);
    assert.equal(material.color.getHex(),0xff2244,'later manual material choice stays');
    adapter.apply(null);scene.apply(owner.getSnapshot());assert.equal(scene.nodes.get('academy').shape,'wide-archive');
  }finally{scene.destroy();}
});
