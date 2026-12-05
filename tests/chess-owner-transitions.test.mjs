import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createOwnerDocument,namedButton} from './ui-owner-dom.mjs';
const vendor=new URL('../vendor/three-r179.1/build/three.module.js',import.meta.url).href;
const threeShim='data:text/javascript;base64,'+Buffer.from(`export * from ${JSON.stringify(vendor)};export class WebGLRenderer{constructor(){this.domElement=globalThis.__chessTest.document.createElement('canvas');this.size={x:0,y:0};globalThis.__chessTest.renderers.push(this);}setPixelRatio(){}getSize(target){return target.set(this.size.x,this.size.y);}setSize(x,y){this.size={x,y};}render(scene,camera){scene.updateMatrixWorld();camera.updateMatrixWorld();this.scene=scene;this.camera=camera;this.renderCount=(this.renderCount||0)+1;this.paintedPieces=[];scene.traverse(node=>{if(node.userData.standardChessPiece)this.paintedPieces.push({square:node.userData.square,position:node.position.toArray()});});}dispose(){this.disposed=true;}}`).toString('base64');
const url=new URL('../src/render/chess-arena.js',import.meta.url);
let source=await readFile(url,'utf8');
source=source.replace("from 'three'",'from '+JSON.stringify(threeShim)).replace(/from ['"](\.\.?\/[^'"]+)['"]/g,(_match,path)=>'from '+JSON.stringify(new URL(path,url).href));
const {mountChessArena}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
function setup(t,{reducedMotion=false}={}){
  const doc=createOwnerDocument({reducedMotion});const host=doc.createElement('section');doc.body.append(host);
  const callbacks=new Map();let serial=0;const saved={};
  for(const key of ['ResizeObserver','requestAnimationFrame','cancelAnimationFrame','__chessTest'])saved[key]=Object.getOwnPropertyDescriptor(globalThis,key);
  globalThis.ResizeObserver=class{observe(){}disconnect(){}};
  globalThis.requestAnimationFrame=fn=>{const id=++serial;callbacks.set(id,fn);return id;};
  globalThis.cancelAnimationFrame=id=>callbacks.delete(id);
  globalThis.__chessTest={document:doc,renderers:[]};
  const arena=mountChessArena({documentRoot:doc,host});const renderer=globalThis.__chessTest.renderers[0];
  t.after(()=>{arena.destroy();for(const [key,descriptor]of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  const select=async(label,value)=>{const control=doc.querySelector('[aria-label="'+label+'"]');control.value=value;await control.fire('change');};
  const tap=async(square)=>{const point=arena.projectSquare(square,.06),canvas=renderer.domElement;const coords={clientX:point.x*800,clientY:point.y*600,pointerId:1};assert.equal(point.visible,true);await canvas.fire('pointerdown',coords);await canvas.fire('pointerup',coords);};
  const frame=offset=>{const pending=[...callbacks.values()];callbacks.clear();for(const fn of pending)fn(performance.now()+offset);};
  return {doc,host,arena,renderer,select,tap,frame,callbacks};
}
test('current chess canvas supports classic takebacks while retaining its independent 4D session',async t=>{
  const f=setup(t);await f.select('Game mode','local');assert.equal(f.arena.setDimension('2d'),true);
  const initial=f.arena.getSnapshot().state.fen;
  await f.tap('e2');assert.equal(f.arena.getSnapshot().selected,'e2');await f.tap('e4');assert.equal(f.arena.getSnapshot().state.history.length,1);
  f.frame(1000);const moved=f.arena.getSnapshot().state.fen;
  assert.equal(f.arena.setDimension('4d'),true);assert.equal(f.arena.getSnapshot().dimensional.state.ply,0);
  assert.equal(f.arena.setDimension('classic'),true);assert.equal(f.arena.getSnapshot().state.fen,moved);
  await namedButton(f.host,'Take back').click();assert.equal(f.arena.getSnapshot().state.fen,initial);assert.equal(f.arena.getSnapshot().state.history.length,0);
  assert.equal(f.arena.setDimension('4d'),true);assert.equal(f.arena.getSnapshot().dimensional.state.ply,0);
  assert.equal(f.renderer.disposed,undefined,'the same existing renderer remains alive across views');
});
test('takeback and appearance rebuild invalidate moving pieces before an old frame can revive them',async t=>{
  const f=setup(t);await f.select('Game mode','local');f.arena.setDimension('2d');
  await f.tap('e2');await f.tap('e4');assert.equal(f.arena.getSnapshot().state.history.length,1);
  await namedButton(f.host,'Take back').click();const clean=f.arena.getSnapshot().state.fen;
  f.frame(1000);assert.equal(f.arena.getSnapshot().state.fen,clean);
  await f.tap('d2');assert.equal(f.arena.getSnapshot().selected,'d2','stale glide does not leave input locked');await f.tap('d4');
  const changed=f.arena.getSnapshot().state.fen;f.arena.refreshAppearance();f.frame(1000);assert.equal(f.arena.getSnapshot().state.fen,changed);
  await f.tap('e7');assert.equal(f.arena.getSnapshot().selected,'e7','appearance rebuild clears only the old animation');
  const pieces=[];f.renderer.scene.traverse(node=>{if(node.userData.standardChessPiece)pieces.push(node);});assert.equal(pieces.length,32);
});
test('reduced-motion chess keeps the same board and permits legal touch input',async t=>{
  const f=setup(t,{reducedMotion:true});await f.select('Game mode','local');f.arena.setDimension('2d');assert.equal(f.callbacks.size,0,'no idle animation when reduced motion is requested');
  const beforeSelection=f.renderer.renderCount;await f.tap('g1');assert.ok(f.renderer.renderCount>beforeSelection,'legal move markers paint without the idle loop');await f.tap('f3');assert.equal(f.arena.getSnapshot().state.history[0].san,'Nf3');
  assert.equal(f.callbacks.size,0,'reduced motion completes the move without an animation loop');
  assert.deepEqual(f.renderer.paintedPieces.find(piece=>piece.square==='f3').position,[1.5,.06,1.5],'the visible board is painted at the legal destination');
  let count=f.renderer.renderCount;await namedButton(f.host,'Take back').click();assert.equal(f.arena.getSnapshot().state.history.length,0);assert.ok(f.renderer.renderCount>count);
  assert.ok(f.renderer.paintedPieces.some(piece=>piece.square==='g1'));assert.equal(f.renderer.paintedPieces.some(piece=>piece.square==='f3'),false);
  count=f.renderer.renderCount;await namedButton(f.host,'New game').click();assert.ok(f.renderer.renderCount>count);
  count=f.renderer.renderCount;f.arena.refreshAppearance();assert.ok(f.renderer.renderCount>count);
});
