// Mounted owner tests use real event handlers and domain objects. This adapter
// supplies only DOM operations; rendering and external providers are injected.
import {element, UiEvent} from './dom-adapter.mjs';
export {UiEvent};
const dataName=name=>name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase());
export const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
function matchSimple(node,selector){
  const tag=/^[\w-]+/.exec(selector)?.[0];
  if(tag&&node.tagName.toLowerCase()!==tag.toLowerCase())return false;
  const id=/#([\w-]+)/.exec(selector)?.[1];if(id&&node.id!==id)return false;
  for(const [,name]of selector.matchAll(/\.([\w-]+)/g))if(!String(node.className||'').split(/\s+/).includes(name))return false;
  for(const [,name,value]of selector.matchAll(/\[([^=\]]+)(?:=["']?([^\]"']*)["']?)?\]/g)){
    const actual=node.getAttribute(name);if(value===undefined?actual===null:actual!==value)return false;
  }
  return true;
}
function matches(node,selector){
  return selector.split(',').some(choice=>{
    const parts=choice.trim().split(/\s+(?![^[]*\])/);let current=node;
    if(!matchSimple(current,parts.pop()))return false;
    while(parts.length){const part=parts.pop();current=current.parentNode;while(current&&!matchSimple(current,part))current=current.parentNode;if(!current)return false;}
    return true;
  });
}
export function createOwnerDocument({width=800,height=600,reducedMotion=true}={}){
  const doc=element('document',null),seen=new WeakSet();doc.ownerDocument=doc;
  function enhance(node){
    if(seen.has(node))return node;seen.add(node);
    node.className||='';node.clientWidth=width;node.clientHeight=height;node.offsetParent={};
    const get=node.getAttribute.bind(node),set=node.setAttribute.bind(node),remove=node.removeAttribute.bind(node);
    node.getAttribute=name=>name.startsWith('data-')&&dataName(name)in node.dataset?String(node.dataset[dataName(name)]):get(name);
    node.setAttribute=(name,value)=>{set(name,value);if(name==='class')node.className=String(value);if(name.startsWith('data-'))node.dataset[dataName(name)]=String(value);};
    node.removeAttribute=name=>{remove(name);if(name.startsWith('data-'))delete node.dataset[dataName(name)];};
    node.classList={contains:name=>node.className.split(/\s+/).includes(name),add(...names){node.className=[...new Set([...node.className.split(/\s+/).filter(Boolean),...names])].join(' ');},remove(...names){node.className=node.className.split(/\s+/).filter(name=>!names.includes(name)).join(' ');},toggle(name,force){const add=force??!this.contains(name);if(add)this.add(name);else this.remove(name);return add;}};
    node.matches=selector=>matches(node,selector);
    node.querySelectorAll=selector=>descendants(node).map(enhance).filter(child=>matches(child,selector));
    node.querySelector=selector=>node.querySelectorAll(selector)[0]??null;
    node.closest=selector=>{for(let current=node;current;current=current.parentNode)if(matches(enhance(current),selector))return current;return null;};
    node.getBoundingClientRect=()=>({left:0,top:0,width,height,right:width,bottom:height});
    node.setPointerCapture=()=>{};node.releasePointerCapture=()=>{};node.scrollIntoView=()=>{};
    node.requestSubmit=()=>node.fire('submit');
    const dispatch=node._dispatch.bind(node);node._dispatch=event=>{const pending=dispatch(event);if(typeof node['on'+event.type]==='function')pending.push(node['on'+event.type](event));return pending;};
    return node;
  }
  enhance(doc);doc.createElement=tag=>enhance(element(tag,doc));doc.createTextNode=text=>{const node=doc.createElement('span');node.textContent=text;return node;};
  doc.head=doc.createElement('head');doc.body=doc.createElement('body');doc.append(doc.head,doc.body);
  doc.getElementById=id=>doc.querySelector('#'+id);doc.activeElement=doc.body;
  doc.defaultView=doc.createElement('window');doc.defaultView.document=doc;doc.defaultView.innerWidth=width;doc.defaultView.innerHeight=height;
  doc.defaultView.matchMedia=()=>({matches:reducedMotion,addEventListener(){},removeEventListener(){}});
  return doc;
}
export function namedButton(root,text){const button=root.querySelectorAll('button').find(item=>item.textContent===text);if(!button)throw new Error('Missing button '+text);return button;}
