import {normalizeMusicTrack, MUSIC_PROVIDERS} from '../domains/music-providers.js';
import {youtubeEmbedUrl} from '../domains/youtube-source.js';

/** One active provider. Commands never count as observed playback. */
export function createMusicPlayback({createAdapter,onChange=()=>{}}={}) {
  let generation=0, adapter=null, snapshot=Object.freeze({status:'idle',trackId:null,message:'Choose music, then press Play.'});
  function report(status,message,trackId=snapshot.trackId) {
    snapshot=Object.freeze({status,trackId,message,confirmedPlaying:status==='playing'});
    try { onChange(snapshot); } catch {}
  }
  function release() {const previous=adapter;adapter=null;try{previous?.destroy?.();}catch{}}
  return Object.freeze({
    getSnapshot:()=>snapshot,
    getPosition(){try{const position=adapter?.getPosition?.();return Number.isFinite(position)&&position>=0?Math.min(86400,position):null;}catch{return null;}},
    async play(input,{startAt=0}={}) {
      const request=++generation; release();
      const trackId=input?.id ?? null;
      let track;
      try {track={id:trackId,...normalizeMusicTrack(input)};}
      catch(error){report('error',error.message,trackId);return false;}
      if(!track.source){report('blocked','This provider reference expired. Add a current link or search again.',trackId);return false;}
      if(!MUSIC_PROVIDERS[track.provider].canPlay){report('external','Open this reference in '+MUSIC_PROVIDERS[track.provider].name+'. In-object streaming is not connected.',trackId);return false;}
      report('loading','Playback requested; waiting for the provider.',trackId);
      const onEvent=event=>{
        if(request!==generation)return;
        if(!['ready','playing','paused','blocked','ended','error'].includes(event?.status))return;
        report(event.status,event.message ?? event.status,trackId);
      };
      try {
        const candidate=await createAdapter(track,onEvent,{startAt:Number.isFinite(startAt)?Math.max(0,Math.min(86400,startAt)):0});
        if(request!==generation){candidate?.destroy?.();return false;}
        adapter=candidate;
        await adapter.play();
        return request===generation;
      } catch(error) {
        if(request===generation){generation++;release();report(error?.name==='NotAllowedError'?'blocked':'error',error?.message || 'Playback could not start.',trackId);}
        return false;
      }
    },
    stop(message='Playback stopped. Press Play to start again.') {generation++;release();report('paused',message);},
    destroy() {generation++;release();report('idle','Player closed.',null);},
  });
}

const apiLoads=new WeakMap();
function loadYouTubeApi(documentRoot,windowRoot) {
  if(windowRoot.YT?.Player)return Promise.resolve(windowRoot.YT);
  if(apiLoads.has(windowRoot))return apiLoads.get(windowRoot);
  const pending=new Promise((resolve,reject)=>{
    const previous=windowRoot.onYouTubeIframeAPIReady;
    const script=documentRoot.createElement('script');script.src='https://www.youtube.com/iframe_api';script.async=true;
    let settled=false;
    const finish=(error)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      if(windowRoot.onYouTubeIframeAPIReady===ready)windowRoot.onYouTubeIframeAPIReady=previous;
      if(error){script.remove();apiLoads.delete(windowRoot);reject(error);}else resolve(windowRoot.YT);
    };
    const ready=()=>{try{previous?.();}finally{windowRoot.YT?.Player?finish():finish(Error('YouTube player API was not available.'));}};
    const timer=setTimeout(()=>finish(Error('YouTube did not respond. Try again or open the provider link.')),12000);
    script.onerror=()=>finish(Error('YouTube could not be reached.'));
    windowRoot.onYouTubeIframeAPIReady=ready;
    documentRoot.head.append(script);
  });
  apiLoads.set(windowRoot,pending);return pending;
}

const YOUTUBE_ERRORS=Object.freeze({2:'Invalid video reference.',5:'YouTube could not use this browser player.',100:'Video unavailable, removed, or private.',101:'This video does not allow embedding.',150:'This video does not allow embedding.',153:'YouTube requires a valid referring origin.'});

/** Official visible iframe + independently authorized HTML audio only. */
export function createBrowserMusicAdapterFactory({documentRoot=globalThis.document,windowRoot=globalThis.window,host,youtubeApi=null}={}) {
  return (track,onEvent,{startAt=0}={})=>{
    if(track.provider==='audio') {
      const audio=documentRoot.createElement('audio');audio.controls=true;audio.preload='none';audio.setAttribute('aria-label','Authorized audio player');
      let disposed=false;
      const emit=(status,message)=>{if(!disposed)onEvent({status,message});};
      audio.addEventListener('playing',()=>emit('playing','Audio element reports playing.'));
      audio.addEventListener('pause',()=>emit('paused','Audio paused.'));
      audio.addEventListener('ended',()=>emit('ended','Track ended.'));
      audio.addEventListener('waiting',()=>emit('ready','Audio buffering.'));
      audio.addEventListener('loadedmetadata',()=>{if(startAt>0&&Number.isFinite(audio.duration))audio.currentTime=Math.min(startAt,Math.max(0,audio.duration-.1));},{once:true});
      audio.addEventListener('error',()=>emit('error','Audio could not load. Check the source, permission, format, and browser access.'));
      audio.src=track.source.url;host.replaceChildren(audio);
      return {play:()=>audio.play(),getPosition:()=>audio.currentTime,destroy(){disposed=true;audio.pause();audio.removeAttribute('src');audio.load();audio.remove();}};
    }
    if(track.provider!=='youtube')throw Error('This provider has no connected playback adapter.');
    const frame=documentRoot.createElement('iframe');frame.title='YouTube player';frame.className='music-youtube-frame';
    frame.setAttribute('allow','autoplay; encrypted-media; picture-in-picture; fullscreen');
    frame.setAttribute('allowfullscreen','');frame.setAttribute('referrerpolicy','strict-origin-when-cross-origin');
    const url=new URL(youtubeEmbedUrl(track.source));url.searchParams.set('enablejsapi','1');
    if(/^https?:/.test(windowRoot.location?.origin ?? ''))url.searchParams.set('origin',windowRoot.location.origin);
    let disposed=false,player=null;
    const emit=(status,message)=>{if(!disposed)onEvent({status,message});};
    return {
      async play(){
        // Creating a player is always behind an explicit Play action.
        frame.src=url.href;host.replaceChildren(frame);
        const api=youtubeApi ?? await loadYouTubeApi(documentRoot,windowRoot);
        if(disposed)return;
        player=new api.Player(frame,{events:{
          onReady(event){if(disposed)return;emit('ready','YouTube is ready; playback is not yet confirmed.');if(startAt>0&&track.source.type==='video')event.target.seekTo?.(startAt,true);event.target.playVideo();},
          onStateChange(event){
            if(event.data===1)emit('playing','YouTube reports playing.');
            else if(event.data===2)emit('paused','YouTube paused.');
            else if(event.data===3)emit('ready','YouTube buffering.');
            else if(event.data===0){
              const playlist=player?.getPlaylist?.();
              if(track.source.type!=='playlist'||(Array.isArray(playlist)&&player.getPlaylistIndex()===playlist.length-1))emit('ended','YouTube item ended.');
            }
          },
          onAutoplayBlocked(){emit('blocked','Your browser blocked playback. Use the visible YouTube Play control.');},
          onError(event){emit('error',YOUTUBE_ERRORS[event.data] ?? 'YouTube player error ('+event.data+').');},
        }});
      },
      getPosition:()=>track.source.type==='video'?player?.getCurrentTime?.():null,
      destroy(){disposed=true;try{player?.destroy?.();}finally{frame.src='about:blank';frame.remove();}},
    };
  };
}

/** Testable view rule; clipping/visibility observers add a second check. */
export function youtubeViewportIsUsable(rect,container,viewport) {
  if(!rect||!container||!viewport||rect.width<200||rect.height<200)return false;
  const width=Math.max(0,Math.min(rect.right,container.right,viewport.width)-Math.max(rect.left,container.left,0));
  const height=Math.max(0,Math.min(rect.bottom,container.bottom,viewport.height)-Math.max(rect.top,container.top,0));
  return width>=200 && height>=200 && width*height>=rect.width*rect.height*.5;
}
