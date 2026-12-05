import {adaptLegacyIdentity, createObjectId} from './living-object-identity.js';
import {sealFrozen} from './frozen-relics.js';
import {canonicalJson, sha256} from './living-object-integrity.js';
import {normalizeMusicTrack} from './music-providers.js';
import {normalizeRealityTabShape, normalizeRealityTabSize} from './reality-tab-layout.js';

export const MUSIC_STORAGE_KEY = 'matumbo:music-object:v1';
export const MUSIC_LIMITS = Object.freeze({tracks:500, queue:1000, playlists:50, contents:100, bytes:2_000_000});
const clone = value => JSON.parse(JSON.stringify(value));
const id = prefix => prefix + createObjectId().slice(4);
const bounded = (value, max=240) => String(value ?? '').trim().slice(0,max);
const fail = message => { throw Error(message); };
const unique = values => new Set(values).size === values.length;
const objectIdPattern = /^obj_[0-9a-f]{32}$/;
const lineagePattern = /^lin_[0-9a-f]{32}$/;

// Child compartments are stable addresses inside this aggregate, not copies or
// independent identity authorities. Placement and observation remain separate.
export function musicInteriorIdentity(objectId) {
  if (!objectIdPattern.test(objectId)) fail('Invalid interior owner.');
  return {regionId:'region_'+objectId.slice(4), parentObjectId:objectId,
    children:[{id:'studio_'+objectId.slice(4),kind:'studio'}, {id:'playlist_'+objectId.slice(4),kind:'playlist'}]};
}
function observerPath(path=[]) {
  if (!Array.isArray(path) || ![[],['interior'],['interior','studio'],['interior','playlist']].some(valid=>JSON.stringify(valid)===JSON.stringify(path))) fail('Choose an existing interior path.');
  return [...path];
}
function placement(value) {
  if(value===null||value===undefined)return null;
  if(!Array.isArray(value.position)||value.position.length!==3||value.position.some(n=>!Number.isFinite(n)||Math.abs(n)>60)||typeof value.locked!=='boolean')fail('Invalid Music placement.');
  return {position:value.position.map(n=>Math.round(n*1000)/1000),shape:normalizeRealityTabShape(value.shape),size:normalizeRealityTabSize(value.size),locked:value.locked};
}

/** A small JSON cargo can be carried, but never live code or a recursive graph. */
export function boundedMusicData(value, {maxBytes=16_384, maxDepth=8}={}) {
  const seen = new Set();
  function visit(node, depth) {
    if (depth > maxDepth) fail('Carried data is too deeply nested. Use an object reference.');
    if (node === null || typeof node === 'boolean' || typeof node === 'string') return;
    if (typeof node === 'number' && Number.isFinite(node)) return;
    if (!node || typeof node !== 'object' || (!Array.isArray(node) && ![Object.prototype,null].includes(Object.getPrototypeOf(node)))) fail('Carry only plain JSON data or a typed reference.');
    if (seen.has(node)) fail('Use a self-reference instead of recursive object data.');
    seen.add(node);
    for (const [key, child] of Object.entries(node)) {
      if (['__proto__','constructor','prototype'].includes(key)) fail('Unsafe carried-data key.');
      visit(child, depth + 1);
    }
    seen.delete(node);
  }
  visit(value,0);
  const encoded = JSON.stringify(value);
  if (new TextEncoder().encode(encoded).length > maxBytes) fail('Carried data is too large. Use a reference.');
  return JSON.parse(encoded);
}

function normalizeContent(input, identity) {
  const label = bounded(input?.label) || 'Carried content';
  if (input?.kind === 'object-ref') {
    if (!objectIdPattern.test(input.objectId ?? '')) fail('An object reference needs an obj_ identity.');
    if (input.relation === 'self' && input.objectId !== identity.objectId) fail('A self-reference must point to this object.');
    return {kind:'object-ref', objectId:input.objectId, relation:input.objectId === identity.objectId ? 'self' : 'reference', label};
  }
  if (input?.kind === 'note') {
    const value = bounded(input.text, 8000); if (!value) fail('Write a note first.');
    return {kind:'note', text:value, label};
  }
  if (input?.kind === 'data') return {kind:'data', value:boundedMusicData(input.value), label};
  fail('Choose a note, plain JSON data, or an object reference.');
}

function validateState(input, now) {
  // Validate JSON before cloning/freezing. This also bounds recursive imports.
  const data = boundedMusicData(input, {maxBytes:MUSIC_LIMITS.bytes, maxDepth:20});
  if (!['matumbo.music-object/1','matumbo.music-object/2'].includes(data.schema) || data.featureId !== 'youtube') fail('Unsupported music data version. The saved data was left untouched.');
  if (!objectIdPattern.test(data.identity?.objectId ?? '') || !lineagePattern.test(data.identity?.lineageId ?? '') || data.identity.parentObjectId === data.identity.objectId || (data.identity.parentObjectId !== null && !objectIdPattern.test(data.identity.parentObjectId ?? '')) || !['root','transformed-information'].includes(data.identity.lineageRole) || data.identity.legacyId !== 'youtube') fail('Invalid music object identity.');
  if (!Number.isSafeInteger(data.revision) || data.revision < 0) fail('Invalid music revision.');
  for (const [field, limit] of Object.entries({tracks:500, queue:1000, favorites:500, playlists:50, contents:100})) {
    if (!Array.isArray(data[field]) || data[field].length > limit) fail('Music ' + field + ' limit exceeded.');
  }
  const tracks = data.tracks.map(track => ({id:track.id, ...normalizeMusicTrack(track,{now})}));
  if (!tracks.every(track=>/^track_[0-9a-f]{32}$/.test(track.id)) || !unique(tracks.map(track=>track.id))) fail('Invalid or duplicate track identity.');
  const trackIds = new Set(tracks.map(track=>track.id));
  const queue = data.queue.map(entry=>({id:entry.id, trackId:entry.trackId}));
  if (!queue.every(entry=>/^entry_[0-9a-f]{32}$/.test(entry.id) && trackIds.has(entry.trackId)) || !unique(queue.map(entry=>entry.id))) fail('Invalid queue reference.');
  if (data.selectedEntryId !== null && !queue.some(entry=>entry.id === data.selectedEntryId)) fail('The selected queue entry is missing.');
  if (!unique(data.favorites) || !data.favorites.every(value=>trackIds.has(value))) fail('Invalid favorite reference.');
  const playlists = data.playlists.map(list=>{
    const name = bounded(list.name,80);
    if (!name || !/^playlist_[0-9a-f]{32}$/.test(list.id) || !Array.isArray(list.trackIds) || list.trackIds.length > 1000 || !list.trackIds.every(value=>trackIds.has(value))) fail('Invalid playlist.');
    return {id:list.id, name, trackIds:list.trackIds};
  });
  if (!unique(playlists.map(list=>list.id))) fail('Duplicate playlist identity.');
  const contents = data.contents.map(item=>({id:item.id, ...normalizeContent(item,data.identity)}));
  if (!contents.every(item=>/^content_[0-9a-f]{32}$/.test(item.id)) || !unique(contents.map(item=>item.id))) fail('Invalid carried-content identity.');
  const relic = data.relic ?? null;
  if (relic && (relic.kind !== 'music-relic' || relic.sourceObjectId !== data.identity.objectId || relic.sourceLineageId !== data.identity.lineageId || !/^sha256:[a-f0-9]{64}$/.test(relic.digest ?? '') || !relic.manifest || !Number.isFinite(Date.parse(relic.sealedAt)) || !Number.isSafeInteger(relic.sourceRevision) || relic.sourceRevision < 0 || relic.sourceRevision >= data.revision || relic.localOnly !== true)) fail('Invalid music relic.');
  if (relic) {
    const manifest=relic.manifest;
    if(canonicalJson(manifest.identity)!==canonicalJson(data.identity) || typeof manifest.name!=='string' || typeof manifest.note!=='string' || !['tracks','queue','favorites','playlists','contents'].every(key=>Array.isArray(manifest[key])))fail('Invalid relic manifest.');
    const manifestIds=new Set(manifest.tracks.map(track=>track.id));
    if(manifestIds.size!==manifest.tracks.length || manifest.tracks.some(track=>!/^track_[0-9a-f]{32}$/.test(track.id)||Object.keys(track).some(key=>!['id','provider','label','aiGenerated'].includes(key))) || manifest.queue.some(entry=>!manifestIds.has(entry.trackId)) || manifest.favorites.some(trackId=>!manifestIds.has(trackId)) || manifest.playlists.some(list=>!Array.isArray(list.trackIds)||list.trackIds.some(trackId=>!manifestIds.has(trackId))))fail('Invalid relic references.');
    manifest.contents.forEach(content=>normalizeContent(content,data.identity));
  }
  const interior=musicInteriorIdentity(data.identity.objectId);
  if(data.schema==='matumbo.music-object/2'&&canonicalJson(data.interior)!==canonicalJson(interior))fail('Interior addresses must remain bound to this object.');
  const bookmark=data.bookmark??null;
  if(bookmark&&(!queue.some(entry=>entry.id===bookmark.entryId)||!Number.isFinite(bookmark.seconds)||bookmark.seconds<0||bookmark.seconds>86400))fail('Invalid playback bookmark.');
  // v1 is migrated explicitly. Its identity and old relic core remain byte-for-
  // byte JSON values; no old hash is advertised as hashing the new envelope.
  return {schema:'matumbo.music-object/2', featureId:'youtube', identity:data.identity, revision:data.revision, label:bounded(data.label) || 'maTumbo Music', tracks, queue, selectedEntryId:data.selectedEntryId, favorites:data.favorites, playlists, contents, relic,interior,observerPath:observerPath(data.observerPath),placement:placement(data.placement),bookmark:bookmark?{entryId:bookmark.entryId,seconds:bookmark.seconds}:null};
}

/** One bounded state owner; renderer state and provider sessions never persist. */
export function createMusicObject({storage=null, storageKey=MUSIC_STORAGE_KEY, identity=null, now=()=>Date.now()}={}) {
  let raw = storage?.getItem(storageKey) ?? null;
  let state;
  if (raw !== null) {
    if (raw.length > MUSIC_LIMITS.bytes) fail('Saved music data exceeds the storage limit.');
    try { state = validateState(JSON.parse(raw), now()); }
    catch (error) { throw Error('Cannot restore music: ' + error.message); }
    if (identity && canonicalJson(identity) !== canonicalJson(state.identity)) fail('The stored music identity or lineage belongs to a different object.');
  } else {
    state = validateState({schema:'matumbo.music-object/1', featureId:'youtube', identity:identity ?? adaptLegacyIdentity({id:'youtube'}, {namespace:'music-object',stableKey:'youtube'}), revision:0, label:'maTumbo Music', tracks:[], queue:[], selectedEntryId:null, favorites:[], playlists:[], contents:[], relic:null}, now());
  }
  let snapshot = null, storageError = null, nextExpiryAttempt=0;
  const listeners = new Set();
  function persist(candidate) {
    const nextRaw = JSON.stringify(candidate);
    if (storage) {
      if ((storage.getItem(storageKey) ?? null) !== raw) fail('Music changed in another tab. Reload saved music before editing.');
      storage.setItem(storageKey,nextRaw);
      raw = nextRaw;
    }
  }
  // The durable identity exists before the first queue edit; expire provider
  // metadata on restore without ever replacing a corrupt/newer envelope.
  persist(state);
  function getSnapshot() {
    const time=now(),expired=state.tracks.some(track=>track.provenance==='search'&&track.expiresAt<=time);
    if(expired&&time>=nextExpiryAttempt){
      nextExpiryAttempt=time+60000;
      try{transaction(()=>{});}catch{/* Reads still redact expired fields if storage is full or stale. */}
      snapshot=null;
    }
    snapshot ??= sealFrozen({... (expired ? validateState(state,time) : state), persistence:{durable:Boolean(storage), error:storageError, scope:storage ? 'this browser' : 'this session only'}});
    return snapshot;
  }
  function transaction(change) {
    const draft = clone(state);
    const result = change(draft);
    if(draft.bookmark&&!draft.queue.some(entry=>entry.id===draft.bookmark.entryId))draft.bookmark=null;
    draft.revision++;
    const candidate = validateState(draft, now());
    try { persist(candidate); } catch(error) { storageError=error.message; snapshot=null; throw error; }
    state=candidate; storageError=null; snapshot=null;
    for (const listener of listeners) { try { listener(getSnapshot()); } catch {} }
    return result;
  }
  function requireTrack(draft, trackId) { return draft.tracks.find(track=>track.id===trackId) ?? fail('Track no longer exists.'); }
  function requirePlaylist(draft, playlistId) { return draft.playlists.find(list=>list.id===playlistId) ?? fail('Playlist no longer exists.'); }
  function addTrack(draft, input) {
    const normalized = normalizeMusicTrack(input,{now:now()});
    const existing = draft.tracks.find(track=>track.provider===normalized.provider && canonicalJson(track.source)===canonicalJson(normalized.source) && normalized.source !== null);
    if (existing) return existing.id;
    const trackId = id('track_'); draft.tracks.push({id:trackId,...normalized}); return trackId;
  }
  const api = {
    getSnapshot,
    subscribe(listener) { listeners.add(listener); return ()=>listeners.delete(listener); },
    navigateInterior(path) {const next=observerPath(path);if(canonicalJson(next)===canonicalJson(state.observerPath))return;return transaction(draft=>{draft.observerPath=next;});},
    savePlacement(value) {const next=placement(value);if(canonicalJson(next)===canonicalJson(state.placement))return;return transaction(draft=>{draft.placement=next;});},
    saveBookmark(entryId,seconds) {if(!state.queue.some(entry=>entry.id===entryId)||!Number.isFinite(seconds)||seconds<0||seconds>86400)return;return transaction(draft=>{draft.bookmark={entryId,seconds:Math.floor(seconds)};});},
    enqueue(input) {
      return transaction(draft=>{
        const trackId=typeof input==='string' ? requireTrack(draft,input).id : addTrack(draft,input);
        const entryId=id('entry_'); draft.queue.push({id:entryId,trackId});
        draft.selectedEntryId ??= entryId; return entryId;
      });
    },
    select(entryId) { return transaction(draft=>{if(!draft.queue.some(entry=>entry.id===entryId))fail('Queue entry no longer exists.'); draft.selectedEntryId=entryId;}); },
    removeQueueEntry(entryId) {
      return transaction(draft=>{
        const index=draft.queue.findIndex(entry=>entry.id===entryId); if(index<0)fail('Queue entry no longer exists.');
        draft.queue.splice(index,1);
        if(draft.selectedEntryId===entryId)draft.selectedEntryId=draft.queue[index]?.id ?? draft.queue[index-1]?.id ?? null;
      });
    },
    moveQueueEntry(entryId,toIndex) {
      return transaction(draft=>{
        const from=draft.queue.findIndex(entry=>entry.id===entryId);
        if(from<0 || !Number.isInteger(toIndex) || toIndex<0 || toIndex>=draft.queue.length)fail('Invalid queue position.');
        draft.queue.splice(toIndex,0,draft.queue.splice(from,1)[0]);
      });
    },
    step(delta) {
      if(![-1,1].includes(delta))fail('Choose previous or next.');
      const index=state.queue.findIndex(entry=>entry.id===state.selectedEntryId), next=state.queue[index+delta];
      if(!next)return false; api.select(next.id); return true;
    },
    clearQueue() { return transaction(draft=>{draft.queue=[]; draft.selectedEntryId=null;}); },
    toggleFavorite(trackId) {
      return transaction(draft=>{requireTrack(draft,trackId);const index=draft.favorites.indexOf(trackId);if(index<0)draft.favorites.push(trackId);else draft.favorites.splice(index,1);});
    },
    createPlaylist(name, {fromQueue=false}={}) {
      const title=bounded(name,80);if(!title)fail('Name your playlist.');
      return transaction(draft=>{const playlistId=id('playlist_');draft.playlists.push({id:playlistId,name:title,trackIds:fromQueue?draft.queue.map(entry=>entry.trackId):[]});return playlistId;});
    },
    addToPlaylist(playlistId,trackId) {return transaction(draft=>{requireTrack(draft,trackId);requirePlaylist(draft,playlistId).trackIds.push(trackId);});},
    renamePlaylist(playlistId,name) {return transaction(draft=>{const title=bounded(name,80);if(!title)fail('Name your playlist.');requirePlaylist(draft,playlistId).name=title;});},
    removeFromPlaylist(playlistId,index) {return transaction(draft=>{const list=requirePlaylist(draft,playlistId);if(!Number.isInteger(index)||index<0||index>=list.trackIds.length)fail('Invalid playlist position.');list.trackIds.splice(index,1);});},
    deletePlaylist(playlistId) {return transaction(draft=>{requirePlaylist(draft,playlistId);draft.playlists=draft.playlists.filter(list=>list.id!==playlistId);});},
    loadPlaylist(playlistId,{append=false}={}) {
      return transaction(draft=>{const list=requirePlaylist(draft,playlistId), entries=list.trackIds.map(trackId=>({id:id('entry_'),trackId}));draft.queue=append?[...draft.queue,...entries]:entries;if(!append||!draft.selectedEntryId)draft.selectedEntryId=entries[0]?.id??null;});
    },
    carry(input) {
      const content=normalizeContent(input,state.identity);
      if(content.relation==='self') {const existing=state.contents.find(item=>item.relation==='self');if(existing)return existing.id;}
      return transaction(draft=>{const contentId=id('content_');draft.contents.push({id:contentId,...content});return contentId;});
    },
    carrySelf() { return api.carry({kind:'object-ref',objectId:state.identity.objectId,relation:'self',label:'This music object'}); },
    removeContent(contentId) {return transaction(draft=>{if(!draft.contents.some(item=>item.id===contentId))fail('Content no longer exists.');draft.contents=draft.contents.filter(item=>item.id!==contentId);});},
    empty() {return transaction(draft=>{draft.tracks=[];draft.queue=[];draft.selectedEntryId=null;draft.favorites=[];draft.playlists=[];draft.contents=[];});},
    expireMetadata() {if(state.tracks.some(track=>track.provenance==='search'&&track.expiresAt<=now()))return transaction(()=>{});},
    async sealRelic({name='Music relic',note=''}={}) {
      if(state.relic)fail('This object already has an immutable relic core. Its live contents can still change.');
      const sourceRevision=state.revision;
      // Only user-authored structure/opaque local references enter the core.
      // Provider cache, provider IDs, media URLs and rights declarations do not.
      const manifest={name:bounded(name,80)||'Music relic',note:bounded(note,8000),identity:clone(state.identity),queue:clone(state.queue),favorites:[...state.favorites],playlists:clone(state.playlists),contents:clone(state.contents),tracks:state.tracks.map(track=>({id:track.id,provider:track.provider,label:track.provenance==='user'?track.label:'Provider reference',aiGenerated:track.aiGenerated}))};
      const core={kind:'music-relic',sourceObjectId:state.identity.objectId,sourceLineageId:state.identity.lineageId,sourceRevision,sealedAt:new Date(now()).toISOString(),manifest,localOnly:true};
      const digest=await sha256(core);
      if(state.revision!==sourceRevision)fail('Music changed while sealing. Try sealing the current revision again.');
      return transaction(draft=>{draft.relic={...core,digest};return digest;});
    },
    async verifyRelic() {const relic=state.relic;if(!relic)return false;const {digest,...core}=relic;return (await sha256(core))===digest;},
    exportState() {getSnapshot();return JSON.stringify(validateState(state,now()),null,2);},
    importState(serialized) {
      if(typeof serialized!=='string'||serialized.length>MUSIC_LIMITS.bytes)fail('Music import is too large.');
      const imported=validateState(JSON.parse(serialized),now());
      if(imported.identity.objectId!==state.identity.objectId || imported.identity.lineageId!==state.identity.lineageId)fail('Import belongs to a different object; it cannot replace this identity.');
      if(state.relic && canonicalJson(state.relic)!==canonicalJson(imported.relic))fail('An import cannot replace the frozen relic core.');
      return transaction(draft=>{Object.assign(draft,imported,{revision:state.revision});});
    },
  };
  return Object.freeze(api);
}
