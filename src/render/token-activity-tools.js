/** Open the existing activity owner inside Asset Token after an explicit action. */
export function mountTokenActivityTools({host,documentRoot=globalThis.document,windowRoot=globalThis.window,
  getMountOptions=()=>({}),isOwnerActive=()=>!host?.hidden,
  load=()=>import('./token-gamification.js')}={}){
  if(!host||!documentRoot)throw new Error('Token activity needs the existing Asset Token host');
  const root=documentRoot.createElement('section');root.dataset.tokenActivityTools='true';
  const button=documentRoot.createElement('button');button.id='asset-token-activity';button.type='button';
  button.textContent='Open token activity';button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','asset-token-activity-content');
  const status=documentRoot.createElement('p');status.setAttribute('role','status');
  const content=documentRoot.createElement('div');content.id='asset-token-activity-content';
  const style=documentRoot.createElement('style');
  style.textContent='[data-token-activity-tools]{min-width:0;overflow-wrap:anywhere}[data-token-activity-tools] button{min-height:44px}[data-token-activity-tools]>button{width:100%;margin:6px 0;padding:10px 12px;border:1px solid #477487;border-radius:10px;background:#0a2432;color:#d6eff7;font:inherit;cursor:pointer}[data-token-activity-tools] :focus-visible{outline:2px solid #8fd8f2;outline-offset:2px}';
  root.append(button,status,content,style);host.append(root);
  let controller=null,pending=null,disposed=false,opened=false,closeButton=null;
  function show(next){
    opened=Boolean(next&&controller&&!disposed);
    controller?.setVisible(opened,{objectVisible:false});
    if(opened)controller.open('asset-token');else controller?.close('asset-token');
    button.textContent=opened?'Close token activity':'Open token activity';button.setAttribute('aria-expanded',String(opened));
  }
  const onClose=()=>{show(false);button.focus();};
  async function ensureTokenActivity(){
    if(disposed)return null;
    if(controller)return controller;
    if(pending)return pending;
    pending=load().then(({mountTokenGamification})=>{
      if(disposed||!isOwnerActive())return null;
      const next=mountTokenGamification({...getMountOptions(),documentRoot,accountId:'u:you',seedDemo:false});
      next.setVisible(false,{objectVisible:false});
      const panel=documentRoot.getElementById('tg-console');
      if(!panel){next.destroy();throw new Error('The existing activity panel did not mount');}
      panel.dataset.lensSurfaceAttached='true';panel.dataset.tokenEmbedded='true';
      const EventClass=windowRoot?.CustomEvent??globalThis.CustomEvent;
      if(typeof EventClass==='function')documentRoot.dispatchEvent(new EventClass('matumbo:reality-lens-surface-attachment',{detail:{panelId:panel.id,attached:true}}));
      Object.assign(panel.style,{position:'relative',right:'auto',top:'auto',left:'auto',bottom:'auto',transform:'none',width:'100%',maxWidth:'none',height:'auto',maxHeight:'none',padding:'8px 0',border:'0',borderRadius:'0',background:'transparent',boxShadow:'none',backdropFilter:'none',overflow:'visible',zIndex:'auto'});
      content.append(panel);closeButton=documentRoot.getElementById('tg-close');
      closeButton?.setAttribute('aria-label','Close token activity');closeButton?.addEventListener('click',onClose);
      controller=next;if(windowRoot)windowRoot.__TUMBO_TOKEN_GAMIFICATION__=controller;
      return controller;
    }).finally(()=>{pending=null;});
    return pending;
  }
  const onClick=async()=>{
    if(disposed)return;
    button.disabled=true;status.textContent='Opening the existing local activity owner…';
    try{
      const activity=await ensureTokenActivity();
      if(!activity||disposed||!isOwnerActive())return;
      show(!(activity.getSnapshot?.().opened??opened));status.textContent='Local token activity · shared account you · opening does not grant points. Check-ins, claims and transfers require their own action.';
    }catch(error){if(!disposed)status.textContent=`Token activity unavailable: ${error?.message??error}`;}
    finally{if(!disposed)button.disabled=false;}
  };
  const onKeydown=event=>{if(event.key==='Escape'&&opened){const active=isOwnerActive();show(false);if(active)button.focus();}};
  button.addEventListener('click',onClick);
  documentRoot.addEventListener('keydown',onKeydown);
  return Object.freeze({
    root,button,ensureTokenActivity,
    close:()=>show(false),
    getSnapshot:()=>Object.freeze({loaded:Boolean(controller),opened,account:'u:you',simulation:true,source:'existing-token-activity-owner'}),
    destroy(){
      if(disposed)return;disposed=true;opened=false;button.removeEventListener('click',onClick);closeButton?.removeEventListener('click',onClose);documentRoot.removeEventListener('keydown',onKeydown);
      controller?.destroy();if(windowRoot?.__TUMBO_TOKEN_GAMIFICATION__===controller)delete windowRoot.__TUMBO_TOKEN_GAMIFICATION__;
      controller=null;root.remove();
    },
  });
}
