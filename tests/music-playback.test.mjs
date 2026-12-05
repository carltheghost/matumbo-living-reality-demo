import test from 'node:test';
import assert from 'node:assert/strict';
import {createMusicPlayback,youtubeViewportIsUsable} from '../src/render/music-playback.js';

const audio=(id='track-a')=>({id,provider:'audio',source:{url:'/owned.wav'},label:'Own recording',rights:{confirmed:true,basis:'owned',reference:'Recorded for this test'}});

test('play command and readiness are not reported as confirmed playback',async()=>{
  let emit;const player=createMusicPlayback({createAdapter:(_track,onEvent)=>{emit=onEvent;return {play(){},destroy(){}};}});
  await player.play(audio());assert.equal(player.getSnapshot().status,'loading');assert.equal(player.getSnapshot().confirmedPlaying,false);
  emit({status:'ready'});assert.equal(player.getSnapshot().confirmedPlaying,false);
  emit({status:'playing'});assert.equal(player.getSnapshot().confirmedPlaying,true);
  emit({status:'paused'});assert.equal(player.getSnapshot().confirmedPlaying,false);
});

test('one provider is active and stale callbacks cannot revive a replaced or closed player',async()=>{
  const callbacks=[],destroyed=[];
  const player=createMusicPlayback({createAdapter:(track,onEvent)=>{callbacks.push(onEvent);return {play(){},destroy(){destroyed.push(track.id);}};}});
  await player.play(audio('a'));await player.play(audio('b'));assert.deepEqual(destroyed,['a']);
  callbacks[0]({status:'playing'});assert.equal(player.getSnapshot().status,'loading');assert.equal(player.getSnapshot().trackId,'b');
  player.stop();callbacks[1]({status:'playing'});assert.equal(player.getSnapshot().status,'paused');assert.deepEqual(destroyed,['a','b']);
});

test('startup failure invalidates callbacks from the disposed adapter (original counterexample)',async()=>{
  let emit;const player=createMusicPlayback({createAdapter:(_track,onEvent)=>{emit=onEvent;return {play(){throw Error('start failed');},destroy(){}};}});
  await player.play(audio());assert.equal(player.getSnapshot().status,'error');emit({status:'playing'});
  assert.equal(player.getSnapshot().status,'error');assert.equal(player.getSnapshot().confirmedPlaying,false);
});

test('late asynchronous adapter construction is destroyed after stop',async()=>{
  let resolveAdapter,destroyed=0;const player=createMusicPlayback({createAdapter:()=>new Promise(resolve=>{resolveAdapter=resolve;})});
  const pending=player.play(audio());player.stop();resolveAdapter({play(){throw Error('must not play');},destroy(){destroyed++;}});
  assert.equal(await pending,false);assert.equal(destroyed,1);assert.equal(player.getSnapshot().status,'paused');
});

test('blocked autoplay is actionable and never becomes a playing claim',async()=>{
  const player=createMusicPlayback({createAdapter:()=>({play(){const error=Error('Tap the provider player');error.name='NotAllowedError';throw error;},destroy(){}})});
  await player.play(audio());assert.equal(player.getSnapshot().status,'blocked');assert.match(player.getSnapshot().message,/Tap/);assert.equal(player.getSnapshot().confirmedPlaying,false);
});

test('unlicensed, expired and link-only tracks never reach a media adapter',async()=>{
  let calls=0;const player=createMusicPlayback({createAdapter:()=>{calls++;throw Error('should not be called');}});
  await player.play({...audio(),rights:null,aiGenerated:true});assert.equal(player.getSnapshot().status,'error');
  await player.play({provider:'youtube',source:null,provenance:'expired'});assert.equal(player.getSnapshot().status,'blocked');
  await player.play({provider:'spotify',source:{url:'https://open.spotify.com/track/abc'}});assert.equal(player.getSnapshot().status,'external');
  assert.equal(calls,0);
});

test('phone player visibility requires an actual 200 × 200 viewport and half-visible area',()=>{
  const viewport={width:390,height:844},container={left:20,top:90,right:370,bottom:760};
  const rect={left:35,top:300,right:355,bottom:540,width:320,height:240};assert.equal(youtubeViewportIsUsable(rect,container,viewport),true);
  for(const bad of [{...rect,width:199},{...rect,height:199},{...rect,top:700,bottom:940},{...rect,left:-200,right:120}])assert.equal(youtubeViewportIsUsable(bad,container,viewport),false);
});
