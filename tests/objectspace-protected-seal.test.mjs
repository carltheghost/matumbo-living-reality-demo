import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOriginalSealInteriorContent} from '../src/domains/original-seal.js';

const objectId='obj_'+'1'.repeat(32);
test('Original Seal projects four canonical regions, never invents evidence, and preserves source addresses',()=>{
 const record={schema:'matumbo.living-object',version:'3.1',identity:{objectId},
  semanticSurface:{ownerObjectId:objectId,regions:[{regionId:'lens:h2h',label:'H2H',value:0},{regionId:'lens:form',label:'Form',value:null}]},
  information:{evidence:{sixLenses:{writers:{status:'unavailable',value:null}}},content:[null,{id:'note',label:'Note',value:'record'}]}};
 const regions=buildOriginalSealInteriorContent({objectRecord:record,sealSnapshot:{objectId,events:[],title:'Seal',simulation:true}});
 assert.deepEqual(regions.map(r=>r.regionId),['seal:ring:outer','seal:ring:inner','seal:chamber','seal:core']);
 assert.ok(regions.every(r=>r.ownerObjectId===objectId&&r.content.every(x=>x.ownerObjectId===objectId)));
 const [writers,h2h,form]=regions[1].content;
 assert.equal(writers.present,false);assert.equal(writers.value,null);
 assert.equal(h2h.present,true);assert.equal(h2h.value,0);assert.equal(h2h.sourcePath,'semanticSurface.regions[0].value');
 assert.equal(form.present,false);assert.equal(form.value,null);
 assert.equal(regions[2].content.find(x=>x.contentId==='seal:nested-objects').value[0].sourcePath,'information.content[1]');
 assert.throws(()=>buildOriginalSealInteriorContent({objectRecord:record,sealSnapshot:{objectId:'other',events:[]}}),/OBJECT_BINDING_MISMATCH/);
});
