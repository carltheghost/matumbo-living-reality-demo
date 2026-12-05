const VIDEO_ID=/^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID=/^[A-Za-z0-9_-]{10,120}$/;

/**
 * Search is opt-in through an authorized adapter. The existing failover parser
 * remains available for explicitly configured endpoints; no public scraper is
 * silently selected. Playback still uses YouTube's privacy-enhanced player.
 */
export const YOUTUBE_SEARCH_PROVIDERS=Object.freeze([]);

/** Accept only public YouTube video and playlist links or raw video IDs. */
export function parseYouTubeInput(value){
  const raw=String(value??'').trim();
  if(VIDEO_ID.test(raw))return Object.freeze({type:'video',id:raw});
  if(!raw)return null;
  let url;
  try{url=new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)?raw:`https://${raw}`);}catch{return null;}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)return null;
  const host=url.hostname.toLowerCase().replace(/^www\./,'');
  if(!['youtube.com','m.youtube.com','music.youtube.com','youtu.be','youtube-nocookie.com'].includes(host))return null;
  if(host==='youtu.be'){
    const id=url.pathname.split('/').filter(Boolean)[0];
    return VIDEO_ID.test(id??'')?Object.freeze({type:'video',id}):null;
  }
  const path=url.pathname.split('/').filter(Boolean);
  const videoId=url.searchParams.get('v')??(['embed','shorts','live'].includes(path[0])?path[1]:null);
  if(videoId&&VIDEO_ID.test(videoId))return Object.freeze({type:'video',id:videoId});
  const playlistId=url.searchParams.get('list');
  if(playlistId&&PLAYLIST_ID.test(playlistId))return Object.freeze({type:'playlist',id:playlistId});
  return null;
}

export function youtubeEmbedUrl(target,{autoplay=false}={}){
  if(!target||!['video','playlist'].includes(target.type))throw Error('Choose a YouTube video or playlist.');
  const id=String(target.id??'');
  if(target.type==='video'&&!VIDEO_ID.test(id))throw Error('That YouTube video ID is not valid.');
  if(target.type==='playlist'&&!PLAYLIST_ID.test(id))throw Error('That YouTube playlist ID is not valid.');
  const url=new URL(target.type==='video'?`https://www.youtube-nocookie.com/embed/${id}`:'https://www.youtube-nocookie.com/embed/videoseries');
  if(target.type==='playlist')url.searchParams.set('list',id);
  url.searchParams.set('playsinline','1');url.searchParams.set('rel','0');url.searchParams.set('controls','1');
  if(autoplay)url.searchParams.set('autoplay','1');
  return url.href;
}

function resultVideoId(item){
  const direct=String(item?.videoId??item?.id?.videoId??item?.id??'');
  if(VIDEO_ID.test(direct))return direct;
  const raw=String(item?.url??'');
  const match=raw.match(/[?&]v=([A-Za-z0-9_-]{11})(?:&|$)/);
  return match?.[1]??null;
}

export function normalizeYoutubeSearchResult(item){
  const id=resultVideoId(item);
  if(!id)return null;
  const title=String(item?.title??item?.snippet?.title??item?.name??'Untitled video').trim().slice(0,240)||'Untitled video';
  const channel=String(item?.uploaderName??item?.snippet?.channelTitle??item?.author??item?.channelName??'').trim().slice(0,240);
  const duration=Number(item?.duration??item?.lengthSeconds);
  return Object.freeze({id,title,channel,duration:Number.isFinite(duration)&&duration>=0?duration:null});
}

/** A deadline is enforced even if an injected adapter ignores its abort signal. */
async function boundedSearch(operation,{signal,timeoutMs}){
  const controller=new AbortController();
  let timer,rejectCancellation;
  const cancelled=new Promise((_,reject)=>{rejectCancellation=reject;});
  const cancel=message=>{controller.abort();rejectCancellation(new Error(message));};
  const abort=()=>cancel('Search cancelled.');
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>cancel('Search timed out.'),Math.max(1,Math.min(30000,Number(timeoutMs)||8000)));
  try{return await Promise.race([Promise.resolve().then(()=>operation(controller.signal)),cancelled]);}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

/** Reuse normalization and failover only for explicitly authorized search sources. */
export async function searchYoutubeVideos(query,{fetchFn=globalThis.fetch,providers=YOUTUBE_SEARCH_PROVIDERS,searchAdapter=null,limit=8,signal,timeoutMs=8000}={}){
  const q=String(query??'').trim().slice(0,240);
  if(!q)throw Error('Type something to search for.');
  if(signal?.aborted)throw Error('Search cancelled.');
  const boundedLimit=Math.max(1,Math.min(20,Number(limit)||8));
  const normalize=payload=>{
    const items=Array.isArray(payload?.items)?payload.items:Array.isArray(payload)?payload:[];
    const seen=new Set();
    return items.map(normalizeYoutubeSearchResult).filter(item=>item&&!seen.has(item.id)&&seen.add(item.id)).slice(0,boundedLimit);
  };
  if(searchAdapter){
    const payload=await boundedSearch(signal=>searchAdapter(q,{signal,limit:boundedLimit}),{signal,timeoutMs});
    return Object.freeze({provider:'authorized-youtube-search',results:Object.freeze(normalize(payload))});
  }
  if(typeof fetchFn!=='function')throw Error('Search is unavailable in this browser.');
  const candidates=(providers??[]).map(String).filter(value=>/^https:\/\//i.test(value)).slice(0,4);
  let lastError=null;
  for(const base of candidates){
    try{
      const payload=await boundedSearch(async requestSignal=>{
        const url=new URL('/search',base);url.searchParams.set('q',q);url.searchParams.set('filter','videos');
        if(url.username||url.password)throw Error('Search endpoints cannot embed credentials.');
        const response=await fetchFn(url.href,{method:'GET',headers:{Accept:'application/json'},credentials:'omit',signal:requestSignal});
        if(!response?.ok)throw Error(`Search provider returned ${response?.status??'an error'}.`);
        return response.json();
      },{signal,timeoutMs});
      const results=normalize(payload);
      if(results.length)return Object.freeze({provider:new URL(base).hostname,results:Object.freeze(results)});
      lastError=Error('Search returned no video references.');
    }catch(error){lastError=error;if(signal?.aborted)throw error;}
  }
  throw lastError??Error('Connect an authorized search adapter, or use the YouTube search link.');
}
