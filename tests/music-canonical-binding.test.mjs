import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanonicalUniversalEntity} from '../src/universal/universal-entity.js';
import {createMusicObject} from '../src/domains/music-object.js';
import {bindMusicCanonicalRecord} from '../src/domains/music-canonical-binding.js';

// Synthetic metadata for a record-contract test, not evidence of a real GLB.
const H='sha256:'+'a'.repeat(64);
const artifact={geometryId:'fixture',family:'media-orb',shape:'sphere',
  generator:{id:'fixture',version:1},parameters:{},topologyHash:H,
  artifact:{format:'glb',mediaType:'model/gltf-binary',contentHash:H,
    uri:'cas://sha256/'+H.slice(7),byteLength:12,coordinateUnit:'meter',
    worldUnitsPerMeter:1,storage:'content-addressed',vertexCount:3,triangleCount:1}};
async function fixture(){
  const music=createMusicObject();
  const canonical=await createCanonicalUniversalEntity({kind:'media',title:'Music fixture'},artifact,{identity:music.getSnapshot().identity});
  return {music,canonical};
}
test('one canonical identity, bounded doors, and independent revisions',async()=>{
  const {music,canonical}=await fixture();
  music.carry({kind:'note',text:'private fixture text'});
  const before=music.exportState(), binding=await bindMusicCanonicalRecord(canonical,music.getSnapshot());
  assert.equal(binding.objectId,canonical.identity.objectId);
  assert.equal(binding.lineageId,canonical.identity.lineageId);
  assert.equal(binding.objectRevision,canonical.revision.aggregate);
  assert.equal(binding.browserRevision,music.getSnapshot().revision);
  assert.deepEqual(binding.compartments.map(x=>x.kind),['studio','playlist']);
  assert.equal(JSON.stringify(binding).includes('private fixture text'),false);
  assert.equal(music.exportState(),before);
});
test('rejects unrelated identity and substituted compartment addresses',async()=>{
  const {music,canonical}=await fixture();
  await assert.rejects(bindMusicCanonicalRecord(canonical,createMusicObject({identity:{...music.getSnapshot().identity,objectId:'obj_'+'f'.repeat(32)}}).getSnapshot()),/MUSIC_CANONICAL_IDENTITY_MISMATCH/);
  const bad=structuredClone(music.getSnapshot());bad.interior.children[0].id='wrong';
  await assert.rejects(bindMusicCanonicalRecord(canonical,bad),/MUSIC_CANONICAL_FACET_INVALID/);
});
test('rejects canonical record whose committed bytes were changed',async()=>{
  const {music,canonical}=await fixture();
  const bad=structuredClone(canonical);bad.information.event.title='tampered';
  await assert.rejects(bindMusicCanonicalRecord(bad,music.getSnapshot()),/INTEGRITY_MISMATCH/);
});
