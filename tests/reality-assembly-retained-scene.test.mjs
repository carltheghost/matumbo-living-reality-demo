import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

// Default is the repository containing tests/. The override lets a review run
// this unchanged candidate from scratch against an explicit source checkout.
const root=process.env.MATUMBO_TEST_REPO_ROOT
  ?pathToFileURL(resolve(process.env.MATUMBO_TEST_REPO_ROOT)+sep):new URL('../',import.meta.url);
const THREE=await import(new URL('vendor/three-r179.1/build/three.module.js',root));
const {buildRealityAssemblyScene}=await import(new URL('src/render/reality-assembly-scene.js',root));

// Actual production scene and vendored Three.js. This exercises the scene's
// attachment flag, not a browser DOM, CSS3D renderer, or physical input device.
const features=['youtube','chess','academy'].map(id=>({id,assemblyTier:'tab',sources:[]}));
function fixture({locked=false,shape='rectangle'}={}){
  const objects=features.map((f,index)=>({id:f.id,position:[index*6,0,0],shape,size:1,anchor:false,locked:f.id==='chess'&&locked,open:f.id!=='academy'}));
  const parent=new THREE.Scene(),targets=[];
  const scene=buildRealityAssemblyScene({THREE,parent,features,targets,relationships:{youtube:['chess'],chess:['youtube']}});
  scene.layer.visible=true;scene.setActiveGroup('*');
  scene.apply({selectedId:'youtube',mode:'present',objects});
  scene.nodes.get('youtube').surfaceReading=true;
  scene.nodes.get('chess').surfaceReading=true;
  scene.focus('youtube');
  return {scene,objects,parent,targets};
}
function step(scene,{reducedMotion=true,distance=6,x=0}={}){
  scene.update(10,0,{reducedMotion,cameraDistance:distance,cameraPosition:new THREE.Vector3(x,0,distance)});
}

test('open live neighbors remain visible and opaque across lock, motion, and native-shape choices',()=>{
  for(const locked of [false,true])for(const reducedMotion of [false,true])for(const shape of ['rectangle','sphere','phone']){
    const f=fixture({locked,shape});
    try{
      step(f.scene,{reducedMotion});
      const neighbor=f.scene.nodes.get('chess'),label=JSON.stringify({locked,reducedMotion,shape});
      assert.equal(neighbor.root.visible,true,label+' live neighbor disappeared');
      assert.equal(neighbor.contextOpacity,1,label+' live neighbor faded with unrelated context');
      assert.equal(f.scene.nodes.get('youtube').root.visible,true,label+' selected reader disappeared');
      assert.equal(f.scene.nodes.get('academy').root.visible,false,label+' unrelated closed object defeated isolation');
    }finally{f.scene.destroy();}
  }
});

test('retained live reader keeps its reading scale after selection moves to a neighbor',()=>{
  for(const locked of [false,true])for(const shape of ['rectangle','sphere','phone']){
    const f=fixture({locked,shape}),neighbor=f.scene.nodes.get('chess');
    try{
      neighbor.surfaceStretch=[1.1,.85,1];
      f.scene.focus('chess');step(f.scene,{distance:12,x:6});
      const selectedScale=neighbor.root.scale.toArray();
      f.scene.focus('youtube');step(f.scene,{distance:12});
      assert.deepEqual(neighbor.root.scale.toArray(),selectedScale,JSON.stringify({locked,shape}));
      assert.equal(neighbor.contextOpacity,1);
    }finally{f.scene.destroy();}
  }
});

test('retention preserves root identity, canonical input positions, and the existing depth-tested materials',()=>{
  const f=fixture({locked:true}),objects=structuredClone(f.objects),roots=[...f.scene.nodes].map(([id,n])=>[id,n.root]);
  try{
    step(f.scene);
    for(const [id,rootObject] of roots){
      assert.equal(f.scene.nodes.get(id).root,rootObject);
      assert.deepEqual(rootObject.position.toArray(),objects.find(o=>o.id===id).position);
      for(const part of f.scene.nodes.get(id).formParts){
        for(const material of Array.isArray(part.material)?part.material:[part.material]){
          if(material?.depthTest!==undefined)assert.equal(material.depthTest,true,'retention must preserve real depth testing');
        }
      }
    }
    assert.deepEqual(f.objects,objects,'presentation did not rewrite canonical input');
  }finally{f.scene.destroy();}
  assert.equal(f.parent.children.length,0);assert.equal(f.targets.length,0);
});

test('releasing a live reader returns it to normal context isolation without hiding its neighbor',()=>{
  const f=fixture({locked:true}),chess=f.scene.nodes.get('chess');
  try{
    step(f.scene);assert.equal(chess.root.visible,true);
    chess.surfaceReading=false;step(f.scene);
    assert.equal(chess.root.visible,false,'unmounted context must regain the original close-focus rule');
    assert.equal(f.scene.nodes.get('youtube').root.visible,true);
    assert.equal(f.scene.nodes.get('academy').root.visible,false);
  }finally{f.scene.destroy();}
});
