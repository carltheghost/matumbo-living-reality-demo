import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three-r179.1/build/three.module.js';
import { analyzeTopology, semanticPatchesFromTopology } from '../src/domains/topology-semantic-field.js';
import { resolveRegionAtUv } from '../src/domains/surface-semantic-field.js';
import { TopologySurfaceObject } from '../src/render/topology-surface-object.js';
import { GEOMETRY_FAMILIES, entitySemanticContent, normalizeUniversalEntity } from '../src/universal/universal-entity.js';
import { UniversalObjectRenderer } from '../src/universal/universal-object-renderer.js';

const area = ([a,b,c]) => Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
const square = {
  positions: [0,0,0, 1,0,0, 1,1,0, 0,1,0],
  index: [0,1,2, 0,2,3],
  uvs: [0,0, 1,0, 1,1, 0,1],
};

test('ClampToEdge UV endpoints preserve the complete original chart and hit its right edge', () => {
  const topology = analyzeTopology(square);
  assert.equal(topology.cells[0].trianglesUv.reduce((sum,tri)=>sum+area(tri),0), 1);
  assert.deepEqual(topology.cells[0].rect, {x:0,y:0,w:1,h:1});
  const regions = [
    {id:'left',rect:{x:0,y:0,w:.5,h:1}},
    {id:'right',rect:{x:.5,y:0,w:.5,h:1}},
  ];
  for (const y of [0,.25,.5,.75,1]) assert.equal(resolveRegionAtUv(regions,{x:1,y})?.id,'right');
});

test('filtered degenerate triangles keep original raycaster face indices', () => {
  for (let skipped=1; skipped<=8; skipped++) {
    const topology = analyzeTopology({...square,index:[...Array(skipped).fill([0,0,0]).flat(),...square.index]});
    const patches = semanticPatchesFromTopology({topology,content:[{id:'all'}]});
    assert.deepEqual(patches[0].faceIndices, [skipped,skipped+1]);
  }
});

test('ridge and valley signs do not depend on triangle enumeration order', () => {
  const positions = [0,0,0, 1,0,0, 0,1,0, 1,1,.8];
  const forward = analyzeTopology({positions,index:[0,1,2, 1,3,2],seamAngle:.25});
  const reverse = analyzeTopology({positions,index:[1,3,2, 0,1,2],seamAngle:.25});
  const edge = topology => topology.edges.find(item=>item.key==='1:2');
  assert.equal(edge(forward).type, edge(reverse).type);
  assert.equal(edge(forward).sign, edge(reverse).sign);
});

test('unused vertices never create empty closed shells', () => {
  for (let unused=1; unused<=10; unused++) {
    const positions = [...square.positions,...Array.from({length:unused},(_,i)=>[10+i,20,30]).flat()];
    const topology=analyzeTopology({positions,index:square.index});
    assert.equal(topology.shells.length,1);
    assert.equal(topology.shells[0].closed,false);
    assert.ok(topology.shells.every(shell=>shell.faces.length>0));
  }
});

test('nonmanifold incidence cannot be reported as a closed shell', () => {
  const topology=analyzeTopology({positions:[0,0,0,1,0,0,0,1,0],index:[0,1,2,0,1,2,0,1,2]});
  assert.equal(topology.nonmanifoldEdges.length,3);
  assert.equal(topology.shells[0].closed,false);
});

test('more meanings than topology cells receive disjoint reachable surface areas', () => {
  const topology=analyzeTopology(square);
  for (const count of [2,3,5,7,12]) {
    const content=Array.from({length:count},(_,i)=>({id:`item-${i}`,priority:1-i/count}));
    const patches=semanticPatchesFromTopology({topology,content});
    assert.equal(patches.length,count);
    assert.equal(new Set(patches.map(patch=>JSON.stringify(patch.rect))).size,count);
    assert.ok(patches.every(patch=>patch.trianglesUv.reduce((sum,tri)=>sum+area(tri),0)>0));
    for (let i=0;i<patches.length;i++) for(let j=i+1;j<patches.length;j++) {
      const a=patches[i].rect,b=patches[j].rect;
      const overlap=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
      assert.ok(overlap<1e-10,`${count} meanings: ${i}/${j} overlap`);
    }
  }
});

function checkReachable(surface) {
  for (const region of surface.regions) {
    const index=region.trianglesUv.findIndex(tri=>area(tri)>1e-8);
    assert.ok(index>=0,`${surface.id}/${region.id} has visible UV area`);
    const tri=region.trianglesUv[index];
    const uv=new THREE.Vector2(...[0,1].map(axis=>tri.reduce((sum,p)=>sum+p[axis],0)/3));
    const faceIndex=region.triangleFaceIndices?.[index] ?? region.faceIndices[0];
    const hit=surface.hitTest({object:surface.mesh,uv,faceIndex,face:{materialIndex:region.surfaceSlot}});
    assert.equal(hit?.region.id,region.id,`${surface.id}/${region.id} reachable on its own triangle`);
  }
}

test('all 18 geometry families expose every meaning through the actual surface hit path', () => {
  const renderer=new UniversalObjectRenderer({atlasSize:256,enableDisplacement:false});
  try {
    for (const geometryFamily of GEOMETRY_FAMILIES) {
      const object=renderer.create({id:geometryFamily,geometryFamily,metrics:{one:1,two:2,three:3},relations:['neighbor'],summary:'native content'});
      assert.equal(object.surface.regions.length,7);
      checkReachable(object.surface);
    }
  } finally { renderer.dispose(); }
});

test('grouped cube patches address their own material slots', () => {
  const geometry=new THREE.BoxGeometry(2,2,2);
  const placeholder=new THREE.MeshBasicMaterial();
  const mesh=new THREE.Mesh(geometry,placeholder);
  const object=new TopologySurfaceObject({id:'grouped',mesh,shape:'cube',content:Array.from({length:6},(_,i)=>({id:`wall-${i}`}))});
  try {
    assert.deepEqual([...new Set(object.regions.map(region=>region.surfaceSlot))].sort(),[0,1,2,3,4,5]);
    checkReachable(object);
    for(const region of object.regions) for(const face of region.faceIndices) {
      const group=mesh.geometry.groups.find(group=>face*3>=group.start&&face*3<group.start+group.count);
      assert.equal(group.materialIndex,region.surfaceSlot);
    }
  } finally { object.dispose();mesh.geometry.dispose();geometry.dispose();placeholder.dispose(); }
});

test('same-family upserts reconcile additions and removals while keeping the mesh and valid focus', () => {
  const renderer=new UniversalObjectRenderer({atlasSize:256,enableDisplacement:false});
  try {
    const first=renderer.upsert({id:'ledger',kind:'ledger',summary:'old',metrics:{old:1}});
    first.focus('identity');
    const mesh=first.mesh;
    let repaints=0;
    let notifications=0;
    const unsubscribe=first.surface.subscribeRegions(()=>{notifications++;});
    const renderSkin=first.surface.renderSkin.bind(first.surface);
    first.surface.renderSkin=(...args)=>{repaints++;return renderSkin(...args);};
    for(const input of [
      {id:'ledger',kind:'ledger',content:[{id:'new',value:'added'}]},
      {id:'ledger',kind:'ledger',metrics:{a:1,b:2,c:3},relations:['peer']},
      {id:'ledger',kind:'ledger'},
    ]) {
      const next=renderer.upsert(input);
      assert.equal(repaints,1,'each update repaints once after reconciling all blocks');
      assert.equal(notifications,1,'accessibility subscribers observe the reconciled schema');
      repaints=0;
      notifications=0;
      assert.equal(next.mesh,mesh);
      assert.equal(next.surface.focusedRegionId,'identity');
      assert.equal(next.surface.skin.state.focusedRegionId,'identity');
      assert.deepEqual(next.surface.regions.map(region=>region.id),entitySemanticContent(input).map(block=>block.id));
      assert.deepEqual(next.surface.skin.regions,next.surface.regions);
      checkReachable(next.surface);
    }
    unsubscribe();
  } finally { renderer.dispose(); }
});

test('normalization owns its immutable copies without freezing live domain records', () => {
  const source={owner:{name:'first'}};
  const nested={value:1};
  const input={id:'live',source,content:[{id:'content',value:nested,provenance:['local']}]};
  const entity=normalizeUniversalEntity(input);
  assert.ok(Object.isFrozen(entity.source.owner));
  assert.ok(Object.isFrozen(entity.content[0].value));
  assert.equal(Object.isFrozen(source),false);
  assert.equal(Object.isFrozen(source.owner),false);
  assert.equal(Object.isFrozen(nested),false);
  source.owner.name='updated';nested.value=2;
  assert.equal(entity.source.owner.name,'first');
  assert.equal(entity.content[0].value.value,1);
});
