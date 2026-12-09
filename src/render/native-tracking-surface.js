/** Camera input addresses the already mounted feature controls in place.
 * It never creates a canvas pointer event or takes browser pointer capture. */
export function createNativeTrackingSurface({documentRoot,getPanel,getFeatureId=()=>null}={}){
  const controlIds=new WeakMap();let serial=0,held=null;
  const controls='button,a[href],summary,input,textarea,select,[contenteditable="true"]';
  const visible=element=>element&&element.isConnected!==false&&!element.disabled
    &&element.getAttribute?.('aria-disabled')!=='true'&&!element.closest?.('[hidden],[inert]')
    &&(!element.getClientRects||element.getClientRects().length>0);
  function pick(point){
    const panel=getPanel?.(),front=documentRoot?.elementFromPoint?.(point.clientX,point.clientY);
    if(!visible(panel)||!front||!panel.contains(front))return null;
    let element=front.closest?.(controls);
    if(!element){const label=front.closest?.('label');if(label?.control&&panel.contains(label.control))element=label.control;}
    if(element&&!panel.contains(element))return null;
    if(element&&!visible(element))return null;
    if(!element)return {kind:'surface',id:`${getFeatureId()??panel.id}/surface`,label:'Scroll this object',dwellAllowed:false,controlActionability:false,panel};
    if(!controlIds.has(element))controlIds.set(element,`native-control-${++serial}`);
    return {kind:'control',id:controlIds.get(element),label:element.getAttribute?.('aria-label')||element.getAttribute?.('title')||element.textContent?.trim().slice(0,100)||'Object control',
      dwellAllowed:false,controlActionability:true,panel,element};
  }
  function sameOwner(record){return record&&getFeatureId()===record.featureId&&getPanel?.()===record.panel&&visible(record.panel)&&(!record.element||visible(record.element)&&record.panel.contains(record.element));}
  function emit(element,type){const EventType=documentRoot.defaultView?.Event??globalThis.Event;element.dispatchEvent(new EventType(type,{bubbles:true}));}
  function rangeValue(record,point){
    const element=record.element,rect=element.getBoundingClientRect();
    if(!Number.isFinite(rect.width)||rect.width<=0)return;
    const min=Number(element.min||0),max=Number(element.max||100),step=element.step==='any'?0:Number(element.step||1);
    if(!Number.isFinite(min)||!Number.isFinite(max)||max<=min||!Number.isFinite(step)||step<0)return;
    const fraction=Math.max(0,Math.min(1,(point.clientX-rect.left)/rect.width));
    const raw=min+fraction*(max-min),next=Math.max(min,Math.min(max,step?min+Math.round((raw-min)/step)*step:raw));
    if(Number(element.value)!==next){element.value=String(next);record.changed=true;emit(element,'input');}
  }
  function handleTrackingInput(input={}){
    if(input.type==='cancel'){held=null;return true;}
    if(!['down','move','up'].includes(input.type)||![input.clientX,input.clientY].every(Number.isFinite))return false;
    if(input.type==='down'){
      const target=pick(input);if(!target){held=null;return false;}
      const rect=target.panel.getBoundingClientRect();
      held={...target,featureId:getFeatureId(),start:input,last:input,dragged:false,changed:false,
        scrollTop:target.panel.scrollTop??0,scrollLeft:target.panel.scrollLeft??0,
        scaleX:rect.width>0?(target.panel.clientWidth||rect.width)/rect.width:1,
        scaleY:rect.height>0?(target.panel.clientHeight||rect.height)/rect.height:1};
      return true;
    }
    if(!sameOwner(held)){held=null;return false;}
    const record=held;record.last=input;
    record.dragged ||= Math.hypot(input.clientX-record.start.clientX,input.clientY-record.start.clientY)>7;
    if(input.type==='move'){
      if(record.kind==='surface'){
        record.panel.scrollLeft=record.scrollLeft-(input.clientX-record.start.clientX)*record.scaleX;
        record.panel.scrollTop=record.scrollTop-(input.clientY-record.start.clientY)*record.scaleY;
      }else if(record.element.tagName==='INPUT'&&record.element.type==='range')rangeValue(record,input);
      return true;
    }
    held=null;
    const release=pick(input);
    if(!release||release.panel!==record.panel||release.element!==record.element)return false;
    if(record.element?.tagName==='INPUT'&&record.element.type==='range'){
      rangeValue(record,input);if(record.changed&&sameOwner(record))emit(record.element,'change');return true;
    }
    if(record.kind==='control'&&!record.dragged){
      const element=record.element;
      if(element.matches?.('button,a[href],summary,input[type="checkbox"],input[type="radio"]'))element.click();
      else element.focus?.({preventScroll:true});
    }
    return true;
  }
  return Object.freeze({pick,handleTrackingInput,cancel:()=>{held=null;}});
}
