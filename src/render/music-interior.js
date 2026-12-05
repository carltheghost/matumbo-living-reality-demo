import {musicInteriorIdentity} from '../domains/music-object.js';
import {musicTrackUrl} from '../domains/music-providers.js';

/** Two bounded children on the existing Music skin. No second renderer. */
export function createMusicInterior({documentRoot,store,client,navigate,redraw,notice,location=globalThis.location}={}) {
  let studioDraft=null,invitation=null,verified=null;
  const node=(tag,text,attrs={})=>{const el=documentRoot.createElement(tag);if(text!==undefined)el.textContent=text;for(const [key,value]of Object.entries(attrs))el.setAttribute(key,value);return el;};
  const action=(label,fn,attrs={})=>{const el=node('button',label,{type:'button',...attrs});el.addEventListener('click',async()=>{try{await fn();}catch(error){notice(error.message);}});return el;};
  function submit(form,fn){form.addEventListener('submit',async event=>{event.preventDefault();try{await fn();}catch(error){notice(error.message);}});}
  function receipt(result){if(result.result?.invitation){invitation=location.origin+'/?feature=music#music-ticket='+encodeURIComponent(result.result.invitation);redraw();}notice('Saved by the local service · revision '+result.revision+'.');}
  const unsubscribe=client.subscribe(snapshot=>{
    if(snapshot.session?.role!=='owner'){studioDraft=null;invitation=null;verified=null;}
    redraw();
  });
  function draw(body,path) {
    const local=store.getSnapshot(),status=client.getSnapshot(),space=status.space,owner=status.session?.role==='owner',listener=status.session?.role==='listener';
    const ids=musicInteriorIdentity(space?.objectId??local.identity.objectId),child=path[1];
    body.dataset.musicRegion=ids.regionId;body.dataset.musicPath=path.join('/');
    body.append(node('h3',child==='studio'?'Private Studio':child==='playlist'?'Shared Playlist':'Inside Music'),node('p',child?'Music / '+(child==='studio'?'Studio':'Playlist'):'This object contains two spaces. Enter either one; Back moves up one level.',{class:'music-hint'}));
    if(!child){
      const doors=node('div',undefined,{class:'music-interior-children','aria-label':'Spaces inside Music'});
      for(const item of ids.children){const privateChild=item.kind==='studio';const door=action(privateChild?'Studio · private':'Playlist · shared',()=>navigate(['interior',item.kind]),{'data-music-enter':item.kind,'data-child-id':item.id});door.disabled=listener&&privateChild;doors.append(door);}
      body.append(doors);
    }
    const label=status.status==='ready'?(owner?'Owner connected · local service':'Read-only playlist invitation'):status.status==='connecting'?'Connecting to local Music…':'Protected interior locked';
    body.append(node('p',label,{'data-music-authority-status':'',role:'status'}));
    if(status.error)body.append(node('p',status.error,{role:'status'}));
    if(status.pending)body.append(node('p','The last command has no confirmed outcome yet. Retry it with the same ID before making another edit.'),action('Resolve last command',async()=>receipt(await client.retry())));
    if(status.status!=='ready'){
      body.append(node('p','On this PC, start Music with the owner launcher: python3 scripts/serve_music.py --open. Private Studio text is stored by that local service; browser object backups do not contain it.',{class:'music-hint'}),action('Connect to local Music',()=>client.connect()));
      return;
    }
    body.append(action('Refresh access',()=>client.refresh()));
    if(child==='studio'){
      if(!owner){body.append(node('p','This invitation opens only the shared playlist.'));return;}
      const form=node('form',undefined,{class:'music-studio-form'}),label=node('label','Your private Studio note'),text=node('textarea',undefined,{'aria-label':'Private Studio note',maxlength:'8000',rows:'5','data-studio-note':''});
      text.value=studioDraft??space.studio.text;text.addEventListener('input',()=>{studioDraft=text.value;});label.append(text);form.append(label,node('button','Save private note',{type:'submit'}));
      form.querySelector('button').disabled=status.pending;
      submit(form,async()=>{const submitted=text.value,saved=await client.command('studio.write',{text:submitted});if(studioDraft===submitted)studioDraft=null;receipt(saved);redraw();});body.append(form,node('p','Encrypted on this PC with AES-256-GCM. The running local service can read it. Keep this PC and its authority keys protected.',{class:'music-hint'}));
    } else if(child==='playlist'){
      if(owner){
        const form=node('form'),select=node('select',undefined,{'aria-label':'Playlist to share'});
        for(const list of local.playlists)select.append(node('option',list.name,{value:list.id}));
        form.append(select,node('button','Share this playlist',{type:'submit'}));form.querySelector('button').disabled=!local.playlists.length||status.pending;
        submit(form,async()=>{
          const list=local.playlists.find(item=>item.id===select.value);if(!list)throw Error('Save a playlist from your queue first.');
          const entries=list.trackIds.map(id=>{const track=local.tracks.find(item=>item.id===id),url=track.provider==='audio'?null:musicTrackUrl(track);return {id,title:track.provenance==='user'?track.label:'Provider reference',provider:track.provider,...(url?{url}:{})};});
          receipt(await client.command('playlist.share',{id:list.id,name:list.name,entries}));
        });body.append(form,node('p','Sharing copies playlist references into this protected space. Later queue edits do not publish themselves. Switching playlists revokes the previous playlist’s invitations.',{class:'music-hint'}));
      }
      if(space.sharedPlaylist){
        body.append(node('h4',space.sharedPlaylist.name));const list=node('ol');
        for(const entry of space.sharedPlaylist.entries){const row=node('li',entry.title+' · '+entry.provider);if(entry.url)row.append(node('a',' Open at provider ↗',{href:entry.url,target:'_blank',rel:'noopener noreferrer'}));list.append(row);}body.append(list);
      }else body.append(node('p','No playlist has been shared yet. Save one in Music’s Playlists tab, then share it here.'));
      if(owner&&space.sharedPlaylist){
        const form=node('form'),label=node('input',undefined,{'aria-label':'Invitation label',placeholder:'Invitation label',type:'text',maxlength:'80',required:''});
        form.append(label,node('button','Create 24-hour invitation',{type:'submit'}));form.querySelector('button').disabled=status.pending;
        submit(form,async()=>{receipt(await client.command('grant.create',{label:label.value,expiresInSeconds:86400}));redraw();notice('Invitation created. It works only with this running PC-local service.');});body.append(form,node('p','A bearer invitation lets anyone holding it read this playlist. This build listens only on this PC; it is not an internet sharing service. Open invitations in a separate browser profile to keep the owner session.',{class:'music-hint'}));
        if(invitation){const output=node('input',undefined,{type:'text',readonly:'','aria-label':'Local playlist invitation','data-music-invitation':''});output.value=invitation;body.append(output,action('Hide invitation',()=>{invitation=null;redraw();}));}
        for(const grant of space.grants){const row=node('p',grant.label+' · '+(grant.active&&grant.expiresAt*1000>Date.now()?'active':'inactive'));if(grant.active)row.append(action('Revoke',async()=>{receipt(await client.command('grant.revoke',{grantId:grant.id}));invitation=null;redraw();},{'aria-label':'Revoke '+grant.label}));body.append(row);}
      }
    } else if(owner) {
      body.append(node('h4','Signed interior relic'),node('p','Seal an immutable snapshot of Studio and the shared playlist. The living spaces can continue changing around it.',{class:'music-hint'}));
      if(space.relic){
        body.append(node('p','ML-DSA-65 signature · '+(verified===true?'verified against this service’s pinned key':'not verified in this view'),{'data-music-signature-status':''}),action('Verify signed relic',async()=>{const result=await client.verify();verified=result.valid===true;redraw();}),node('code',space.relic.keyId));
      }else{
        const form=node('form'),name=node('input',undefined,{type:'text',maxlength:'80',required:'',placeholder:'Relic name','aria-label':'Signed relic name'});form.append(name,node('button','Seal signed interior relic',{type:'submit'}));form.querySelector('button').disabled=status.pending;submit(form,async()=>{receipt(await client.command('relic.seal',{name:name.value,...(local.relic?{browserRelicDigest:local.relic.digest}:{})}));verified=null;redraw();});body.append(form);
      }
      body.append(node('p','Post-quantum signature for this local snapshot. Network key exchange and the whole application have not been verified as post-quantum secure.',{class:'music-hint','data-music-crypto-scope':''}));
    }
  }
  return {draw,destroy(){unsubscribe();studioDraft=null;invitation=null;}};
}
