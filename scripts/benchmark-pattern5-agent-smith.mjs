import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {cpus} from 'node:os';
import {createHash} from 'node:crypto';
import * as T from '../vendor/three-r179.1/build/three.module.js';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {buildAgentSmithRig as next} from '../src/render/agent-smith-rig.js';
// Optional source paths are supplied explicitly; this script never fetches or publishes.
const [baselinePath, rendererPath] = process.argv.slice(2);
const old = baselinePath ? (await import(pathToFileURL(resolve(baselinePath)).href)).buildAgentSmithRig : (THREE)=>next(THREE,{reusePatterns:false});
const createSoftwareRenderer = rendererPath ? (await import(pathToFileURL(resolve(rendererPath)).href)).createSoftwareRenderer : null;

globalThis.document={createElement(name){
  assert.equal(name,'canvas');
  const canvas={width:0,height:0,style:{},image:null};
  canvas.getContext=()=>({createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
    putImageData(image){canvas.image=image;}});
  return canvas;
}};
function stats(v){const x=v.toSorted((a,b)=>a-b);return {n:x.length,p50:x[Math.ceil(x.length*.5)-1],p95:x[Math.ceil(x.length*.95)-1]};}
function bytes(r,headOnly=false){
  const meshes=r.pickMeshes.filter(m=>!headOnly||m.userData.smithPart==='head'),geos=new Set(meshes.map(m=>m.geometry));
  return {meshes:meshes.length,geometries:geos.size,bytes:[...geos].reduce((a,g)=>a+Object.values(g.attributes).reduce((n,v)=>n+v.array.byteLength,0)+(g.index?.array.byteLength??0),0)};
}
function signature(r){r.group.updateMatrixWorld(true);const h=createHash('sha256');for(const m of r.pickMeshes){
  h.update(JSON.stringify([m.parent.name,m.userData.smithPart,m.matrixWorld.elements,m.material.color.getHex(),m.material.roughness,m.material.metalness,m.geometry.parameters]));
  for(const v of [...Object.values(m.geometry.attributes),m.geometry.index])h.update(Buffer.from(v.array.buffer,v.array.byteOffset,v.array.byteLength));
}return h.digest('hex');}
const modes=[old,(T)=>next(T,{reusePatterns:true})],build=[[],[]],samples=240;
for(let i=0;i<samples+40;i++)for(const index of i%2?[1,0]:[0,1]){
  const start=performance.now(),r=modes[index](T);const elapsed=performance.now()-start;
  if(i>=40)build[index].push(elapsed);
  r.dispose();
}
const rigs=modes.map(fn=>fn(T));
const out={env:{node:process.version,three:T.REVISION,cpu:cpus()[0].model,arch:process.arch,platform:process.platform},baseline:baselinePath?'supplied original rig source':'current full-allocation mode',renderer:rendererPath?'supplied software renderer; mock Canvas upload (no GPU)':'not measured',construction:{full:stats(build[0]),pattern:stats(build[1])},all:rigs.map(r=>bytes(r)),face:rigs.map(r=>bytes(r,true)),signature:rigs.map(signature),cpuRaster:[]};
assert.equal(...out.signature);
for(const mode of createSoftwareRenderer?['face','body']:[]){
  const scenes=rigs.map(r=>{const s=new T.Scene();s.background=new T.Color('#101820');s.add(new T.HemisphereLight(0xffffff,0x554433,2));const l=new T.DirectionalLight(0xffe5cc,2);l.position.set(3,4,5);s.add(l,r.group);return s;});
  const renderers=rigs.map(()=>{const r=createSoftwareRenderer(T);r.setSize(390,844);return r;});
  const face=mode==='face',halfWidth=face?.31:.65,halfHeight=halfWidth*844/390;
  const camera=new T.OrthographicCamera(-halfWidth,halfWidth,halfHeight,-halfHeight,.1,10);
  const center=face?1.87:1.2;camera.position.set(0,center,4);camera.lookAt(0,center,0);
  const times=[[],[]];let matched=0,nonBackgroundPixels=0;
  for(let i=0;i<220;i++){
    rigs.forEach(r=>{r.joints.head.rotation.y=Math.sin(i*.13)*.28;
      if(!face){r.joints.leftArm.rotation.z=Math.sin(i*.17)*.55;r.joints.rightLeg.rotation.x=Math.sin(i*.09)*.2;}
      r.blinkers.forEach(eye=>eye.scale.y=i%33<2?.144:1.2);});
    for(const index of i%2?[1,0]:[0,1]){
      const start=performance.now();renderers[index].render(scenes[index],camera);const dt=performance.now()-start;if(i>=20)times[index].push(dt);
    }
    const [a,b]=renderers.map(r=>r.domElement.image.data);
    assert.equal(Buffer.compare(Buffer.from(a.buffer,a.byteOffset,a.byteLength),Buffer.from(b.buffer,b.byteOffset,b.byteLength)),0,'pixel mismatch '+mode+' frame '+i);
    if(i>=20)matched++;
    if(i===20){for(let j=0;j<a.length;j+=4)if(a[j]!==a[0]||a[j+1]!==a[1]||a[j+2]!==a[2])nonBackgroundPixels++;}
  }
  assert.ok(nonBackgroundPixels>0);
  out.cpuRaster.push({mode,viewport:'390x844 DPR1',matched,nonBackgroundPixels,full:stats(times[0]),pattern:stats(times[1]),geometryCounts:renderers.map(r=>r.info.memory.geometries)});
  for(const r of renderers)r.dispose();
  console.error('finished',mode,JSON.stringify(out.cpuRaster.at(-1)));
}
rigs.forEach(r=>r.dispose());
console.log(JSON.stringify(out,null,2));
