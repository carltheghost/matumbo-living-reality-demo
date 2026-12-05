import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeTrackingSurface} from '../src/render/native-tracking-surface.js';

function fixture(){
  const calls=[],doc={defaultView:{Event},elementFromPoint:()=>front};let front,panel;
  const pane={id:'original-owner',isConnected:true,scrollTop:100,scrollLeft:0,clientHeight:400,clientWidth:300,
    contains:element=>element===pane||element?.owner===pane,closest:()=>null,getAttribute:()=>null,
    getBoundingClientRect:()=>({left:0,top:0,width:300,height:400})};
  panel=pane;
  const button={owner:pane,tagName:'BUTTON',isConnected:true,disabled:false,textContent:'Save original owner',
    getAttribute:()=>null,closest:selector=>selector.includes('button')?button:null,matches:()=>true,
    click:()=>calls.push('owner-click'),focus:()=>calls.push('focus')};
  pane.closest=()=>null;front=button;
  const surface=createNativeTrackingSurface({documentRoot:doc,getPanel:()=>panel,getFeatureId:()=>'archive'});
  return {surface,pane,button,calls,doc,setFront:value=>{front=value;},replace:()=>{panel={...pane};}};
}
const point={clientX:100,clientY:150};

test('hand down/up invokes the same original native button once and never grants gaze dwell',()=>{
  const f=fixture();const hit=f.surface.pick(point);
  assert.equal(hit.element,f.button);assert.equal(hit.dwellAllowed,false);assert.equal(hit.controlActionability,true);
  f.surface.handleTrackingInput({type:'down',...point});assert.deepEqual(f.calls,[]);
  f.surface.handleTrackingInput({type:'up',...point});assert.deepEqual(f.calls,['owner-click']);
  assert.equal(f.surface.handleTrackingInput({type:'activate',source:'gaze',...point}),false);
});

test('hidden, replaced, obscured and cancelled native owners cannot receive a release',()=>{
  for(const change of [f=>{f.button.disabled=true;},f=>f.replace(),f=>f.setFront({closest:()=>null}),f=>f.surface.handleTrackingInput({type:'cancel'})]){
    const f=fixture();f.surface.handleTrackingInput({type:'down',...point});change(f);
    f.surface.handleTrackingInput({type:'up',...point});assert.deepEqual(f.calls,[]);
  }
});

test('a held native reading skin scrolls its own content and does not activate a child',()=>{
  const f=fixture();f.setFront(f.pane);
  assert.equal(f.surface.pick(point).kind,'surface');
  f.surface.handleTrackingInput({type:'down',...point});
  f.surface.handleTrackingInput({type:'move',clientX:100,clientY:110});
  assert.equal(f.pane.scrollTop,140);
  f.surface.handleTrackingInput({type:'up',clientX:100,clientY:110});assert.deepEqual(f.calls,[]);
});

test('native range movement remains bounded and calls the existing input/change owner',()=>{
  const f=fixture(),range={...f.button,tagName:'INPUT',type:'range',min:'0',max:'10',step:'2',value:'4',
    getBoundingClientRect:()=>({left:0,width:200}),dispatchEvent:event=>f.calls.push([event.type,range.value])};
  range.closest=selector=>selector.includes('input')?range:null;f.setFront(range);
  f.surface.handleTrackingInput({type:'down',...point});
  f.surface.handleTrackingInput({type:'move',clientX:180,clientY:150});
  f.surface.handleTrackingInput({type:'up',clientX:180,clientY:150});
  assert.equal(range.value,'10');assert.deepEqual(f.calls,[['input','10'],['change','10']]);
});
