/** Readable native controls attached to the existing interior group's projected
 * target. No new renderer, canvas, modal, global detail store, or texture.
 * The active object is the only owner. Only the detail DOM contains plaintext. */
export function createProtectedInteriorSurface({THREE,group,camera,canvas,anchor,objectId,entries=[],children=[],isActive,onInspect,onEnterChild,onBack,documentRoot=document}){
 const root=documentRoot.createElement('section');
 root.className='protected-interior-surface';
 root.dataset.protectedInteriorOwner=objectId;
 root.setAttribute('aria-label',entries.length?'Protected object inspection':'Protected nested objects');
 Object.assign(root.style,{position:'absolute',zIndex:'106',boxSizing:'border-box',width:'min(280px, calc(100vw - 24px))',maxHeight:'min(330px, 54vh)',overflow:'auto',padding:'10px',border:'1px solid #517d81',borderRadius:'12px',background:'#10262ef5',color:'#e1eff3',font:'14px/1.4 system-ui',pointerEvents:'auto'});
 root.hidden=true;
 const title=documentRoot.createElement('strong');title.textContent=entries.length?'Protected contents':'Nested protected objects';root.append(title);
 const actions=documentRoot.createElement('div');Object.assign(actions.style,{display:'flex',flexWrap:'wrap',gap:'6px',margin:'8px 0'});root.append(actions);
 const status=documentRoot.createElement('p');status.setAttribute('role','status');status.style.margin='4px 0';status.textContent=entries.length?'Choose an artifact':'Choose an object';root.append(status);
 const detail=documentRoot.createElement('pre');detail.setAttribute('aria-label','Private artifact detail');
 Object.assign(detail.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere',margin:'8px 0',font:'inherit'});root.append(detail);
 let disposed=false,ticket=0;
 function button(label,action){const b=documentRoot.createElement('button');b.type='button';b.textContent=label;
  Object.assign(b.style,{minHeight:'44px',padding:'6px 10px',borderRadius:'7px',border:'1px solid #6d9199',background:'#173944',color:'#fff'});
  b.addEventListener('click',async()=>{if(disposed||!isActive()||root.hidden)return;const job=++ticket;b.disabled=true;
   try{await action();if(job===ticket&&!disposed&&isActive())status.textContent=detail.textContent?'Authorized · read only':'Ready';}
   catch{if(job===ticket&&!disposed&&isActive()){detail.textContent='';status.textContent='Access denied or no longer current';}}
   finally{if(!disposed)b.disabled=false;}
  });actions.append(b);return b;
 }
 for(const entry of entries)button(entry.label,()=>onInspect(entry.id));
 for(const child of children)button('Enter protected object',()=>onEnterChild(child));
 button('Back',onBack);
 // Native keyboard, touch and mouse activate the same DOM button. Movement
 // keyboard shortcuts must not consume the focused control's action.
 root.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onBack().catch(()=>{});}else if(event.key!=='Tab')event.stopPropagation();});
 root.addEventListener('pointerdown',event=>event.stopPropagation());
 root.addEventListener('wheel',event=>event.stopPropagation());
 const point=new THREE.Vector3(anchor.x,anchor.y,anchor.z);
 function clear(){detail.textContent='';status.textContent='Choose an artifact';}
 function update(){
  if(disposed||!group.parent||!isActive()){root.hidden=true;clear();return;}
  group.updateMatrixWorld(true);const p=group.localToWorld(point.clone()).project(camera);
  const rect=canvas.getBoundingClientRect();
  if(![p.x,p.y,p.z,rect.width,rect.height].every(Number.isFinite)||p.z< -1||p.z>1||Math.abs(p.x)>1.1||Math.abs(p.y)>1.1){root.hidden=true;clear();return;}
  root.hidden=false;
  const w=root.offsetWidth,h=root.offsetHeight;
  // Anchor to the actual 3D reading target. Clamp only to keep its native
  // controls reachable on small displays; no detached panel or camera owner.
  const x=rect.left+(p.x+1)*rect.width/2-w/2;
  const y=rect.top+(1-p.y)*rect.height/2-h/2;
  root.style.left=Math.round(Math.max(rect.left+8,Math.min(rect.right-w-8,x))+(globalThis.scrollX||0))+'px';
  root.style.top=Math.round(Math.max(rect.top+8,Math.min(rect.bottom-h-8,y))+(globalThis.scrollY||0))+'px';
 }
 function mountDetail(value){if(disposed||!isActive()||root.hidden||value.objectId!==objectId)throw Error('PROTECTED_LOCAL_SURFACE_NOT_ACTIVE');
  detail.textContent=typeof value.value==='string'?value.value:JSON.stringify(value.value,null,2);
  status.textContent='Authorized · read only';
 }
 return Object.freeze({commit(){if(disposed)throw Error('PROTECTED_SURFACE_DISPOSED');if(!root.isConnected)documentRoot.body.append(root);},update,clear,mountDetail,
  dispose(){if(disposed)return;disposed=true;ticket++;clear();root.remove();}});
}
