import test from 'node:test';
import assert from 'node:assert/strict';
import {MUSIC_PROVIDERS,normalizeMusicTrack,musicTrackFromInput,safeMusicUrl,createAuthorizedYouTubeSearch} from '../src/domains/music-providers.js';
import {parseYouTubeInput,searchYoutubeVideos,YOUTUBE_SEARCH_PROVIDERS} from '../src/domains/youtube-source.js';

test('AI origin does not grant audio permission',()=>{
  const track={provider:'audio',source:{url:'https://owner.example/track.wav'},aiGenerated:true};
  assert.throws(()=>normalizeMusicTrack(track),/permission/);
  assert.throws(()=>normalizeMusicTrack({...track,rights:{confirmed:true,basis:'invented',reference:'AI'}}),/permission/);
  const accepted=normalizeMusicTrack({...track,rights:{confirmed:true,basis:'owned',reference:'Original recording by the uploader'},token:'must-not-persist'});
  assert.equal(accepted.aiGenerated,true);assert.equal(accepted.rights.verification,'user-declared');assert.equal('token' in accepted,false);
});

test('Spotify and Apple links retain official destinations with no connected streaming capability',()=>{
  const spotify=musicTrackFromInput('https://open.spotify.com/track/123abc?si=tracking');
  assert.equal(spotify.provider,'spotify');assert.equal(spotify.source.url,'https://open.spotify.com/track/123abc');
  const apple=musicTrackFromInput('https://music.apple.com/us/album/a/123?i=456');assert.equal(apple.provider,'apple');assert.match(apple.source.url,/i=456/);
  for(const provider of ['spotify','apple'])assert.equal(MUSIC_PROVIDERS[provider].canPlay,false);
  assert.equal(musicTrackFromInput('https://open.spotify.com.evil.example/track/123'),null);
  assert.equal(musicTrackFromInput('https://music.apple.com.evil.example/us/album/a/123'),null);
});

test('unsafe schemes, credentials, signed audio URLs and provider extraction sources fail closed',()=>{
  for(const source of ['javascript:alert(1)','data:audio/wav;base64,AAAA','file:///private/song.wav','http://example.com/song.wav','https://user:password@example.com/song.wav','https://owner.example/song.wav?token=secret','//example.com/song.wav']){
    assert.throws(()=>safeMusicUrl(source,{localAudio:true}),undefined,source);
  }
  for(const provider of ['youtube.com','youtube-nocookie.com','googlevideo.com','spotify.com','scdn.co','music.apple.com']){
    for(const host of [provider,provider.toUpperCase(),'www.'+provider,'a.'+provider,provider+'.']){
      assert.throws(()=>safeMusicUrl('https://'+host+'/media',{localAudio:true}),/official provider/,host);
    }
  }
  assert.equal(safeMusicUrl('/tests/owned.wav',{localAudio:true}),'/tests/owned.wav');
  assert.equal(safeMusicUrl('http://127.0.0.1:8080/test.wav',{localAudio:true}),'http://127.0.0.1:8080/test.wav');
});

test('YouTube link parsing rejects credential-bearing URLs and unsupported protocols',()=>{
  for(const url of ['ftp://youtube.com/watch?v=M7lc1UVf-VE','https://u:p@youtube.com/watch?v=M7lc1UVf-VE','https://youtube.com:444/watch?v=M7lc1UVf-VE'])assert.equal(parseYouTubeInput(url),null);
});

test('default search makes zero requests to unconfigured metadata mirrors',async()=>{
  assert.deepEqual(YOUTUBE_SEARCH_PROVIDERS,[]);let requests=0;
  await assert.rejects(searchYoutubeVideos('ambient',{fetchFn:()=>{requests++;}}),/authorized/);assert.equal(requests,0);
});

test('authorized official search results reuse normalization and deduplicate video IDs',async()=>{
  let captured;
  const found=await searchYoutubeVideos('ambient',{searchAdapter:async(query,options)=>{captured={query,options};return {items:[{id:{videoId:'M7lc1UVf-VE'},snippet:{title:'A title',channelTitle:'An artist'}},{id:{videoId:'M7lc1UVf-VE'},snippet:{title:'Duplicate'}},{id:{channelId:'not-video'}}]};}});
  assert.equal(captured.query,'ambient');assert.equal(captured.options.limit,8);assert.equal(found.results.length,1);
  assert.equal(found.results[0].title,'A title');assert.equal(found.results[0].channel,'An artist');
});

test('search deadlines also reject an adapter that ignores AbortSignal',async()=>{
  await assert.rejects(searchYoutubeVideos('slow',{timeoutMs:5,searchAdapter:()=>new Promise(()=>{})}),/timed out/);
  await assert.rejects(searchYoutubeVideos('slow',{timeoutMs:5,providers:['https://authorized.example'],fetchFn:()=>new Promise(()=>{})}),/timed out/);
});

test('cancellation rejects an uncooperative search adapter and aborts its signal',async()=>{
  const controller=new AbortController();let received;
  const pending=searchYoutubeVideos('cancel',{signal:controller.signal,searchAdapter:(_query,{signal})=>{received=signal;return new Promise(()=>{});}});
  await Promise.resolve();controller.abort();await assert.rejects(pending,/cancelled/);assert.equal(received.aborted,true);
});

test('authorized search backend cannot be a cross-origin credential exfiltration proxy',async()=>{
  assert.throws(()=>createAuthorizedYouTubeSearch({origin:'https://matumbo.example',endpoint:'https://elsewhere.example/api'}),/same-origin/);
  const calls=[];const search=createAuthorizedYouTubeSearch({origin:'https://matumbo.example',fetchFn:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({items:[]})};}});
  await search('one two',{limit:4});assert.match(calls[0].url,/^https:\/\/matumbo\.example\/api\/music\/youtube\/search\?q=one\+two&maxResults=4$/);
  assert.equal(calls[0].options.credentials,'same-origin');assert.deepEqual(calls[0].options.headers,{Accept:'application/json'});
});
