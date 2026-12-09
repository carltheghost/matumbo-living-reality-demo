import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';

const repo=process.env.MATUMBO_TEST_REPO_ROOT
  ?pathToFileURL(resolve(process.env.MATUMBO_TEST_REPO_ROOT)+sep):new URL('../',import.meta.url);
const THREE=await import(new URL('vendor/three-r179.1/build/three.module.js',repo));
const {element,UiEvent}=await import(new URL('tests/dom-adapter.mjs',repo));
const {createRealityTimeline}=await import(new URL('src/domains/reality-timeline.js',repo));
const {realityObjectSurfaceEngine}=await import(new URL('src/domains/reality-object-engine.js',repo));
const {REALITY_NATIVE_READING_FACETS}=await import(new URL('src/domains/reality-tab-layout.js',repo));
const cssSource=await readFile(new URL('vendor/three-r179.1/examples/jsm/renderers/CSS3DRenderer.js',repo),'utf8');
const {CSS3DObject}=await import('data:text/javascript;base64,'+Buffer.from(cssSource.replace("from 'three'",`from '${new URL('vendor/three-r179.1/build/three.module.js',repo)}'`)).toString('base64'));
const source=await readFile(new URL('src/render/reality-assembly.js',repo),'utf8');
function between(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a,`production section ${start} is present`);return source.slice(a,b);}
const lifecycle=between('  function surfaceForElement(','  function createSideReality(');
const materialization=between('  function makeFallbackFront(','  function sizeAndPlaceSurface(');
const intro=between('export function mountLivingSurfaceIntro(','// Keep every in-view feature label').replace('export function','function');
const pointer=between('  const downOnObjectSurface=guard(','  cssSurfaceHost.addEventListener(\'pointerdown\',downOnObjectSurface,true);');

// Production registry/mount/release/materialization functions run verbatim.
// The existing small DOM adapter is extended only with the platform APIs these
// functions use. Observers/RAF are manually driven, and CSS layout/projection is
// outside this Node fixture. The real CSS3DObject and Three ownership graph run.
function dom(){
  let document;
  function make(tag){
    const node=element(tag,document),rawSet=node.setAttribute.bind(node),rawGet=node.getAttribute.bind(node),rawRemove=node.removeAttribute.bind(node),classes=new Set(),styles=new Map(),data={};
    node.nodeType=tag==='#comment'?8:1;
    const dataName=key=>'data-'+String(key).replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
    const dataKey=name=>name.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
    node.dataset=new Proxy(data,{set(target,key,value){target[key]=String(value);rawSet(dataName(key),value);return true;},deleteProperty(target,key){delete target[key];rawRemove(dataName(key));return true;}});
    node.style=new Proxy({setProperty(name,value){styles.set(name,String(value));},removeProperty(name){styles.delete(name);}},{set(target,key,value){styles.set(String(key),String(value));return true;},get(target,key){return key in target?target[key]:styles.get(String(key))??'';}});
    node.classList={add(...values){values.forEach(v=>classes.add(v));},remove(...values){values.forEach(v=>classes.delete(v));},contains(value){return classes.has(value);},toggle(value,force){const next=force??!classes.has(value);if(next)classes.add(value);else classes.delete(value);return next;}};
    Object.defineProperty(node,'className',{get:()=>[...classes].join(' '),set:value=>{classes.clear();String(value).split(/\s+/).filter(Boolean).forEach(v=>classes.add(v));}});
    node.setAttribute=(name,value)=>{rawSet(name,value);if(name.startsWith('data-'))data[dataKey(name)]=String(value);if(name==='class')node.className=value;if(name==='style'){styles.clear();for(const part of String(value).split(';')){const colon=part.indexOf(':');if(colon>=0)styles.set(part.slice(0,colon).trim(),part.slice(colon+1).trim());}}};
    node.getAttribute=name=>name==='class'?node.className||null:name==='style'?styles.size?[...styles].map(([key,value])=>key+': '+value+';').join(' '):null:rawGet(name);
    node.removeAttribute=name=>{rawRemove(name);if(name.startsWith('data-'))delete data[dataKey(name)];if(name==='class')classes.clear();if(name==='style')styles.clear();if(name==='hidden')node.hidden=false;};
    node.hasAttribute=name=>node.getAttribute(name)!==null;
    node.contains=other=>{for(let n=other;n;n=n.parentNode)if(n===node)return true;return false;};
    Object.defineProperty(node,'nextSibling',{get(){const children=node.parentNode?.children??[];return children[children.indexOf(node)+1]??null;}});
    node.insertBefore=(child,before)=>{if(before==null){node.append(child);return child;}assert.equal(before.parentNode,node);child.remove();const index=node.children.indexOf(before);node.children.splice(index,0,child);child.parentNode=node;return child;};
    node.replaceWith=child=>{const parent=node.parentNode;if(!parent)return;parent.insertBefore(child,node);node.remove();};
    node.matches=selectors=>selectors.split(',').some(selector=>{
      const s=selector.trim();if(s==='*')return node.nodeType===1;if(s.startsWith(':scope'))return false;
      const attr=/\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]/.exec(s),head=s.replace(/\[.*\]/,'');
      const headMatches=!head||head.startsWith('.')?(!head||node.classList.contains(head.slice(1))):head.startsWith('#')?node.id===head.slice(1):node.tagName.toLowerCase()===head;
      return headMatches&&(!attr||(attr[2]===undefined?node.hasAttribute(attr[1]):node.getAttribute(attr[1])===attr[2]));
    });
    node.closest=selectors=>{for(let n=node;n;n=n.parentNode)if(n.matches?.(selectors))return n;return null;};
    node.querySelectorAll=selectors=>{const found=[];function visit(n){for(const child of n.children){if(child.matches(selectors))found.push(child);visit(child);}}visit(node);return found;};
    node.querySelector=selectors=>node.querySelectorAll(selectors)[0]??null;
    return node;
  }
  document=make('document');document.ownerDocument=document;
  document.defaultView={Element:class {static [Symbol.hasInstance](value){return value?.nodeType===1;}}};
  document.createElement=make;document.createComment=()=>make('#comment');
  const body=make('body');document.body=body;document.append(body);
  return document;
}

function fixture({throwOnClose=null}={}){
  const document=dom(),root=document.createElement('section'),host=document.createElement('div'),selected=document.createElement('aside');
  document.append(root);root.append(host,selected);
  const features=['chess','youtube','agent','bot-plaza'].map(id=>({id,label:id,sources:[],description:'Fixture '+id}));
  const owner=createRealityTimeline({objects:features.map((f,i)=>({id:f.id,position:[i*6,0,0],shape:'rectangle',size:1,open:false,locked:f.id==='chess'})),selectedId:'chess'});
  const nodes=new Map(features.map(feature=>[feature.id,{root:new THREE.Group(),revealStage:3,indicator:{visible:true}}]));
  const observers=[],raf=[],closed=[],drags=[],events=[];
  document.addEventListener('matumbo:reality-lens-surface-attachment',event=>events.push(event.detail));
  const scope={document,root,cssSurfaceHost:host,selectedSurface:selected,owner,spatial:{nodes},workspace:{activeId:'world:root'},
    featureMap:new Map(features.map(f=>[f.id,f])),relationships:{},realityObjectSurfaceEngine,REALITY_NATIVE_READING_FACETS,
    active:true,pausedView:null,destroyed:false,css3dFailed:false,CSS3DObject,SURFACE_PIXELS_PER_UNIT:80,
    profileFor:()=>undefined,visibleId:id=>id,labelFor:feature=>feature.label,readFeature:()=>({summary:'Fixture current state'}),
    getComputedStyle:node=>({display:node.layoutDisplay??'block',flexDirection:'row'}),
    MutationObserver:class {constructor(callback){this.callback=callback;this.disconnected=false;observers.push(this);}observe(target,options){this.target=target;this.options=options;}disconnect(){this.disconnected=true;}},
    requestAnimationFrame:callback=>{raf.push(callback);return raf.length;},CustomEvent:UiEvent,
    syncActiveReality(){},render(){},sizeAndPlaceSurface(){},say(){},onNavigate(){},
    onSurfaceClose(featureId,panelId){closed.push({featureId,panelId});if(featureId===throwOnClose)throw Error('close '+featureId+' failed');},
    interaction:'move',guard:callback=>callback,down:(event,featureId)=>drags.push(featureId),
  };
  runInNewContext('const mountedSurfaces=new Map();let mountedSurface=null,surfaceContextRevision=0;\n'+intro+'\n'+materialization+'\n'+lifecycle+'\n'+pointer+'\n'+
    'globalThis.api={mountFeatureSurface,clearFeatureSurface,clearAllFeatureSurfaces,prepareFeatureNavigation,hasLiveFeaturePanel,materializeSurfaceObjects,surfaceForElement,downOnObjectSurface,records:()=>[...mountedSurfaces.values()],activeRecord:()=>mountedSurface,contextRevision:()=>surfaceContextRevision};',scope);
  function panel(id){const panel=document.createElement('section');panel.id=id;panel.setAttribute('style','color: red;');const value=document.createElement('input');value.value='unsaved '+id;panel.append(value);document.body.append(panel);return panel;}
  // CSS3DRenderer normally adopts these exact DOM nodes during its render pass.
  // Simulate that platform adoption only; production ownership uses real nodes.
  function paint(){for(const node of nodes.values())node.root.traverse(object=>{if(object.isCSS3DObject)host.append(object.element);});}
  const mount=(id,p)=>{const answer=scope.api.mountFeatureSurface(id,p);paint();return answer;};
  return {scope,api:scope.api,owner,nodes,document,root,host,observers,raf,closed,drags,events,panel,mount,paint};
}

test('A to B to A retains exact DOM controls, owners, scroll and observer without remount',()=>{
  const f=fixture(),a=f.panel('chess-console'),b=f.panel('youtube-player-console'),input=a.children[0];a.scrollTop=73;
  assert.equal(f.mount('chess',a),true);const first=f.api.records()[0],object=first.objects[0],observer=first.flowObserver;
  f.mount('youtube',b);f.api.prepareFeatureNavigation('chess');f.mount('chess',a);
  assert.equal(f.api.records().length,2);assert.equal(f.api.activeRecord(),first);
  assert.equal(first.front,a);assert.equal(a.children[0],input);assert.equal(input.value,'unsaved chess-console');assert.equal(a.scrollTop,73);
  assert.equal(first.objects[0],object);assert.equal(first.flowObserver,observer);assert.equal(observer.disconnected,false);assert.equal(f.observers.length,2);
  assert.equal(f.api.hasLiveFeaturePanel(a.id),true);assert.equal(f.api.hasLiveFeaturePanel(b.id),true);assert.deepEqual(f.closed,[]);
  f.api.clearAllFeatureSurfaces();
});

test('shared physical panel aliases have exactly one current spatial owner',()=>{
  const f=fixture(),p=f.panel('bot-plaza-console'),timeline=f.owner.getSnapshot();f.mount('agent',p);const old=f.api.records()[0];
  f.mount('bot-plaza',p);
  assert.equal(f.api.records().length,1);assert.equal(f.api.records()[0].featureId,'bot-plaza');assert.equal(f.api.records()[0].front,p);
  assert.equal(old.flowObserver.disconnected,true);assert.equal(f.nodes.get('agent').root.children.length,0);
  assert.equal(f.nodes.get('bot-plaza').root.children.length,1);assert.equal(p.hidden,false);assert.deepEqual(f.closed,[]);
  assert.deepEqual(f.owner.getSnapshot(),timeline,'alias transfer is presentation-only');
  f.api.clearAllFeatureSurfaces();
});

test('fallback replaced by live panel preserves open state and never closes the new owner',()=>{
  const f=fixture();f.owner.setOpen('chess',true);const timeline=f.owner.getSnapshot();f.mount('chess');const fallback=f.api.records()[0];
  const p=f.panel('chess-console');f.mount('chess',p);
  assert.equal(f.api.records().length,1);assert.equal(f.api.records()[0].livePanel,p);assert.equal(fallback.front.parentNode,null);
  assert.deepEqual(f.owner.getSnapshot(),timeline);assert.equal(p.hidden,false);assert.deepEqual(f.closed,[]);
  f.api.clearAllFeatureSurfaces();assert.deepEqual(f.owner.getSnapshot(),timeline,'cleanup preserves explicit geometry state');
});

test('default clear releases only active record and clear-all restores every remaining record',()=>{
  const f=fixture(),a=f.panel('chess-console'),b=f.panel('youtube-player-console');f.mount('chess',a);f.mount('youtube',b);
  assert.equal(f.api.clearFeatureSurface(),true);assert.deepEqual(Array.from(f.api.records(),r=>r.featureId),['chess']);
  assert.equal(a.hidden,false);assert.equal(b.hidden,true);assert.deepEqual(f.closed,[{featureId:'youtube',panelId:b.id}]);
  assert.equal(f.api.clearAllFeatureSurfaces(),true);assert.equal(f.api.records().length,0);assert.equal(a.hidden,true);
  const revision=f.api.contextRevision();
  assert.equal(f.api.clearAllFeatureSurfaces(),false);assert.equal(f.closed.length,2);
  assert.equal(f.api.contextRevision(),revision+1,'an empty context reset also invalidates pending mounts');
});

test('cleanup error still releases other records and preserves original sibling order and styles',()=>{
  const f=fixture({throwOnClose:'chess'}),before=f.panel('before'),a=f.panel('chess-console'),b=f.panel('youtube-player-console'),after=f.panel('after');
  const original=[...f.document.body.children],styleA=a.getAttribute('style');f.mount('chess',a);f.mount('youtube',b);
  assert.throws(()=>f.api.clearAllFeatureSurfaces(),error=>error.name==='AggregateError'&&error.errors.length===1);
  assert.equal(f.api.records().length,0);assert.deepEqual(f.document.body.children,original);assert.equal(a.getAttribute('style'),styleA);
  assert.equal(f.closed.length,2);assert.ok(f.observers.every(o=>o.disconnected));assert.ok([a,b].every(p=>p.hidden));
  for(const node of f.nodes.values())assert.equal(node.root.children.length,0);
  assert.ok(f.owner.getSnapshot().objects.filter(o=>o.id==='chess'||o.id==='youtube').every(o=>!o.open));
  assert.equal(f.root.classList.contains('assembly-has-live-object-surface'),false);assert.equal(before.parentNode,f.document.body);assert.equal(after.parentNode,f.document.body);
});

test('hidden observer releases only its own surface without closing another owner',()=>{
  const f=fixture(),a=f.panel('chess-console'),b=f.panel('youtube-player-console');f.mount('chess',a);f.mount('youtube',b);
  const record=f.api.records().find(r=>r.featureId==='chess');a.hidden=true;
  record.flowObserver.callback([{type:'attributes',attributeName:'hidden',addedNodes:[]}]);
  assert.deepEqual(Array.from(f.api.records(),r=>r.featureId),['youtube']);assert.equal(b.hidden,false);assert.deepEqual(f.closed,[]);
  assert.equal(record.flowObserver.disconnected,true);assert.equal(f.owner.getSnapshot().objects.find(o=>o.id==='chess').open,false);
  f.api.clearAllFeatureSurfaces();
});

test('stale observer and RAF cannot mutate a later mount with the same feature ID',()=>{
  const f=fixture(),a=f.panel('chess-console');f.mount('chess',a);const old=f.api.records()[0],oldRaf=f.raf.shift();
  f.api.clearFeatureSurface('chess');const replacement=f.panel('replacement-chess'),grid=f.document.createElement('div');grid.layoutDisplay='grid';replacement.append(grid);
  f.mount('chess',replacement);oldRaf();old.flowObserver.callback([{addedNodes:[grid]}]);
  assert.equal(grid.hasAttribute('data-surface-flow'),false);assert.equal(f.api.records()[0].front,replacement);assert.equal(replacement.hidden,false);
  f.raf.shift()();assert.equal(grid.getAttribute('data-surface-flow'),'grid','current queued work still operates');f.api.clearAllFeatureSurfaces();
});

test('late materialization cannot resurrect a closed pending record',()=>{
  const f=fixture(),a=f.panel('chess-console');f.scope.CSS3DObject=null;f.mount('chess',a);const old=f.api.records()[0];
  assert.equal(old.objects.length,0);f.api.clearFeatureSurface('chess');f.scope.CSS3DObject=CSS3DObject;f.api.materializeSurfaceObjects(old);f.paint();
  assert.equal(f.nodes.get('chess').root.children.length,0);assert.equal(f.api.records().length,0);assert.equal(a.parentNode,f.document.body);assert.equal(a.hidden,true);
});

test('workspace change and past mode invalidate retained panels and prevent live mounting',()=>{
  for(const boundary of ['workspace','past']){
    const f=fixture(),a=f.panel('chess-console'),b=f.panel('youtube-player-console');f.mount('chess',a);f.mount('youtube',b);
    if(boundary==='workspace')f.scope.workspace.activeId='world:other';else f.owner.goTo(f.owner.getSnapshot().frames[0].revision);
    assert.equal(f.api.hasLiveFeaturePanel(a.id),false);f.api.prepareFeatureNavigation('youtube');
    assert.equal(f.api.records().length,0);assert.ok([a,b].every(p=>p.hidden));assert.equal(f.closed.length,2);
    if(boundary==='past'){a.hidden=false;assert.equal(f.mount('chess',a),false);assert.equal(f.api.records().length,0);}
  }
});

test('surface pointer ownership follows event target and leaves native controls alone',()=>{
  const f=fixture(),a=f.panel('chess-console'),b=f.panel('youtube-player-console'),skin=f.document.createElement('div');a.append(skin);f.mount('chess',a);f.mount('youtube',b);
  f.api.downOnObjectSurface(new UiEvent('pointerdown',{button:0,target:skin}));assert.deepEqual(f.drags,['chess']);
  f.api.downOnObjectSurface(new UiEvent('pointerdown',{button:0,target:a.children[0]}));assert.deepEqual(f.drags,['chess'],'input belongs to the control');
  f.scope.interaction='orbit';f.api.downOnObjectSurface(new UiEvent('pointerdown',{button:0,target:skin}));assert.deepEqual(f.drags,['chess']);
  f.api.clearAllFeatureSurfaces();
});

test('context invalidation releases all stale records even if one owner close throws',()=>{
  for(const boundary of ['workspace','past']){
    const f=fixture({throwOnClose:'chess'}),a=f.panel('chess-console'),b=f.panel('youtube-player-console');
    f.mount('chess',a);f.mount('youtube',b);
    if(boundary==='workspace')f.scope.workspace.activeId='world:other';else f.owner.goTo(f.owner.getSnapshot().frames[0].revision);
    assert.throws(()=>f.api.prepareFeatureNavigation('youtube'),error=>error.name==='AggregateError');
    assert.equal(f.api.records().length,0,boundary+' invalidation left an attached record');
    assert.equal(a.hidden,true);assert.equal(b.hidden,true);assert.equal(f.closed.length,2);
    assert.ok(f.observers.every(observer=>observer.disconnected));
  }
});
