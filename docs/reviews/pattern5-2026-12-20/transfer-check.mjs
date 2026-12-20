import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createSoftwareRenderer as whole} from './whole-depth-renderer.mjs';
import {createSoftwareRenderer as adaptive} from './adaptive-depth-renderer.mjs';
const root=process.argv[2];if(!root)throw Error('Provide Site checkout');
const load=p=>import(pathToFileURL(resolve(root,p)));
const T=await load('vendor/three.module.js');
const {createSoftwareRenderer:current}=await load('reality-world/depth-renderer.mjs');
globalThis.document={createElement(name){assert.equal(name,'canvas');let backing;
 const canvas={width:0,height:0,style:{},get screen(){return backing;},getContext(){return{
 createImageData(w,h){return{width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},
 putImageData(img,dx,dy,x=0,y=0,w=img.width,h=img.height){
  if(!backing||backing.length!==canvas.width*canvas.height*4)backing=new Uint8ClampedArray(canvas.width*canvas.height*4);
  assert.ok(x>=0&&y>=0&&x+w<=img.width&&y+h<=img.height);assert.equal(dx,0);assert.equal(dy,0);
  for(let row=y;row<y+h;row++){
   let start=(row*img.width+x)*4,stop=start+w*4;
   backing.set(img.data.subarray(start,stop),start);
  }
 }}}};return canvas;
 }};
const rs=[whole(T),current(T),adaptive(T)],s=new T.Scene();
const camera=new T.OrthographicCamera(-1,1,1,-1,.1,10);camera.position.z=4;camera.lookAt(0,0,0);
const geo=new T.PlaneGeometry(.1,.1);const meshes=[];
const m=(g,col)=>new T.Mesh(g,new T.MeshBasicMaterial({color:col}));
const bg=m(new T.PlaneGeometry(2,2),'#163548');s.add(bg);
for(let i=0;i<20;i++){let n=m(geo,i%2?'orange':'lime');n.position.set(i%4*.5-.75,Math.floor(i/4)*.4-.8,.1);s.add(n);meshes.push(n);}
const glass=m(new T.PlaneGeometry(1.9,1.9),'white');glass.material.transparent=true;glass.material.opacity=.2;glass.position.z=.3;s.add(glass);
let n=0,checks=0;
function frame(w=237,h=153){
 for(const r of rs){r.setSize(w,h);r.render(s,camera);}
 for(const r of rs.slice(1)){assert.deepEqual(r.domElement.screen,rs[0].domElement.screen);checks++;}n++;
}
frame();frame();meshes[0].position.x=.83;frame();
for(let k=0;k<12;k++){for(let i=0;i<meshes.length;i++)meshes[i].position.x=i%4*.5-.75+.05*Math.sin(k+i);frame();}
for(let k=0;k<12;k++){camera.position.x=Math.sin(k)*.1;camera.lookAt(0,0,0);frame();}
for(let k=0;k<9;k++){meshes[3].position.y-=.01;frame();}
frame(313,189);frame(313,189);glass.material.opacity=.4;frame(313,189);meshes[3].visible=false;frame(313,189);
for(const r of rs)r.dispose();
console.log(JSON.stringify({frames:n,exact_backing_buffer_comparisons:checks,backend:'simulated Canvas dirty-rectangle transfer, not browser'}));
