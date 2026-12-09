import test from 'node:test';
import assert from 'node:assert/strict';
import {createMusicObject, MUSIC_STORAGE_KEY, boundedMusicData} from '../src/domains/music-object.js';

const video=id=>({provider:'youtube',source:{type:'video',id},label:'My video reference'});
const first=()=>video('M7lc1UVf-VE');
const second=()=>video('abcdefghijk');
function memoryStorage(){const map=new Map();return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};}

test('empty → full → empty → self → relic → reload preserves one object identity',async()=>{
  const storage=memoryStorage(),music=createMusicObject({storage}),identity=music.getSnapshot().identity;
  assert.equal(music.getSnapshot().queue.length,0);
  const entry=music.enqueue(first()),trackId=music.getSnapshot().queue[0].trackId;
  music.toggleFavorite(trackId);music.createPlaylist('My first playlist',{fromQueue:true});
  music.clearQueue();assert.deepEqual(music.getSnapshot().favorites,[trackId]);
  assert.equal(music.getSnapshot().playlists[0].trackIds[0],trackId);
  music.empty();assert.equal(music.getSnapshot().tracks.length,0);
  const self=music.carrySelf();assert.equal(music.carrySelf(),self);
  assert.equal(music.getSnapshot().contents.length,1);
  assert.equal(music.getSnapshot().contents[0].objectId,identity.objectId);
  assert.ok(music.exportState().length<5000);
  await music.sealRelic({name:'Quiet origin',note:'An empty instrument can still remember.'});
  const restored=createMusicObject({storage});
  assert.deepEqual(restored.getSnapshot().identity,identity);
  assert.equal(restored.getSnapshot().relic.sourceObjectId,identity.objectId);
  assert.equal(await restored.verifyRelic(),true);
  assert.equal(restored.getSnapshot().queue.length,0);
  assert.ok(entry.startsWith('entry_'));
});

test('duplicate queue entries retain selection when an earlier duplicate is removed',()=>{
  const music=createMusicObject();const a=music.enqueue(first());music.enqueue(second());const duplicate=music.enqueue(first());
  music.select(duplicate);music.removeQueueEntry(a);
  assert.equal(music.getSnapshot().tracks.length,2);
  assert.equal(music.getSnapshot().selectedEntryId,duplicate);
  music.moveQueueEntry(duplicate,0);assert.equal(music.getSnapshot().queue[0].id,duplicate);
  music.removeQueueEntry(duplicate);assert.equal(music.getSnapshot().queue.length,1);
});

test('queue, selection, favorites, playlist names/order and data survive a fresh store',()=>{
  const storage=memoryStorage(),music=createMusicObject({storage});
  const a=music.enqueue(first()),b=music.enqueue(second());music.moveQueueEntry(b,0);music.select(a);
  const track=music.getSnapshot().queue[0].trackId;music.toggleFavorite(track);
  const playlist=music.createPlaylist('Travel',{fromQueue:true});music.addToPlaylist(playlist,track);music.renamePlaylist(playlist,'Travel again');
  music.carry({kind:'data',label:'Cue sheet',value:{chapter:2,tags:['AI','ambient']}});
  const restored=createMusicObject({storage});assert.equal(restored.exportState(),music.exportState());
  assert.equal('playing' in restored.getSnapshot(),false);
  music.loadPlaylist(playlist);assert.equal(music.getSnapshot().queue.length,3);
  assert.equal(new Set(music.getSnapshot().queue.map(entry=>entry.id)).size,3);
  const selected=music.getSnapshot().selectedEntryId;music.loadPlaylist(playlist,{append:true});assert.equal(music.getSnapshot().selectedEntryId,selected);
  assert.equal(music.getSnapshot().queue.length,6);
});

test('storage write failure never commits an edit or reports it saved',()=>{
  const storage=memoryStorage(),music=createMusicObject({storage}),before=music.exportState(),saved=storage.getItem(MUSIC_STORAGE_KEY);
  storage.setItem=()=>{throw Error('Quota exceeded');};
  assert.throws(()=>music.enqueue(first()),/Quota/);
  assert.equal(music.exportState(),before);assert.equal(storage.getItem(MUSIC_STORAGE_KEY),saved);
  assert.match(music.getSnapshot().persistence.error,/Quota/);
});

test('a stale tab cannot overwrite the newest persisted revision',()=>{
  const storage=memoryStorage(),one=createMusicObject({storage}),two=createMusicObject({storage});
  one.enqueue(first());const latest=storage.getItem(MUSIC_STORAGE_KEY);
  assert.throws(()=>two.enqueue(second()),/another tab/);assert.equal(storage.getItem(MUSIC_STORAGE_KEY),latest);
  assert.equal(two.getSnapshot().queue.length,0);
});

test('corrupt/newer storage is preserved, not reset to an empty library',()=>{
  for(const raw of ['{oops',JSON.stringify({schema:'future-version'}),JSON.stringify({schema:'matumbo.music-object/1',featureId:'youtube'})]){
    const storage=memoryStorage();storage.setItem(MUSIC_STORAGE_KEY,raw);
    assert.throws(()=>createMusicObject({storage}),/restore/);assert.equal(storage.getItem(MUSIC_STORAGE_KEY),raw);
  }
});

test('supplied identity protects lineage and invalid ancestry is rejected',()=>{
  const storage=memoryStorage(),music=createMusicObject({storage}),expected=music.getSnapshot().identity;
  const saved=JSON.parse(music.exportState());saved.identity.lineageId='lin_'+'1'.repeat(32);storage.setItem(MUSIC_STORAGE_KEY,JSON.stringify(saved));
  assert.throws(()=>createMusicObject({storage,identity:expected}),/identity or lineage/);
  for(const patch of [{parentObjectId:'not-an-object'},{parentObjectId:expected.objectId},{lineageRole:'invented'}]){
    const corrupted=JSON.parse(music.exportState());Object.assign(corrupted.identity,patch);storage.setItem(MUSIC_STORAGE_KEY,JSON.stringify(corrupted));
    assert.throws(()=>createMusicObject({storage}),/identity/);
  }
});

test('frozen snapshots cannot mutate nested committed state',()=>{
  const music=createMusicObject();music.enqueue(first());const snapshot=music.getSnapshot();
  assert.throws(()=>snapshot.queue.push({}),TypeError);assert.throws(()=>snapshot.tracks[0].source.id='abcdefghijk',TypeError);
  assert.equal(music.getSnapshot(),snapshot,'unchanged reads reuse the frozen snapshot');
});

test('self-reference and JSON cargo reject recursion, unsafe keys and excess depth',()=>{
  const music=createMusicObject(),before=music.exportState(),cyclic={};cyclic.self=cyclic;
  assert.throws(()=>music.carry({kind:'data',value:cyclic}),/self-reference/);
  assert.throws(()=>music.carry({kind:'object-ref',objectId:'obj_'+'1'.repeat(32),relation:'self'}),/this object/);
  assert.throws(()=>boundedMusicData(JSON.parse('{"__proto__":{"polluted":true}}')),/Unsafe/);
  let deep={};for(let index=0;index<12;index++)deep={next:deep};assert.throws(()=>boundedMusicData(deep),/deeply/);
  assert.throws(()=>boundedMusicData({value:Infinity}),/plain JSON/);
  assert.equal(music.exportState(),before);
});

test('relic core covers its timestamp, source revision and manifest, then stays unchanged',async()=>{
  const storage=memoryStorage(),music=createMusicObject({storage});music.enqueue(first());music.carrySelf();
  await music.sealRelic({name:'Origin'});const core=JSON.stringify(music.getSnapshot().relic);
  music.enqueue(second());music.clearQueue();assert.equal(JSON.stringify(music.getSnapshot().relic),core);
  assert.equal(await music.verifyRelic(),true);await assert.rejects(()=>music.sealRelic(),/already/);
  for(const mutate of [saved=>{saved.relic.sealedAt='2001-01-01T00:00:00.000Z';},saved=>{saved.relic.manifest.note='changed';}]){
    const saved=JSON.parse(music.exportState());mutate(saved);storage.setItem(MUSIC_STORAGE_KEY,JSON.stringify(saved));
    assert.equal(await createMusicObject({storage}).verifyRelic(),false);
  }
  const invalid=JSON.parse(music.exportState());invalid.relic.sourceRevision=-500;storage.setItem(MUSIC_STORAGE_KEY,JSON.stringify(invalid));
  assert.throws(()=>createMusicObject({storage}),/relic/);
});

test('a mutation during async sealing rejects the stale seal',async()=>{
  const music=createMusicObject();const sealing=music.sealRelic();music.enqueue(first());
  await assert.rejects(sealing,/changed while sealing/);assert.equal(music.getSnapshot().relic,null);
});

test('search metadata and provider IDs expire on read/export but local structure survives',async()=>{
  const storage=memoryStorage();let time=1000;const music=createMusicObject({storage,now:()=>time});
  music.enqueue({provider:'youtube',source:{type:'video',id:'abcdefghijk'},provenance:'search',expiresAt:2000,cache:{title:'OLD_PROVIDER_TITLE',channel:'OLD_PROVIDER_CHANNEL'}});
  const trackId=music.getSnapshot().tracks[0].id;music.toggleFavorite(trackId);music.createPlaylist('My user-authored name',{fromQueue:true});await music.sealRelic();
  assert.doesNotMatch(JSON.stringify(music.getSnapshot().relic),/abcdefghijk|OLD_PROVIDER/);
  time=3000;const expired=music.getSnapshot();assert.equal(expired.tracks[0].source,null);assert.equal(expired.tracks[0].provenance,'expired');
  assert.deepEqual(expired.favorites,[trackId]);assert.equal(expired.playlists[0].name,'My user-authored name');
  assert.doesNotMatch(music.exportState(),/abcdefghijk|OLD_PROVIDER/);assert.doesNotMatch(storage.getItem(MUSIC_STORAGE_KEY),/abcdefghijk|OLD_PROVIDER/);
  assert.equal(await music.verifyRelic(),true);
});

test('a failed expiry write still redacts expired provider fields from snapshots/exports',()=>{
  let time=1000;const storage=memoryStorage(),music=createMusicObject({storage,now:()=>time});
  music.enqueue({provider:'youtube',source:{type:'video',id:'abcdefghijk'},provenance:'search',expiresAt:2000,cache:{title:'SECRET_OLD_TITLE'}});
  storage.setItem=()=>{throw Error('Storage unavailable');};time=3000;
  assert.equal(music.getSnapshot().tracks[0].source,null);assert.doesNotMatch(music.exportState(),/abcdefghijk|SECRET_OLD_TITLE/);
  assert.match(music.getSnapshot().persistence.error,/unavailable/);
});

test('foreign identity and attempts to replace a sealed core fail before commit',async()=>{
  const music=createMusicObject();await music.sealRelic();const before=music.exportState(),changed=JSON.parse(before);
  changed.identity.objectId='obj_'+'1'.repeat(32);assert.throws(()=>music.importState(JSON.stringify(changed)));
  const replacement=JSON.parse(before);replacement.relic=null;assert.throws(()=>music.importState(JSON.stringify(replacement)),/frozen/);
  assert.equal(music.exportState(),before);
});

test('a throwing observer cannot undo a successful persisted mutation',()=>{
  const storage=memoryStorage(),music=createMusicObject({storage});music.subscribe(()=>{throw Error('bad UI observer');});music.enqueue(first());
  assert.equal(createMusicObject({storage}).getSnapshot().queue.length,1);
});

test('generated reorder/remove/reload sequences preserve identity and all references (3 × 200 steps)',()=>{
  for(const seed of [1,42,20261203]){
    let random=seed;const next=()=>{random=(Math.imul(random,1664525)+1013904223)>>>0;return random;};
    const storage=memoryStorage();let music=createMusicObject({storage});const identity=music.getSnapshot().identity.objectId;
    for(let step=0;step<200;step++){
      const state=music.getSnapshot(),op=next()%5;
      if(op===0||!state.queue.length)music.enqueue(next()%2?first():second());
      else if(op===1)music.removeQueueEntry(state.queue[next()%state.queue.length].id);
      else if(op===2)music.moveQueueEntry(state.queue[next()%state.queue.length].id,next()%state.queue.length);
      else if(op===3)music.select(state.queue[next()%state.queue.length].id);
      else music=createMusicObject({storage});
      const result=music.getSnapshot(),tracks=new Set(result.tracks.map(track=>track.id));
      assert.equal(result.identity.objectId,identity);assert.ok(result.queue.every(entry=>tracks.has(entry.trackId)));
      assert.ok(result.selectedEntryId===null||result.queue.some(entry=>entry.id===result.selectedEntryId));
      assert.equal(new Set(result.queue.map(entry=>entry.id)).size,result.queue.length);
    }
  }
});
