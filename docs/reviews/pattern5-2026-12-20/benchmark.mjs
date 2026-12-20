import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createSoftwareRenderer as baseline} from './whole-depth-renderer.mjs';
import {createSoftwareRenderer as v812} from './v812-depth-renderer.mjs';
import {createSoftwareRenderer as adaptive} from './adaptive-depth-renderer.mjs';
import * as oldLife from './whole-life.mjs';
import {makeVehicle as oldVehicle} from './whole-vehicle.mjs';
const root=process.argv[2]; if(!root)throw Error('Pass exact checkout path');
const load=p=>import(pathToFileURL(resolve(root,p)));
const T=await load('vendor/three.module.js');
const {createSoftwareRenderer:candidate}=await load('reality-world/depth-renderer.mjs');
const {createFittingPatterns,buildNativeBody}=await load('reality-world/native-body-models.mjs');
const {createPatrolActors}=await load('reality-world/steam/life.mjs');
const {makeVehicle,vehicleLayout}=await load('reality-world/steam/vehicle.mjs');
let displayed; const currentCandidate=process.argv.includes('--adaptive')?adaptive:process.argv.includes('--v812')?v812:candidate;
globalThis.document={createElement(name){assert.equal(name,'canvas');let source;
const canvas={width:0,height:0,style:{},getContext(){return {createImageData(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(i){canvas.presented=i;displayed=i;},drawImage(i){source=i;},getImageData(){return {data:source.__pixels};}};}};return canvas;}};
const mesh=(parent,g,m,x=0,y=0,z=0)=>{const n=new T.Mesh(g,m);n.position.set(x,y,z);parent.add(n);return n;};
const palette={gold:0xe7bb6b,softGold:0xbda36e,ivory:0xfff4de,dark:0x182738,glass:0xaed2ff,body:0x37506a};
const mat=()=>Object.fromEntries(Object.entries(palette).map(([k,col])=>[k,new T.MeshBasicMaterial({color:col,transparent:k==='glass',opacity:k==='glass'?.35:1})]));
const camera=(width,height,size)=>{const c=new T.OrthographicCamera(-size*width/height,size*width/height,size,-size,.1,100);c.position.z=18;c.lookAt(0,0,0);return c;};
const scene=()=>{const s=new T.Scene();s.background=new T.Color('#091421');return s;};
const quant=(a,q)=>[...a].sort((x,y)=>x-y)[Math.ceil(q*a.length)-1];
const summary=a=>({median_ms:quant(a,.5),p95_ms:quant(a,.95)});
function logicalBytes(g){return Object.values(g.attributes).reduce((n,a)=>n+a.array.byteLength,0)+(g.index?.array.byteLength??0);}
function stats(roots){let total=0;const unique=new Set(), nodes=[]; for(const root of roots)root.traverse(n=>{if(n.isMesh){nodes.push(n);total+=logicalBytes(n.geometry);unique.add(n.geometry);}});return {mesh_nodes:nodes.length,geometries:unique.size,unshared_bytes:total,unique_bytes:[...unique].reduce((n,g)=>n+logicalBytes(g),0)};}
const out=[];const W=process.argv.includes('--large')?640:320,H=process.argv.includes('--large')?480:240;
function compareFrames(name,s,view,step,w=W,h=H,N=200){
 const a=baseline(T),b=currentCandidate(T);a.setSize(w,h);b.setSize(w,h);
 let max=0,sum=0,bad=0,pixels=0,frames=0,touched=0,tm=[[],[]],full=0;
 for(let k=-15;k<N;k++){
  step(k);let x,y;const order=k%2===0?[[a,0],[b,1]]:[[b,1],[a,0]];
  for(const [r,j] of order){const start=performance.now();r.render(s,view);const dur=performance.now()-start;
    if(k>=0)tm[j].push(dur);
    const data=r.domElement.presented.data.slice();if(j===0)x=data;else y=data;
  }
  if(k<0)continue;
  frames++;touched+=b.info.render.redrawnTiles??20;full+=(b.info.render.redrawnTiles===20);
  let different=false;for(let j=0;j<x.length;j++){let d=Math.abs(x[j]-y[j]);if(d)different=true;max=Math.max(max,d);sum+=d*d;}bad+=Number(different);pixels+=x.length;
 }
 out.push({name,size:[w,h],frames,baseline:summary(tm[0]),candidate:summary(tm[1]),median_speedup:quant(tm[0],.5)/quant(tm[1],.5),p95_speedup:quant(tm[0],.95)/quant(tm[1],.95),nonidentical_frames:bad,rgba_rmse:Math.sqrt(sum/pixels),max_channel_error:max,mean_dirty_tiles:touched/frames,full_redraw_frames:full});
 console.log(JSON.stringify(out.at(-1)));a.dispose();b.dispose();global.gc?.();
}
if(!process.argv.includes('--patrol-only')){
 const s=scene(),root=new T.Group();s.add(root);const pool=createFittingPatterns(T,mesh);
 buildNativeBody(T,{family:'agent',parent:root,materials:mat(),helpers:pool});
 const brow=root.children.find(n=>n.name==='retained-agency-brow'),eye=brow.children[2];assert.ok(eye);
 const base=eye.position.clone(),view=camera(W,H,1.2);
 out.push({name:'agent geometry memory',...stats([root])});console.log(JSON.stringify(out.at(-1)));
 compareFrames('actual retained Agent face: local eye translation',s,view,k=>eye.position.x=base.x+.025*Math.sin(k/8));
 compareFrames('actual retained Agent face: changing camera',s,view,k=>{view.position.x=.3*Math.sin(k/13);view.lookAt(0,0,0);});
}
if(!process.argv.includes('--patrol-only')){
 const s=scene(); const view=camera(W,H,2.3),root=makeVehicle(T,'ship');s.add(root);
 const part=root.userData.parts.find(p=>p.key==='boiler');
 out.push({name:'Steam ship geometry memory',...stats([root])});console.log(JSON.stringify(out.at(-1)));
 compareFrames('actual Steam ship: boiler disassembly',s,view,k=>vehicleLayout(root,{open:(.5+.5*Math.sin(k/18)),locations:{boiler:1},shifts:{boiler:[.12*Math.sin(k/10),0]}}));
}
if(process.argv.includes('--frames-only'))process.exit(0);
function patrolOld(){return {birds:[oldLife.makeDrone(T),oldLife.makeDrone(T)],units:Array.from({length:4},()=>oldLife.makeRogue(T))};}
const flatten=p=>[...p.birds,...p.units];
const prior=patrolOld(),now=createPatrolActors(T);
const priorNodes=flatten(prior),nowNodes=flatten(now);
let comparisons=0;
for(let i=0;i<priorNodes.length;i++){
 const a=priorNodes[i],b=nowNodes[i];
 for(const t of [0,.7,3.4]){
  a.userData.tick(t);b.userData.tick(t);a.updateMatrixWorld(true);b.updateMatrixWorld(true);
  const flattenNodes=r=>{const v=[];r.traverse(n=>v.push(n));return v;};
  const an=flattenNodes(a),bn=flattenNodes(b);assert.equal(an.length,bn.length);
  for(let j=0;j<an.length;j++){const x=an[j],y=bn[j];assert.equal(x.name,y.name);assert.deepEqual(x.matrixWorld.elements,y.matrixWorld.elements);if(x.isMesh){assert.deepEqual(x.geometry.index.array,y.geometry.index.array);for(const [key,attr] of Object.entries(x.geometry.attributes))assert.deepEqual(attr.array,y.geometry.attributes[key].array);if(x.isInstancedMesh){assert.deepEqual(x.instanceMatrix.array,y.instanceMatrix.array);assert.deepEqual(x.instanceColor.array,y.instanceColor.array);}}comparisons++;}
 }
}
const dispose=roots=>{const g=new Set(),m=new Set();for(const r of roots)r.traverse(n=>{if(n.isMesh){g.add(n.geometry);m.add(n.material);}});g.forEach(x=>x.dispose());m.forEach(x=>x.dispose());};
const times=[[],[]];
for(let i=-3;i<20;i++)for(const j of i%2===0?[0,1]:[1,0]){
 const t=performance.now(),p=j===0?patrolOld():createPatrolActors(T),d=performance.now()-t;
 if(i>=0)times[j].push(d);dispose(flatten(p));global.gc?.();
}
out.push({name:'actual Steam patrol construction',samples:20,baseline:summary(times[0]),candidate:summary(times[1]),median_speedup:quant(times[0],.5)/quant(times[1],.5),p95_speedup:quant(times[0],.95)/quant(times[1],.95),baseline_geometry:stats(priorNodes),candidate_geometry:stats(nowNodes),geometry_and_pose_checks:comparisons});
console.log(JSON.stringify(out.at(-1)));
