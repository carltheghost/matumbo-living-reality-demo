import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';

const repo=process.env.MATUMBO_TEST_REPO_ROOT
  ?pathToFileURL(resolve(process.env.MATUMBO_TEST_REPO_ROOT)+sep):new URL('../',import.meta.url);
const {element}=await import(new URL('tests/dom-adapter.mjs',repo));
const {createRealityTimeline}=await import(new URL('src/domains/reality-timeline.js',repo));
const source=await readFile(new URL('src/render/reality-assembly.js',repo),'utf8');
function between(start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a);
  assert.ok(a>=0&&b>a,'actual production section exists: '+start);
  return source.slice(a,b);
}
const entryFocus=between('  function focusFeatureEntry(','  function hasLiveFeaturePanel(');
const directoryFocus=between('  function setDirectory(','  directoryToggle.onclick=');
const quickEntry=between('  const selectSearchResult=()=>{','  catalogSearch.oninput=');

function quickEntryFixture(value,entries,names={}){
  const calls=[],scope={quickSearch:{value},catalog:new Map(entries),
    featureMap:new Map(entries.map(([id])=>[id,{label:id,...names[id]}])),labelFor:feature=>feature.localized??feature.label,
    catalogSearch:{focus(){calls.push('catalog-focus');}},
    select:id=>calls.push('select:'+id),setDirectory:open=>calls.push('directory:'+open),
    enter:id=>calls.push('enter:'+id),focusFeatureEntry:id=>calls.push('focus:'+id),say:message=>calls.push('say:'+message)};
  runInNewContext(quickEntry+'\nglobalThis.submit=selectSearchResult;',scope,{filename:'production-quick-entry.fixture.js'});
  return {submit:scope.submit,calls};
}

test('quick-search submit enters the first visible result before the guarded owner focus handoff',()=>{
  const f=quickEntryFixture('Music',[['hidden',{hidden:true}],['youtube',{hidden:false}],['other',{hidden:false}]]);
  assert.equal(f.submit(),true);
  assert.deepEqual(f.calls,['select:youtube','directory:false','enter:youtube','focus:youtube']);
});

test('quick-search exact feature identity wins over earlier broad description matches',()=>{
  const f=quickEntryFixture(' YouTube ',[['social-mirror',{hidden:false}],['youtube',{hidden:false}]]);
  assert.equal(f.submit(),true);
  assert.deepEqual(f.calls,['select:youtube','directory:false','enter:youtube','focus:youtube']);
});

test('quick-search exact visible label wins while hidden exact matches remain excluded',()=>{
  const f=quickEntryFixture('Music',[
    ['music',{hidden:true}],['social-mirror',{hidden:false}],['youtube',{hidden:false}],
  ],{youtube:{label:'YouTube',localized:'Music'}});
  assert.equal(f.submit(),true);
  assert.deepEqual(f.calls,['select:youtube','directory:false','enter:youtube','focus:youtube']);
});

test('empty quick search keeps focus in the directory without entering an owner',()=>{
  const f=quickEntryFixture('   ',[['youtube',{hidden:false}]]);
  assert.equal(f.submit(),false);
  assert.deepEqual(f.calls,['directory:true','catalog-focus']);
});

test('quick search with no result never schedules an unrelated owner focus',()=>{
  const f=quickEntryFixture('missing',[['youtube',{hidden:true}]]);
  assert.equal(f.submit(),false);
  assert.deepEqual(f.calls,['say:Nullum obiectum inventum.']);
});

// Both production functions execute verbatim. The fixture supplies completed
// mount records and the real timeline owner; it does not implement navigation
// or mounting. Existing DOM adapter nodes gain only the DOM APIs used here.
// RAF is manually advanced one frame at a time. Layout visibility is an
// adapted observation, not native CSS3D, browser Tab-order or touch evidence.
function dom(){
  let document;
  const focusCalls=[];
  function make(tag){
    const node=element(tag,document),setAttribute=node.setAttribute.bind(node),focus=node.focus.bind(node);
    node.tabIndex=['button','input','select','textarea','summary'].includes(tag)?0:-1;
    node.setAttribute=(name,value)=>{
      setAttribute(name,value);
      if(name==='tabindex')node.tabIndex=Number(value);
      if(name==='href'&&tag==='a')node.tabIndex=0;
    };
    node.matches=selector=>selector.split(',').some(part=>{
      const match=/^([a-z][\w-]*)?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(part.trim());
      assert.ok(match,'fixture supports the production selector: '+part);
      const [,head,attribute,value]=match;
      return (!head||node.tagName.toLowerCase()===head)
        &&(!attribute||(value===undefined?node.getAttribute(attribute)!==null:node.getAttribute(attribute)===value));
    });
    node.closest=selector=>{for(let current=node;current;current=current.parentNode)if(current.matches(selector))return current;return null;};
    node.querySelectorAll=selector=>{
      const found=[];
      function visit(parent){for(const child of parent.children){if(child.matches(selector))found.push(child);visit(child);}}
      visit(node);return found;
    };
    node.contains=other=>{for(let current=other;current;current=current.parentNode)if(current===node)return true;return false;};
    node.focus=options=>{focusCalls.push({node,options});focus();};
    const classes=new Set();
    node.classList={contains:name=>classes.has(name),remove:(...names)=>names.forEach(name=>classes.delete(name)),
      toggle(name,force){const next=force??!classes.has(name);if(next)classes.add(name);else classes.delete(name);return next;}};
    return node;
  }
  document=make('document');document.ownerDocument=document;
  document.createElement=make;document.body=make('body');document.append(document.body);document.activeElement=document.body;
  return {document,focusCalls};
}

function fixture(){
  const {document,focusCalls}=dom(),root=document.createElement('section'),host=document.createElement('div');
  document.body.append(root,host);
  const owner=createRealityTimeline({objects:[
    {id:'asset-token',position:[0,0,0],shape:'rectangle',size:1,open:true},
    {id:'t402',position:[8,0,0],shape:'rectangle',size:1,open:true},
  ],selectedId:'asset-token'});
  const mountedSurfaces=new Map(),raf=new Map(),directoryToggle=document.createElement('button'),locate=document.createElement('button'),search=document.createElement('input');
  root.append(directoryToggle,locate,search);
  let nextRaf=0,frameNumber=0,snapshotReads=0;
  const scope={document,root,directoryToggle,mountedSurfaces,workspace:{activeId:'world:root'},active:true,destroyed:false,surfaceContextRevision:4,
    owner:{getSnapshot(){snapshotReads+=1;return owner.getSnapshot();}},
    requestAnimationFrame(callback){const id=++nextRaf;raf.set(id,callback);return id;},
    getComputedStyle(node){for(let current=node;current;current=current.parentNode)if(current.style.visibility)return {visibility:current.style.visibility};return {visibility:'visible'};},
    find(selector){
      if(selector==='[data-search]')return search;
      if(selector==='[data-quick-find] button[type="submit"]')return locate;
      throw Error('Unexpected directory lookup: '+selector);
    },
    setViewControlsVisible(){},
  };
  runInNewContext(entryFocus+'\n'+directoryFocus+'\nglobalThis.api={focusFeatureEntry,setDirectory};',scope,{filename:'production-entry-focus.fixture.js'});
  function panel(id){const node=document.createElement('aside');node.id=id;root.append(node);return node;}
  function control(parent,tag='button',id='control'){const node=document.createElement(tag);node.id=id;parent.append(node);return node;}
  function record(featureId,panel){const value={featureId,workspaceId:'world:root',livePanel:panel};mountedSurfaces.set(featureId,value);return value;}
  function frame(){const callbacks=[...raf.values()];raf.clear();frameNumber+=1;for(const callback of callbacks)callback(frameNumber*16);}
  function ready(){
    const target=panel('asset-token-launch'),input=control(target,'input','owner-input'),value=record('asset-token',target);
    locate.focus();focusCalls.length=0;
    return {target,input,record:value};
  }
  return {scope,api:scope.api,document,root,host,owner,mountedSurfaces,raf,focusCalls,directoryToggle,locate,search,
    panel,control,record,frame,ready,snapshotReads:()=>snapshotReads};
}

test('entry focus rejects absent, fallback and initially hidden surfaces without scheduling',()=>{
  const f=fixture();
  assert.equal(f.api.focusFeatureEntry('asset-token'),false);
  f.record('asset-token',null);
  assert.equal(f.api.focusFeatureEntry('asset-token'),false);
  const panel=f.panel('asset-token-launch');panel.hidden=true;f.record('asset-token',panel);
  assert.equal(f.api.focusFeatureEntry('asset-token'),false);
  assert.equal(f.raf.size,0);assert.equal(f.focusCalls.length,0);assert.equal(f.snapshotReads(),0);
});

test('successful entry waits for two distinct frames and focuses within the exact owner with preventScroll',()=>{
  const f=fixture(),{target,input,record}=f.ready(),neighbor=f.panel('t402-console'),other=f.control(neighbor,'button','neighbor-first');
  f.record('t402',neighbor);input.value='unsaved owner state';target.scrollTop=91;
  const before=f.owner.getSnapshot();
  assert.equal(f.api.focusFeatureEntry('asset-token'),true);
  assert.equal(f.raf.size,1);assert.equal(f.document.activeElement,f.locate);assert.equal(f.focusCalls.length,0);
  f.frame();
  assert.equal(f.raf.size,1);assert.equal(f.document.activeElement,f.locate);assert.equal(f.focusCalls.length,0);
  f.frame();
  assert.equal(f.raf.size,0);assert.equal(f.document.activeElement,input);assert.notEqual(f.document.activeElement,other);
  assert.equal(f.focusCalls.length,1);assert.equal(f.focusCalls[0].options.preventScroll,true);
  assert.equal(f.mountedSurfaces.get('asset-token'),record);assert.equal(record.livePanel,target);
  assert.equal(input.value,'unsaved owner state');assert.equal(target.scrollTop,91);
  assert.deepEqual(f.owner.getSnapshot(),before,'focus never mutates geometric or history state');
});

test('CSS3D-style DOM adoption may clear focus to BODY and still completes only after frame two',()=>{
  const f=fixture(),{target,input}=f.ready();
  f.api.focusFeatureEntry('asset-token');f.frame();
  f.host.append(target);f.document.activeElement=f.document.body;
  assert.equal(target.isConnected,true);assert.equal(f.focusCalls.length,0);
  f.frame();
  assert.equal(f.document.activeElement,input);assert.equal(target.parentNode,f.host);
  assert.equal(f.focusCalls[0].options.preventScroll,true);
});

test('entry skips disabled, hidden, inert, invisible and non-tab controls before the first eligible owner control',()=>{
  const f=fixture(),target=f.panel('asset-token-launch');f.record('asset-token',target);
  const negative=f.control(target);negative.setAttribute('tabindex','-1');
  const disabled=f.control(target);disabled.disabled=true;
  const selfHidden=f.control(target);selfHidden.hidden=true;
  const hiddenGroup=f.control(target,'section');hiddenGroup.hidden=true;f.control(hiddenGroup);
  const inertGroup=f.control(target,'section');inertGroup.setAttribute('inert','');f.control(inertGroup);
  const selfInert=f.control(target);selfInert.setAttribute('inert','');
  const noLayout=f.control(target);noLayout.style.display='none';
  const hiddenVisibility=f.control(target);hiddenVisibility.style.visibility='hidden';
  const collapsedVisibility=f.control(target);collapsedVisibility.style.visibility='collapse';
  f.control(target,'a','not-a-link');
  const eligible=f.control(target,'a','owner-link');eligible.setAttribute('href','#owner');
  f.control(target,'button','later-owner-control');
  f.api.focusFeatureEntry('asset-token');f.frame();f.frame();
  assert.equal(f.document.activeElement,eligible);assert.equal(f.focusCalls.length,1);
});

test('no eligible control does not escape into a retained neighbor or page chrome',()=>{
  const f=fixture(),target=f.panel('asset-token-launch'),neighbor=f.panel('t402-console');
  f.record('asset-token',target);f.record('t402',neighbor);
  const disabled=f.control(target);disabled.disabled=true;f.control(neighbor,'button','neighbor-button');
  f.locate.focus();f.focusCalls.length=0;
  f.api.focusFeatureEntry('asset-token');f.frame();f.frame();
  assert.equal(f.document.activeElement,f.locate);assert.equal(f.focusCalls.length,0);
});

test('deferred entry cancels on exact-record, context, selection and panel invalidation',()=>{
  const cases=[
    ['destroyed',f=>{f.scope.destroyed=true;}],
    ['inactive',f=>{f.scope.active=false;}],
    ['context revision changed',f=>{f.scope.surfaceContextRevision+=1;}],
    ['workspace changed',f=>{f.scope.workspace.activeId='world:other';}],
    ['past mode',f=>{f.owner.goTo(0);}],
    ['proposed mode',f=>{f.owner.propose('review');}],
    ['another selected owner',f=>{f.owner.select('t402');}],
    ['record released',f=>{f.mountedSurfaces.delete('asset-token');}],
    ['same panel has a replacement record',(f,value)=>{f.mountedSurfaces.set('asset-token',{...value.record});}],
    ['panel hidden',(f,value)=>{value.target.hidden=true;}],
    ['panel detached',(f,value)=>{value.target.remove();}],
    ['workspace returned after invalidation',f=>{f.scope.workspace.activeId='world:other';f.scope.surfaceContextRevision+=1;f.scope.workspace.activeId='world:root';}],
  ];
  for(const [name,invalidate] of cases){
    const f=fixture(),value=f.ready();
    f.api.focusFeatureEntry('asset-token');f.frame();invalidate(f,value);f.frame();
    assert.equal(f.document.activeElement,f.locate,name);assert.equal(f.focusCalls.length,0,name);assert.equal(f.raf.size,0,name);
  }
});

test('disposed or inactive assembly never reads an owner after teardown',()=>{
  for(const flag of ['destroyed','active']){
    const f=fixture();f.ready();f.api.focusFeatureEntry('asset-token');f.frame();
    f.scope[flag]=flag==='destroyed';
    f.scope.owner.getSnapshot=()=>{throw Error('disposed owner must not be touched');};
    assert.doesNotThrow(()=>f.frame(),flag);
    assert.equal(f.focusCalls.length,0,flag);assert.equal(f.snapshotReads(),0,flag);
  }
});

test('a user focus move before either deferred frame cancels the handoff, including within the owner',()=>{
  for(const when of ['before-first','between-frames']){
    for(const destination of ['page-chrome','owner-control']){
      const f=fixture(),{target}=f.ready(),userControl=destination==='owner-control'?f.control(target,'input','user-chosen'):f.search;
      f.api.focusFeatureEntry('asset-token');
      if(when==='between-frames')f.frame();
      userControl.focus();f.focusCalls.length=0;
      if(when==='before-first')f.frame();
      f.frame();
      assert.equal(f.document.activeElement,userControl,when+' '+destination);
      assert.equal(f.focusCalls.length,0,when+' '+destination);
    }
  }
});

test('rapid entries only focus the presently selected retained owner',()=>{
  const f=fixture(),{input:first}=f.ready(),secondPanel=f.panel('t402-console'),second=f.control(secondPanel,'input','second-owner');
  f.record('t402',secondPanel);
  f.api.focusFeatureEntry('asset-token');f.owner.select('t402');f.api.focusFeatureEntry('t402');
  f.frame();assert.equal(f.focusCalls.length,0);f.frame();
  assert.equal(f.document.activeElement,second);assert.notEqual(f.document.activeElement,first);
  assert.equal(f.focusCalls.length,1);
});

test('a stale callback cannot focus a reopened same-ID record, while its new request can',()=>{
  const f=fixture(),{target,input}=f.ready();
  f.api.focusFeatureEntry('asset-token');f.frame();
  const replacement=f.record('asset-token',target);
  f.frame();assert.equal(f.focusCalls.length,0);
  f.api.focusFeatureEntry('asset-token');f.frame();f.frame();
  assert.equal(f.mountedSurfaces.get('asset-token'),replacement);
  assert.equal(f.document.activeElement,input);assert.equal(f.focusCalls.length,1);
});

test('focus eligibility is observed after the two-frame delay',()=>{
  const f=fixture(),{target,input}=f.ready(),later=f.control(target,'summary','later-eligible');
  f.api.focusFeatureEntry('asset-token');f.frame();input.disabled=true;f.frame();
  assert.equal(f.document.activeElement,later);assert.equal(f.focusCalls.length,1);
});

test('closing the directory restores the visible compact trigger or desktop Locate without reopening search',()=>{
  for(const compactVisible of [true,false]){
    const f=fixture();
    f.root.classList.toggle('assembly-directory-open',true);
    f.directoryToggle.style.display=compactVisible?'block':'none';
    f.search.focus();f.focusCalls.length=0;
    f.api.setDirectory(false,{restoreFocus:true});
    assert.equal(f.document.activeElement,compactVisible?f.directoryToggle:f.locate);
    assert.equal(f.focusCalls.length,1);assert.equal(f.focusCalls[0].options.preventScroll,true);
    assert.equal(f.root.classList.contains('assembly-directory-open'),false);
    assert.equal(f.directoryToggle.getAttribute('aria-expanded'),'false');
  }
  const f=fixture();f.search.focus();f.focusCalls.length=0;
  f.api.setDirectory(false,{restoreFocus:false});
  assert.equal(f.document.activeElement,f.search);assert.equal(f.focusCalls.length,0);
});
