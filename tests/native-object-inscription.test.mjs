import test from 'node:test';
import assert from 'node:assert/strict';
import {publicInscription,inscriptionBounds,bindInscriptionMaterial,attachNativeInscription} from '../src/render/native-object-inscription.js';

test('public descriptor preserves complete names and original token identity',()=>{
  assert.deepEqual(publicInscription('  Media   Screen  ','rectangle'),{name:'Media Screen',symbol:'▭',token:false});
  assert.deepEqual(publicInscription('asset-token','cylinder',{token:true}),{name:'TUMBO TOKEN',symbol:'',token:true});
  assert.deepEqual(Object.keys(publicInscription('Living Contract','cube')),['name','symbol','token']);
});
test('inscription bounds follow the physical object and torus reading facet',()=>{
  const box={min:{x:-1,y:-2},max:{x:1,y:2}};
  assert.deepEqual(inscriptionBounds(box),{x:0,y:0,width:1.76,height:4*.56});
  assert.deepEqual(inscriptionBounds(box,{x:0,y:.59,width:.84,height:.36}),{x:0,y:.59,width:.84*.94,height:.36*.94});
  assert.throws(()=>inscriptionBounds({min:{x:0,y:0},max:{x:0,y:1}}),/bounds/);
});
test('original material shader hook survives and live reading can suppress public ink',()=>{
  let previous=0;
  const material={onBeforeCompile(){previous++},customProgramCacheKey(){return 'existing-material'}};
  const texture={};
  assert.equal(bindInscriptionMaterial(material,texture,{x:0,y:0,width:1,height:1},{side:'back'}),true);
  const shader={uniforms:{},vertexShader:'#include <common>\n#include <begin_vertex>',fragmentShader:'#include <common>\n#include <map_fragment>\n#include <emissivemap_fragment>'};
  material.onBeforeCompile(shader);
  assert.equal(previous,1);assert.equal(material.customProgramCacheKey(),'existing-material|native-inscription-v1');
  assert.equal(shader.uniforms.nativeInscriptionSide.value,-1);
  assert.match(shader.vertexShader,/vNativeInscriptionPosition = position/);
  assert.match(shader.fragmentShader,/nativeInscriptionEnabled \* nativeInk.a/);
  texture.userData.nativeInscriptionEnabled.value=0;
  assert.equal(shader.uniforms.nativeInscriptionEnabled.value,0);
});
test('without a canvas runtime the renderer falls back without inventing geometry',()=>{
  if(typeof globalThis.document==='undefined')assert.equal(attachNativeInscription({},null,publicInscription('Object','cube')),null);
});
