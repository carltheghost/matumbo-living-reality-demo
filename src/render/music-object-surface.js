import {createMusicObject, MUSIC_STORAGE_KEY} from '../domains/music-object.js';
import {MUSIC_METADATA_TTL_MS, MUSIC_PROVIDERS, musicTrackFromInput, musicTrackLabel, musicTrackUrl, searchMusic} from '../domains/music-providers.js';
import {createMusicPlayback, createBrowserMusicAdapterFactory, youtubeViewportIsUsable} from './music-playback.js';
import {createMusicSpaceClient, musicSpaceDiagnosticSnapshot} from '../domains/music-space-client.js';
import {createMusicInterior} from './music-interior.js';

const STYLE=`
#youtube-player-console{position:relative;box-sizing:border-box;color:#e6e8e1;font:14px/1.5 system-ui,sans-serif;padding:16px;overflow:auto;overscroll-behavior:contain;pointer-events:auto}
#youtube-player-console[hidden],#youtube-player-console [hidden]{display:none!important}
#youtube-player-console:not([data-lens-surface-attached=true]):not([data-music-standalone=true]){display:none!important}
#youtube-player-console *{box-sizing:border-box}
#youtube-player-console header,#youtube-player-console .music-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#youtube-player-console header{justify-content:space-between;margin-bottom:12px}
#youtube-player-console h2{font-size:25px;margin:0;color:#f5dfad;letter-spacing:-.025em}
#youtube-player-console h3{font-size:16px;margin:8px 0}
#youtube-player-console .music-kicker{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#c3aa7c}
#youtube-player-console button,#youtube-player-console input,#youtube-player-console select,#youtube-player-console textarea{font:inherit;color:inherit;min-height:44px;border:1px solid #65736a;border-radius:9px;padding:9px 11px;background:#10202a;max-width:100%}
#youtube-player-console button{cursor:pointer;touch-action:manipulation}
#youtube-player-console button:disabled{opacity:.4;cursor:default}
#youtube-player-console button[aria-pressed=true]{border-color:#e4c786;background:#3f3927}
#youtube-player-console :focus-visible{outline:3px solid #9fe3dd!important;outline-offset:3px}
#youtube-player-console a{color:#c4e5de;overflow-wrap:anywhere}
#youtube-player-console form{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
#youtube-player-console input[type=search],#youtube-player-console input[type=text],#youtube-player-console input[type=url],#youtube-player-console textarea{min-width:0;flex:1 1 200px;width:100%}
#youtube-player-console label{display:block;margin:4px 0;color:#c7d2c9}
#youtube-player-console input[type=checkbox]{min-height:20px;width:20px;vertical-align:middle}
#youtube-player-console .music-import{display:block}
#youtube-player-console .music-import select{width:100%}
#youtube-player-console .music-status{margin:6px 0;color:#bfcfc5;overflow-wrap:anywhere}
#youtube-player-console .music-notice{color:#e8cd8c;min-height:22px}
#youtube-player-console .music-player{width:100%;min-width:200px;min-height:220px;margin:10px 0;background:#071119;border-radius:10px;overflow:visible}
#youtube-player-console .music-player:empty::before{content:'Your player opens here after you press Play.';display:block;padding:20px;color:#91a79e}
#youtube-player-console .music-youtube-frame{display:block;width:100%;height:240px;min-width:200px;min-height:200px;border:0;background:#05090d}
#youtube-player-console audio{display:block;width:100%;min-height:54px}
#youtube-player-console .music-now{font-size:16px;font-weight:600;overflow-wrap:anywhere}
#youtube-player-console .music-tabs{display:flex;gap:5px;flex-wrap:wrap;margin:14px 0 8px;border-bottom:1px solid #536154;padding-bottom:10px}
#youtube-player-console .music-list{display:grid;gap:7px;margin:8px 0;padding:0;list-style:none}
#youtube-player-console .music-item{padding:10px;border:1px solid #394d4b;border-radius:9px;background:#081820a8;overflow-wrap:anywhere}
#youtube-player-console .music-item[data-selected=true]{border-color:#c7aa6a}
#youtube-player-console .music-item strong{display:block;font-size:14px}
#youtube-player-console .music-item small{display:block;color:#99ada2;margin-bottom:7px}
#youtube-player-console .music-item button{font-size:12px;padding:8px;min-height:44px}
#youtube-player-console .music-hint{color:#a6b6ab;font-size:12px;overflow-wrap:anywhere}
#youtube-player-console details{border-top:1px solid #394d4b;margin-top:12px;padding-top:10px}
#youtube-player-console summary{min-height:44px;cursor:pointer;display:list-item}
#youtube-player-console pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,monospace}
#youtube-player-console .music-danger{border-color:#b58277}
#youtube-player-console .music-interior-children{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0}
#youtube-player-console .music-interior-children button{min-height:76px;white-space:normal}
#youtube-player-console .music-studio-form>label{width:100%}
#youtube-player-console[data-music-listener=true]>form,#youtube-player-console[data-music-listener=true]>a,#youtube-player-console[data-music-listener=true]>ul,#youtube-player-console[data-music-listener=true]>details,#youtube-player-console[data-music-listener=true]>[data-music-current],#youtube-player-console[data-music-listener=true] [data-music-view]:not([data-music-view=interior]){display:none!important}
/* This surface supplies its own compact flow inside the existing object skin.
   Generic console composition otherwise stretches every row into a large card. */
body.assembly-mode #reality-assembly #youtube-player-console[data-lens-surface-attached=true]{display:block!important}
/* Keep controls inside the wave's inscribed rectangle. The canonical rules
   continue to own sphere, native-facet, and custom-profile safe insets. */
body.assembly-mode #reality-assembly #youtube-player-console[data-object-shape=wave]:not([data-profiled-surface=true]){padding-block:calc(var(--lens-surface-height)*.14 + 12px)!important;scroll-padding-block:calc(var(--lens-surface-height)*.14 + 12px)!important}
body.assembly-mode #reality-assembly #youtube-player-console>header{display:flex!important;flex-wrap:nowrap!important;gap:8px!important;margin:0 0 6px!important}
body.assembly-mode #reality-assembly #youtube-player-console>header>[data-music-back]{flex:0 0 auto!important;width:auto!important;min-width:64px!important}
body.assembly-mode #reality-assembly #youtube-player-console:not([data-music-listener=true]) [data-yt-form]{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;gap:7px!important}
body.assembly-mode #reality-assembly #youtube-player-console [data-yt-form]>button{flex:none!important;font-size:14px!important;padding:8px!important}
body.assembly-mode #reality-assembly #youtube-player-console .music-tabs{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:5px!important}
body.assembly-mode #reality-assembly #youtube-player-console .music-tabs button{font-size:14px!important;padding:8px 4px!important;min-width:0!important}
body.assembly-mode #reality-assembly #youtube-player-console .music-hint{font-size:13px!important;margin:5px 0!important}
#youtube-player-console .music-notice:empty{display:none}
#youtube-player-console .music-player[data-provider=audio]{min-height:64px}
#youtube-player-console .music-player[data-provider=spotify],#youtube-player-console .music-player[data-provider=apple]{display:none}
@media(prefers-reduced-motion:no-preference){#youtube-player-console h2{animation:music-arrive .4s ease-out}@keyframes music-arrive{from{opacity:.4}to{opacity:1}}}
`;
const surfaces=new WeakMap();
const PAGE_SIZE=30;

/** The existing CSS3D rig owns this element. There is no fixed-player fallback. */
export function createMusicObjectSurface({documentRoot=globalThis.document,windowRoot=documentRoot?.defaultView ?? globalThis.window,storage,store:providedStore=null,spaceClient:providedClient=null,fetchFn=globalThis.fetch,searchAdapter=null,searchProviders=[],onClose=null,mount=null,createAdapter=null}={}) {
  if(!documentRoot)throw Error('A document is required for the music object.');
  if(surfaces.has(documentRoot))return surfaces.get(documentRoot);
  let storageWarning='';
  let music=providedStore;
  if(!music){
    try{music=createMusicObject({storage:storage===undefined?windowRoot?.localStorage:storage});}
    catch(error){storageWarning=error.message+' Changes in this session are not saved. Existing saved data has been preserved.';music=createMusicObject();}
  }
  const style=documentRoot.createElement('style');style.id='youtube-object-surface-style';style.textContent=STYLE;documentRoot.head.append(style);
  const panel=documentRoot.createElement('article');panel.id='youtube-player-console';panel.hidden=true;panel.dataset.noPanelDrag='true';panel.setAttribute('aria-labelledby','music-object-title');
  if(mount)panel.dataset.musicStandalone='true';
  panel.innerHTML=`
    <header><div><span class="music-kicker">maTumbo · living music object</span><h2 id="music-object-title">Music</h2></div><button type="button" data-music-back aria-label="Back one level">Back</button></header>
    <p class="music-hint" data-music-storage></p>
    <form data-yt-form role="search"><input data-yt-input type="search" autocomplete="off" placeholder="Search YouTube or paste a video / playlist link" aria-label="Search music or paste a provider link"><button type="submit">Find / Add</button></form>
    <a data-yt-search target="_blank" rel="noopener noreferrer" aria-disabled="true">Search on YouTube ↗</a>
    <ul class="music-list" data-yt-results hidden aria-label="YouTube search results"></ul>
    <details data-audio-import><summary>Add authorized audio</summary><form class="music-import" data-music-audio-form>
      <label>Permanent HTTPS audio URL<input type="text" data-audio-url required placeholder="https://your-source.example/song.mp3"></label>
      <label>Track title<input type="text" data-audio-title required maxlength="240"></label>
      <label>Creator<input type="text" data-audio-creator maxlength="240"></label>
      <label><input type="checkbox" data-audio-ai> AI-generated or AI-assisted</label>
      <label>Permission basis<select data-audio-basis><option value="owned">I own the recording and have playback rights</option><option value="licensed">Licensed to me for this playback</option><option value="public-domain">Public domain</option><option value="cc0">CC0</option><option value="cc-by">CC BY (keep attribution)</option></select></label>
      <label>Permission / attribution source<input type="text" data-audio-reference required maxlength="1000" placeholder="License link or your authorship declaration"></label>
      <label><input type="checkbox" data-audio-confirm required> I have permission to play this source here</label>
      <p class="music-hint">Your declaration is recorded. AI provenance alone does not establish rights.</p><button type="submit">Add audio to queue</button>
    </form></details>
    <p class="music-notice" data-music-notice role="status" aria-live="polite"></p>
    <section data-music-current aria-label="Current music"><p class="music-now" data-music-now>No track selected</p><p class="music-hint" data-music-source></p>
      <div class="music-row"><button type="button" data-music-previous aria-label="Previous queue item">Previous</button><button type="button" data-music-play>Play</button><button type="button" data-music-next aria-label="Next queue item">Next</button><button type="button" data-music-favorite>Favorite</button></div>
      <p class="music-status" data-yt-status role="status" aria-live="polite">Choose music, then press Play.</p>
      <a data-music-provider-link target="_blank" rel="noopener noreferrer" hidden>Open at provider ↗</a>
      <div class="music-player" data-music-player aria-label="Visible provider player"></div>
    </section>
    <nav class="music-tabs" aria-label="Music contents"><button type="button" data-music-view="queue">Queue</button><button type="button" data-music-view="favorites">Favorites</button><button type="button" data-music-view="playlists">Playlists</button><button type="button" data-music-view="contents">Contents</button><button type="button" data-music-view="relic">Relic</button><button type="button" data-music-view="interior">Enter object</button></nav>
    <section data-music-body aria-label="Music library contents"></section>
    <details><summary>Object data &amp; provider information</summary><p class="music-hint" data-music-identity></p><p class="music-hint">Saved in this browser. Queues do not download provider media. Local favorites are not provider likes. YouTube plays only in a visible official player. Spotify and Apple Music open at their provider; streaming accounts are not connected.</p>
      <div class="music-row"><button type="button" data-music-export>Export object data</button><button type="button" data-music-reload>Reload saved music</button><button type="button" data-music-empty class="music-danger">Empty live contents</button><button type="button" data-music-delete class="music-danger">Delete saved music data</button></div>
      <label>Restore a backup of this object<input type="file" data-music-import accept="application/json,.json"></label>
      <p class="music-hint">A relic is a local immutable record. It does not mint a token, transfer rights, or copy provider recordings. Search metadata expires after 30 days.</p>
    </details>`;
  (mount ?? documentRoot.body).append(panel);
  const find=selector=>panel.querySelector(selector), body=find('[data-music-body]'), host=find('[data-music-player]'), input=find('[data-yt-input]'), results=find('[data-yt-results]');
  let interiorPath=[...music.getSnapshot().observerPath],view=interiorPath.length?'interior':'queue',page=0,playlistId=null,attached=Boolean(mount),destroyed=false,searchToken=0,searchAbort=null,lastQuery='',lastProvider=null,resultCount=0,watch=null,lastEntry=music.getSnapshot().selectedEntryId;
  let emptyArmed=false,deleteArmed=false,relicVerified=null,expiryTimer=null,resultsExpiresAt=Infinity;
  let playingEntryId=null;
  const notice=message=>{find('[data-music-notice]').textContent=message;};
  const spaceClient=providedClient??createMusicSpaceClient({identity:music.getSnapshot().identity,fetchFn,location:windowRoot.location,history:windowRoot.history});
  let connectedOnce=false,lastSpaceRole=null;
  // Local form text belongs to this live owner. It is never a protected
  // projection, diagnostic field, saved object facet, receipt, or relic.
  let playlistNameDraft='';
  const draftSessionKey=()=>{const session=spaceClient.getSnapshot().session;return session?session.role+':'+(session.objectId??music.getSnapshot().identity.objectId):null;};
  let lastDraftSession=draftSessionKey();
  function clearPlaylistNameDraft(){playlistNameDraft='';const field=body.querySelector('[aria-label="Playlist name"]');if(field)field.value='';}
  const interior=createMusicInterior({documentRoot,store:music,client:spaceClient,notice,location:windowRoot.location,navigate:navigateInterior,redraw(){
    const draftSession=draftSessionKey();if(draftSession!==lastDraftSession){clearPlaylistNameDraft();lastDraftSession=draftSession;}
    const role=spaceClient.getSnapshot().session?.role??null,listener=role==='listener';panel.dataset.musicListener=String(listener);
    if(listener&&lastSpaceRole!=='listener'){cancelSearch();stopPlayback('Read-only shared playlist.');view='interior';interiorPath=['interior','playlist'];}
    lastSpaceRole=role;
    if(view==='interior')renderBody();
  }});
  function navigateInterior(path){interiorPath=[...path];view=path.length?'interior':'queue';if(spaceClient.getSnapshot().session?.role!=='listener')music.navigateInterior(path);renderBody();body.querySelector('h3')?.setAttribute('tabindex','-1');body.querySelector('h3')?.focus({preventScroll:true});}
  const safe=fn=>(...args)=>{try{const result=fn(...args);if(result?.catch)result.catch(error=>{notice(error.message);renderStorage();});return result;}catch(error){notice(error.message);renderStorage();}};
  function element(tag,text,attrs={}) {const node=documentRoot.createElement(tag);if(text!==undefined)node.textContent=text;for(const [key,value]of Object.entries(attrs))node.setAttribute(key,value);return node;}
  function button(label,action,attrs={}) {const node=element('button',label,{type:'button',...attrs});node.addEventListener('click',safe(action));return node;}
  const current=()=>{const state=music.getSnapshot(),entry=state.queue.find(item=>item.id===state.selectedEntryId);return state.tracks.find(track=>track.id===entry?.trackId)??null;};
  function renderStorage(){const state=music.getSnapshot();find('[data-music-storage]').textContent=storageWarning || state.persistence.error || (state.persistence.durable?'Saved in this browser · revision '+state.revision:'Session only · storage unavailable');}
  function playableView(){
    if(panel.hidden||!attached||documentRoot.hidden)return false;
    if(current()?.provider!=='youtube')return true;
    if(!['rectangle','square','cube','phone',undefined].includes(panel.dataset.objectShape))return false;
    const rect=(host.querySelector('iframe')??host).getBoundingClientRect();
    return youtubeViewportIsUsable(rect,panel.getBoundingClientRect(),{width:windowRoot.innerWidth,height:windowRoot.innerHeight});
  }
  const playback=createMusicPlayback({createAdapter:createAdapter ?? createBrowserMusicAdapterFactory({documentRoot,windowRoot,host}),onChange(state){
    find('[data-yt-status]').textContent=state.message;find('[data-yt-status]').dataset.playbackState=state.status;
    find('[data-music-play]').textContent=['loading','ready','playing'].includes(state.status)?'Stop':'Play';
    if(['loading','ready','playing'].includes(state.status)){
      if(watch===null)watch=windowRoot.setInterval(()=>{if(!playableView())stopPlayback('Playback paused because the player is no longer visible. Return to it and press Play.');},250);
    }else if(watch!==null){windowRoot.clearInterval(watch);watch=null;}
    if(state.status==='ended')queueMicrotask(()=>{if(!destroyed&&!panel.hidden&&attached&&playback.getSnapshot()===state)safe(()=>{if(music.step(1))return playCurrent();})();});
  }});
  async function playCurrent(){
    music.expireMetadata();
    const track=current();if(!track){notice('Add a track to your queue first.');return;}
    if(!MUSIC_PROVIDERS[track.provider].canPlay){await playback.play(track);return;}
    host.scrollIntoView?.({block:'nearest',behavior:'instant'});
    if(!playableView()){notice('Show at least 200 × 200 pixels of the YouTube player. Use a rectangular or phone object face and bring it into view.');return;}
    notice('');const saved=music.getSnapshot().bookmark;playingEntryId=music.getSnapshot().selectedEntryId;await playback.play(track,{startAt:saved?.entryId===playingEntryId?saved.seconds:0});
  }
  function captureBookmark(){const seconds=playback.getPosition();if(playingEntryId&&seconds!==null){const saved=music.getSnapshot().bookmark;if(saved?.entryId===playingEntryId&&saved.seconds===Math.floor(seconds))return;try{music.saveBookmark(playingEntryId,seconds);}catch(error){notice(error.message);renderStorage();}}}
  function stopPlayback(message){captureBookmark();playback.stop(message);}
  function cancelSearch(){searchToken++;searchAbort?.abort();searchAbort=null;find('[data-yt-form] button').disabled=false;}
  function updateSearchLink(){const query=input.value.trim(),link=find('[data-yt-search]');link.href=query?'https://www.youtube.com/results?search_query='+encodeURIComponent(query):'#';link.setAttribute('aria-disabled',String(!query));link.tabIndex=query?0:-1;}
  async function doSearch(){
    cancelSearch();const raw=input.value.trim();updateSearchLink();results.replaceChildren();results.hidden=true;resultCount=0;
    const target=musicTrackFromInput(raw);
    if(target){music.enqueue(target);notice('Added to your queue. Press Play when ready.');return;}
    if(!raw){notice('Type a title or paste a provider link.');return;}
    const token=searchToken;searchAbort=new AbortController();const submit=find('[data-yt-form] button');submit.disabled=true;notice('Searching YouTube…');
    try{
      const found=await searchMusic(raw,{fetchFn,searchAdapter,providers:searchProviders,signal:searchAbort.signal});
      if(destroyed||token!==searchToken)return;
      lastQuery=raw;lastProvider=found.provider;resultCount=found.results.length;
      const retrievedAt=Date.now();resultsExpiresAt=retrievedAt+MUSIC_METADATA_TTL_MS;
      for(const item of found.results){
        const row=element('li',undefined,{class:'music-item'});row.append(element('strong',item.title),element('small','YouTube · '+item.channel));
        row.append(button('Add to queue',()=>{if(Date.now()>=retrievedAt+MUSIC_METADATA_TTL_MS)throw Error('This search result expired. Search again.');music.enqueue({provider:'youtube',source:{type:'video',id:item.id},label:'YouTube search selection',provenance:'search',expiresAt:retrievedAt+MUSIC_METADATA_TTL_MS,cache:{title:item.title,channel:item.channel}});notice('YouTube reference added. Availability is checked by the official player.');}));results.append(row);
      }
      results.hidden=!resultCount;notice(resultCount+' YouTube result'+(resultCount===1?'':'s')+'. Playback availability has not been verified.');scheduleExpiry();
    }catch(error){if(token===searchToken){lastQuery=raw;lastProvider=null;notice(error.message);}}
    finally{if(token===searchToken)submit.disabled=false;}
  }
  function pagination(items,renderItem){
    const list=element('ul',undefined,{class:'music-list'}),maxPage=Math.max(0,Math.ceil(items.length/PAGE_SIZE)-1);page=Math.min(page,maxPage);
    items.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).forEach((item,index)=>list.append(renderItem(item,page*PAGE_SIZE+index)));body.append(list);
    if(items.length>PAGE_SIZE){const pager=element('div',undefined,{class:'music-row'});pager.append(button('Previous page',()=>{page=Math.max(0,page-1);renderBody();}),element('span',`${page+1} / ${maxPage+1}`),button('Next page',()=>{page=Math.min(maxPage,page+1);renderBody();}));body.append(pager);}
  }
  function trackRow(track,entry,index){
    const state=music.getSnapshot(),row=element('li',undefined,{class:'music-item','data-selected':String(entry?.id===state.selectedEntryId)});
    row.append(element('strong',musicTrackLabel(track)),element('small',[MUSIC_PROVIDERS[track.provider].name,track.creator,track.aiGenerated?'AI-generated / assisted':'',track.provider==='audio'?'Permission: '+track.rights.basis+' · '+track.rights.reference:track.provenance==='expired'?'Refresh required':''].filter(Boolean).join(' · ')));
    const actions=element('div',undefined,{class:'music-row'});
    if(entry){
      actions.append(button('Play',()=>{music.select(entry.id);return playCurrent();},{'aria-label':'Play '+musicTrackLabel(track)}));
      const up=button('↑',()=>music.moveQueueEntry(entry.id,index-1),{'aria-label':'Move up '+musicTrackLabel(track)});up.disabled=index===0;
      const down=button('↓',()=>music.moveQueueEntry(entry.id,index+1),{'aria-label':'Move down '+musicTrackLabel(track)});down.disabled=index===state.queue.length-1;
      actions.append(up,down,button('Remove',()=>music.removeQueueEntry(entry.id),{'aria-label':'Remove queue item '+musicTrackLabel(track)}));
    }else actions.append(button('Queue',()=>music.enqueue(track.id)));
    actions.append(button(state.favorites.includes(track.id)?'★ Favorited':'☆ Favorite',()=>music.toggleFavorite(track.id),{'aria-label':'Toggle favorite '+musicTrackLabel(track),'aria-pressed':String(state.favorites.includes(track.id))}));
    row.append(actions);return row;
  }
  function renderBody(){
    const state=music.getSnapshot();body.replaceChildren();
    panel.querySelectorAll('[data-music-view]').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.musicView===view)));
    if(view==='interior'){interior.draw(body,interiorPath);return;}
    delete body.dataset.musicRegion;delete body.dataset.musicPath;
    if(view==='queue'){
      body.append(element('h3','Queue · '+state.queue.length));
      if(!state.queue.length)body.append(element('p','An empty object is still yours. Add music, carry a note, or keep it empty.',{class:'music-hint'}));
      else{body.append(button('Clear queue',()=>music.clearQueue()));pagination(state.queue,(entry,index)=>trackRow(state.tracks.find(track=>track.id===entry.trackId),entry,index));}
    }else if(view==='favorites'){
      body.append(element('h3','maTumbo favorites · '+state.favorites.length));
      if(!state.favorites.length)body.append(element('p','Favorite a track to keep it here. These are local favorites, separate from provider accounts.',{class:'music-hint'}));
      pagination(state.favorites,trackId=>trackRow(state.tracks.find(track=>track.id===trackId)));
    }else if(view==='playlists'){
      const form=element('form'),name=element('input',undefined,{type:'text',maxlength:'80',placeholder:'Playlist name','aria-label':'Playlist name',required:''});
      name.value=playlistNameDraft;name.addEventListener('input',()=>{if(!destroyed&&!panel.hidden&&attached&&name.isConnected&&name.closest('[data-music-body]')===body)playlistNameDraft=name.value.slice(0,80);});
      form.append(name,element('button','Save queue as playlist',{type:'submit'}));form.addEventListener('submit',safe(event=>{event.preventDefault();playlistId=music.createPlaylist(name.value,{fromQueue:true});clearPlaylistNameDraft();renderBody();notice('Playlist saved.');}));body.append(form);
      if(!state.playlists.length){body.append(element('p','Save your queue, including an empty one, as a named playlist.',{class:'music-hint'}));return;}
      if(!state.playlists.some(list=>list.id===playlistId))playlistId=state.playlists[0].id;
      const select=element('select',undefined,{'aria-label':'Saved playlist'});for(const list of state.playlists){const option=element('option',list.name,{value:list.id});select.append(option);}select.value=playlistId;select.addEventListener('change',()=>{playlistId=select.value;page=0;renderBody();});body.append(select);
      const list=state.playlists.find(item=>item.id===playlistId),actions=element('div',undefined,{class:'music-row'});
      actions.append(button('Load queue',()=>{music.loadPlaylist(list.id);view='queue';page=0;renderBody();}),button('Append to queue',()=>music.loadPlaylist(list.id,{append:true})),button('Add selected track',()=>{const track=current();if(!track)throw Error('Select a queue track first.');music.addToPlaylist(list.id,track.id);}),button('Delete playlist',()=>music.deletePlaylist(list.id)));
      body.append(actions);
      const rename=element('form'),renameInput=element('input',undefined,{type:'text','aria-label':'Rename playlist',maxlength:'80',required:''});renameInput.value=list.name;rename.append(renameInput,element('button','Rename',{type:'submit'}));rename.addEventListener('submit',safe(event=>{event.preventDefault();music.renamePlaylist(list.id,renameInput.value);}));body.append(rename);
      pagination(list.trackIds,(trackId,index)=>{const track=state.tracks.find(track=>track.id===trackId),row=trackRow(track);row.append(button('Remove from playlist',()=>music.removeFromPlaylist(list.id,index)));return row;});
    }else if(view==='contents'){
      body.append(element('h3','Carried contents · '+state.contents.length),element('p','Carry notes, bounded JSON data, and references to other objects—including this one. A reference does not copy or execute its target.',{class:'music-hint'}),button('Carry myself',()=>music.carrySelf(),{'data-music-self':''}));
      const form=element('form'),kind=element('select',undefined,{'aria-label':'Content kind'});for(const [value,label]of [['note','Note'],['object-ref','Object reference'],['data','JSON data']])kind.append(element('option',label,{value}));
      const label=element('input',undefined,{type:'text',placeholder:'Content label','aria-label':'Content label'}),value=element('textarea',undefined,{placeholder:'Note, obj_ identity, or JSON','aria-label':'Content value',required:'',rows:'3'});
      form.append(kind,label,value,element('button','Carry content',{type:'submit'}));form.addEventListener('submit',safe(event=>{event.preventDefault();music.carry({kind:kind.value,label:label.value,...(kind.value==='note'?{text:value.value}:kind.value==='data'?{value:JSON.parse(value.value)}:{objectId:value.value.trim()})});}));body.append(form);
      pagination(state.contents,item=>{const row=element('li',undefined,{class:'music-item'});row.append(element('strong',item.label),element('p',item.kind==='note'?item.text:item.kind==='object-ref'?(item.relation==='self'?'Self → ':'Object → ')+item.objectId:JSON.stringify(item.value)),button('Remove content',()=>music.removeContent(item.id)));return row;});
    }else if(view==='relic'){
      body.append(element('h3',state.relic?'Relic core sealed':'Become a music relic'),element('p','The same object keeps its identity. Seal a frozen record of user-authored contents and local references; keep changing the living queue around it.',{class:'music-hint'}));
      if(state.relic){body.append(element('p','Local snapshot · '+state.relic.sealedAt),element('pre',state.relic.digest),element('p',relicVerified===null?'Digest not checked in this session.':relicVerified?'SHA-256 matches this local manifest.':'Digest mismatch. This relic data was changed.'),button('Verify relic',async()=>{relicVerified=await music.verifyRelic();renderBody();}));}
      else{const form=element('form'),name=element('input',undefined,{type:'text',placeholder:'Relic name','aria-label':'Relic name',maxlength:'80'}),note=element('textarea',undefined,{placeholder:'A note for this relic','aria-label':'Relic note',rows:'2'});form.append(name,note,element('button','Seal local relic',{type:'submit'}));form.addEventListener('submit',safe(async event=>{event.preventDefault();await music.sealRelic({name:name.value,note:note.value});relicVerified=await music.verifyRelic();renderBody();notice('Relic sealed locally. Object identity preserved.');}));body.append(form);}
    }
  }
  function scheduleExpiry(){
    if(expiryTimer!==null)windowRoot.clearTimeout(expiryTimer);
    const state=music.getSnapshot(),deadline=Math.min(resultsExpiresAt,...state.tracks.filter(track=>track.provenance==='search').map(track=>track.expiresAt));
    expiryTimer=Number.isFinite(deadline)?windowRoot.setTimeout(()=>{expiryTimer=null;if(Date.now()>=resultsExpiresAt){results.replaceChildren();results.hidden=true;resultCount=0;resultsExpiresAt=Infinity;}render();},Math.max(1,Math.min(2_147_000_000,deadline-Date.now()))):null;
  }
  function render(){
    const state=music.getSnapshot(),track=current();
    if(lastEntry!==state.selectedEntryId){lastEntry=state.selectedEntryId;stopPlayback('Queue selection changed. Press Play when ready.');}
    renderStorage();find('[data-music-identity]').textContent='Object '+state.identity.objectId+' · renderer reference: youtube · '+(state.relic?'relic core sealed':'living');
    find('[data-music-now]').textContent=track?musicTrackLabel(track):'No track selected';
    find('[data-music-current]').hidden=!track;host.dataset.provider=track?.provider??'';
    find('[data-music-source]').textContent=track?[MUSIC_PROVIDERS[track.provider].name,track.aiGenerated?'AI-generated / assisted':'',track.creator].filter(Boolean).join(' · '):'Your object can carry music, other contents, or nothing.';
    const link=find('[data-music-provider-link]'),url=musicTrackUrl(track);link.hidden=!url;if(url)link.href=url;else link.removeAttribute('href');
    const favorite=find('[data-music-favorite]');favorite.disabled=!track;favorite.textContent=track&&state.favorites.includes(track.id)?'★ Favorited':'☆ Favorite';favorite.setAttribute('aria-pressed',String(Boolean(track&&state.favorites.includes(track.id))));
    find('[data-music-play]').disabled=!track;const index=state.queue.findIndex(entry=>entry.id===state.selectedEntryId);find('[data-music-previous]').disabled=index<=0;find('[data-music-next]').disabled=index<0||index>=state.queue.length-1;
    renderBody();scheduleExpiry();
  }
  const unsubscribe=music.subscribe(render);
  find('[data-yt-form]').addEventListener('submit',safe(event=>{event.preventDefault();return doSearch();}));input.addEventListener('input',updateSearchLink);
  find('[data-yt-search]').addEventListener('click',event=>{if(!input.value.trim())event.preventDefault();});
  find('[data-music-audio-form]').addEventListener('submit',safe(event=>{
    event.preventDefault();music.enqueue({provider:'audio',source:{url:find('[data-audio-url]').value},label:find('[data-audio-title]').value,creator:find('[data-audio-creator]').value,aiGenerated:find('[data-audio-ai]').checked,rights:{basis:find('[data-audio-basis]').value,reference:find('[data-audio-reference]').value,confirmed:find('[data-audio-confirm]').checked}});find('[data-audio-confirm]').checked=false;find('[data-audio-import]').open=false;notice('Authorized audio added. Press Play when ready.');
  }));
  find('[data-music-play]').addEventListener('click',safe(()=>['loading','ready','playing'].includes(playback.getSnapshot().status)?stopPlayback():playCurrent()));
  find('[data-music-previous]').addEventListener('click',safe(()=>music.step(-1)));find('[data-music-next]').addEventListener('click',safe(()=>music.step(1)));
  find('[data-music-favorite]').addEventListener('click',safe(()=>{const track=current();if(track)music.toggleFavorite(track.id);}));
  panel.querySelectorAll('[data-music-view]').forEach(node=>node.addEventListener('click',safe(()=>{if(node.dataset.musicView==='interior'){navigateInterior(['interior']);return;}view=node.dataset.musicView;interiorPath=[];music.navigateInterior([]);page=0;renderBody();})));
  function close(){clearPlaylistNameDraft();cancelSearch();stopPlayback('Music object closed. Your queue is retained.');panel.hidden=true;}
  function back(){if(view==='interior'&&interiorPath.length>1){navigateInterior(interiorPath.slice(0,-1));}else if(view==='interior'&&spaceClient.getSnapshot().session?.role!=='listener'){navigateInterior([]);}else if(view!=='queue'&&view!=='interior'){view='queue';page=0;renderBody();}else{close();onClose?.();}}
  find('[data-music-back]').addEventListener('click',back);
  panel.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();back();}});
  panel.addEventListener('pointerdown',event=>event.stopPropagation());
  find('[data-music-export]').addEventListener('click',safe(()=>{const url=windowRoot.URL.createObjectURL(new Blob([music.exportState()],{type:'application/json'})),link=element('a',undefined,{href:url,download:'maTumbo-music-'+music.getSnapshot().identity.objectId+'.json'});link.click();windowRoot.setTimeout(()=>windowRoot.URL.revokeObjectURL(url),1000);}));
  find('[data-music-import]').addEventListener('change',safe(async event=>{const file=event.target.files?.[0];if(!file)return;if(file.size>2_000_000)throw Error('Music backup is too large.');stopPlayback();music.importState(await file.text());relicVerified=null;render();notice('Backup restored to the same object.');event.target.value='';}));
  find('[data-music-reload]').addEventListener('click',()=>windowRoot.location.reload());
  find('[data-music-empty]').addEventListener('click',safe(()=>{if(!emptyArmed){emptyArmed=true;find('[data-music-empty]').textContent='Confirm empty live contents';notice('This clears tracks, queues, favorites, playlists and carried contents. Identity and any sealed relic stay.');return;}stopPlayback();music.empty();emptyArmed=false;find('[data-music-empty]').textContent='Empty live contents';notice('Live contents emptied. Same object identity.');}));
  find('[data-music-delete]').addEventListener('click',safe(()=>{if(!deleteArmed){deleteArmed=true;find('[data-music-delete]').textContent='Confirm delete saved music';notice('This removes this browser’s saved music object, including its relic. Export it first if you want a copy.');return;}stopPlayback();const targetStorage=storage===undefined?windowRoot.localStorage:storage;targetStorage?.removeItem(MUSIC_STORAGE_KEY);windowRoot.location.reload();}));
  const onAttachment=event=>{if(event.detail?.panelId!==panel.id)return;attached=Boolean(event.detail.attached);if(!attached){clearPlaylistNameDraft();cancelSearch();stopPlayback('Playback paused when the object surface was left.');}};
  const onVisibility=()=>{if(documentRoot.hidden)stopPlayback('Playback paused while this page is hidden.');else render();};
  documentRoot.addEventListener('matumbo:reality-lens-surface-attachment',onAttachment);documentRoot.addEventListener('visibilitychange',onVisibility);
  windowRoot.addEventListener('pagehide',captureBookmark);
  render();updateSearchLink();
  const api=Object.freeze({
    open(){const hasTicket=windowRoot.location?.hash?.startsWith('#music-ticket=');if(hasTicket)clearPlaylistNameDraft();panel.hidden=false;render();if(!connectedOnce||hasTicket){connectedOnce=true;if(hasTicket){view='interior';interiorPath=['interior'];renderBody();}safe(()=>spaceClient.connect())();}else safe(()=>spaceClient.refresh())();},close,
    search(query){input.value=String(query??'');updateSearchLink();return safe(doSearch)();},
    getSnapshot(){return Object.freeze({open:!panel.hidden,objectNative:true,attached,featureId:'youtube',identity:music.getSnapshot().identity,music:music.getSnapshot(),interiorPath:[...interiorPath],interior:musicSpaceDiagnosticSnapshot(spaceClient.getSnapshot()),playback:playback.getSnapshot(),query:lastQuery,searchProvider:lastProvider,resultCount,searchInObject:Boolean(searchAdapter||searchProviders.length),autoplayOnlyAfterUserAction:true,apiKeyRequired:false,externalProvider:current()?.provider??null});},
    store:music,
    destroy(){if(destroyed)return;destroyed=true;clearPlaylistNameDraft();cancelSearch();captureBookmark();playback.destroy();unsubscribe();interior.destroy();spaceClient.destroy();if(watch!==null)windowRoot.clearInterval(watch);if(expiryTimer!==null)windowRoot.clearTimeout(expiryTimer);documentRoot.removeEventListener('matumbo:reality-lens-surface-attachment',onAttachment);documentRoot.removeEventListener('visibilitychange',onVisibility);windowRoot.removeEventListener('pagehide',captureBookmark);panel.remove();style.remove();surfaces.delete(documentRoot);},
  });
  surfaces.set(documentRoot,api);return api;
}
