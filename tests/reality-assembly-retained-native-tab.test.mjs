import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';

const repo=process.env.MATUMBO_TEST_REPO_ROOT
  ?pathToFileURL(resolve(process.env.MATUMBO_TEST_REPO_ROOT)+sep):new URL('../',import.meta.url);
const {element}=await import(new URL('tests/dom-adapter.mjs',repo));
const source=await readFile(new URL('tests/browser-live-object-neighbors.mjs',repo),'utf8');
const start=source.indexOf('async function hit('),end=source.indexOf('async function controlScrollDirection(',start);
assert.ok(start>=0&&end>start,'current browser harness helper section exists');
const actualHelpers=source.slice(start,end);

// Executes the actual hit, tabsTo and controlDiagnostic functions verbatim,
// including their page-evaluation callbacks. The existing DOM adapter gains
// only the queried DOM APIs. Keyboard ports follow an explicitly supplied
// circular focus trace; they do not implement route planning or batching.
// Scripted focus, activeElement writes and synthetic events throw. This proves
// helper behavior with adapted DOM/time/input observations, not browser Tab
// order, CSS3D layout, trusted-event dispatch or hosted performance.
function fixture({observationMs=0,keyMs=0}={}){
  let document,active,clock=0,held=false,nativeOrder=[],pressCount=0,pointTarget=null;
  const evidence=[],actions=[],keys=[],observations=[];
  const state={onKey:null,onEvaluate:null,failPress:null,failDown:null,candidateQueries:0};
  const forbidden=()=>{throw Error('Harness attempted scripted focus or synthetic input');};
  function make(tag){
    const node=element(tag,document),setAttribute=node.setAttribute.bind(node);
    node.className='';node.open=false;
    node.tabIndex=['button','input','select','textarea','summary','iframe'].includes(tag)?0:-1;
    node.setAttribute=(name,value)=>{
      setAttribute(name,value);
      if(name==='tabindex')node.tabIndex=Number(value);
      if(name==='href'&&tag==='a'||name==='contenteditable'&&value==='true')node.tabIndex=0;
      if(name==='open')node.open=true;
      if(name==='class')node.className=String(value);
    };
    const matchesOne=(current,part)=>{
      if(part===':disabled')return current.disabled;
      if(part==='details:not([open])')return current.tagName==='DETAILS'&&!current.open;
      if(part.startsWith('#'))return current.id===part.slice(1);
      if(part.startsWith('.'))return current.className.split(/\s+/).includes(part.slice(1));
      const match=/^([a-z][\w-]*)?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(part);
      assert.ok(match,'fixture supports helper selector: '+part);
      const [,head,attribute,value]=match;
      return (!head||current.tagName.toLowerCase()===head)
        &&(!attribute||(value===undefined?current.getAttribute(attribute)!==null:current.getAttribute(attribute)===value));
    };
    node.matches=selector=>selector.split(',').some(choice=>{
      const parts=choice.trim().split(/\s+/);let current=node;
      if(!matchesOne(current,parts.pop()))return false;
      while(parts.length){const part=parts.pop();current=current.parentElement;
        while(current&&!matchesOne(current,part))current=current.parentElement;
        if(!current)return false;
      }
      return true;
    });
    node.closest=selector=>{for(let current=node;current;current=current.parentElement)if(current.matches(selector))return current;return null;};
    node.querySelectorAll=selector=>{
      if(node===document&&selector.startsWith('button,input,select,textarea,'))state.candidateQueries++;
      if(selector===':scope > summary')return node.children.filter(child=>child.tagName==='SUMMARY');
      const found=[];
      function walk(parent){for(const child of parent.children){if(child.matches(selector))found.push(child);walk(child);}}
      walk(node);return found;
    };
    node.querySelector=selector=>node.querySelectorAll(selector)[0]??null;
    node.contains=other=>{for(let current=other;current;current=current.parentElement)if(current===node)return true;return false;};
    node.insertBefore=(child,before)=>{child.remove();const index=node.children.indexOf(before);assert.ok(index>=0);child.parentNode=node;node.children.splice(index,0,child);};
    node.getBoundingClientRect=()=>({left:10,top:20,width:60,height:40,toJSON(){return {left:this.left,top:this.top,width:this.width,height:this.height};}});
    node.focus=forbidden;node.dispatchEvent=forbidden;node.click=forbidden;
    return node;
  }
  document=make('document');document.ownerDocument=document;
  document.body=make('body');document.append(document.body);
  document.createElement=make;document.getElementById=id=>document.querySelector('#'+id);
  Object.defineProperty(document,'activeElement',{get:()=>active,set:forbidden});
  document.elementFromPoint=()=>pointTarget;
  active=document.body;
  const world=make('section');world.id='reality-assembly';document.body.append(world);
  const getComputedStyle=node=>{
    let visibility='visible';
    for(let current=node;current;current=current.parentElement)if(current.style.visibility){visibility=current.style.visibility;break;}
    return {visibility,display:node.style.display??'block',overflowY:node.style.overflowY??'visible'};
  };
  const scope={document,window:{},innerWidth:1200,innerHeight:900,getComputedStyle,
    now:()=>clock,unreachableControl:null,KeyboardEvent:forbidden,MouseEvent:forbidden,
    recordEvidence:entry=>evidence.push(entry),recordAction:entry=>actions.push(entry),
    page:{keyboard:{
      async down(key){assert.equal(key,'Shift');keys.push({method:'down',key});held=true;if(state.failDown)throw state.failDown;},
      async up(key){assert.equal(key,'Shift');keys.push({method:'up',key});held=false;},
      async press(key){
        assert.equal(key,'Tab','all focus movement uses sequential native Tab presses');
        const from=active;pressCount++;
        keys.push({method:'press',key,shift:held,from:from.id,ordinal:pressCount});
        if(state.failPress?.(pressCount))throw state.failPress(pressCount);
        const index=nativeOrder.indexOf(active),step=held?-1:1;
        active=nativeOrder[(index+step+nativeOrder.length)%nativeOrder.length]??document.body;
        clock+=keyMs;
        state.onKey?.({ordinal:pressCount,from,to:active,shift:held,setActive:node=>{active=node;}});
        keys.at(-1).to=active.id;
      },
    }},
  };
  runInNewContext(actualHelpers+'\nglobalThis.api={hit,tabsTo};',scope,{filename:'actual-native-tab-helpers.fixture.js'});
  function locator(getTargets){
    const targets=typeof getTargets==='function'?getTargets:()=>Array.isArray(getTargets)?getTargets:[getTargets];
    const calls={evaluate:0,evaluateAll:0,count:0};
    return {calls,
      async evaluate(callback,arg){
        calls.evaluate++;clock+=observationMs;state.onEvaluate?.({number:calls.evaluate});
        const nodes=targets();assert.equal(nodes.length,1,'strict locator evaluation');
        const result=callback(nodes[0],arg);observations.push(result);return result;
      },
      async evaluateAll(callback,arg){calls.evaluateAll++;clock+=observationMs;return callback(targets(),arg);},
      async count(){calls.count++;return targets().length;},
      async getAttribute(name){return targets()[0]?.getAttribute(name)??null;},
    };
  }
  function panel(id){const node=make('aside');node.id=id;world.append(node);return node;}
  function control(parent,id,tag='button'){
    const node=make(tag);node.id=id;node.setAttribute('aria-label',id);parent.append(node);return node;
  }
  return {api:scope.api,scope,document,world,state,evidence,actions,keys,observations,locator,panel,control,make,
    setActive:node=>{active=node;},setOrder:nodes=>{nativeOrder=nodes;},setPoint:node=>{pointTarget=node;},
    get active(){return active;},get shiftHeld(){return held;},get time(){return clock;},
    batches:()=>evidence.filter(entry=>entry.kind==='native-tab-batch'),
    plans:()=>evidence.filter(entry=>entry.kind==='tab-route-plan'),
    reversals:()=>evidence.filter(entry=>entry.kind==='tab-route-reversal'),
  };
}
function corridor(length=25,options={}){
  const f=fixture(options),panel=f.panel(options.ownerId??'chess-console');
  const controls=Array.from({length},(_,i)=>f.control(panel,'c'+i));
  f.setOrder(controls);f.setActive(controls.at(-1));f.setPoint(controls[0]);
  return Object.assign(f,{panelNode:panel,controls,target:f.locator(controls[0])});
}

test('24-key reverse corridor uses native sequential keys, <=4 batches, final four singles and one held Shift',async()=>{
  const f=corridor(25,{observationMs:4000,keyMs:500});
  assert.equal(await f.api.tabsTo(f.target),24);
  assert.equal(f.active,f.controls[0]);assert.equal(f.shiftHeld,false);
  assert.deepEqual(f.keys.map(key=>[key.method,key.key]),[['down','Shift'],...Array.from({length:24},()=>['press','Tab']),['up','Shift']]);
  assert.deepEqual(f.keys.filter(key=>key.method==='press').map(key=>key.to),Array.from({length:24},(_,i)=>'c'+(23-i)));
  assert.ok(f.keys.filter(key=>key.method==='press').every(key=>key.shift));
  assert.deepEqual(f.batches().map(batch=>batch.count),[4,4,4,4,4,1,1,1,1]);
  assert.equal(f.target.calls.evaluate,10);assert.equal(f.state.candidateQueries,1);
  assert.equal(f.actions.at(-1).routeScans,1);assert.equal(f.actions.at(-1).observationMilliseconds,40000);
  assert.equal(f.actions.at(-1).keyMilliseconds,12000);assert.equal(f.time,52000);
  assert.equal(f.scope.window.__NEIGHBOR_TAB_ROUTE__.target,f.controls[0]);
  assert.equal(f.scope.window.__NEIGHBOR_TAB_ROUTE__.candidates[12],f.controls[12]);
});

test('same-owner Music corridor can batch; cross-owner transition remains single',async()=>{
  const music=corridor(25,{ownerId:'youtube-player-console'});
  assert.equal(await music.api.tabsTo(music.target),24);assert.equal(music.batches()[0].count,4);
  const f=fixture(),chess=f.panel('chess-console'),player=f.panel('youtube-player-console'),header=f.panel('header');header.className='assembly-header';
  const left=Array.from({length:9},(_,i)=>f.control(chess,'chess'+i));
  const right=Array.from({length:9},(_,i)=>f.control(player,'music'+i));
  const tail=Array.from({length:30},(_,i)=>f.control(header,'header'+i));
  f.setOrder([...left,...right,...tail]);f.setActive(right.at(-1));
  assert.equal(await f.api.tabsTo(f.locator(left[0])),17);
  const crossing=f.batches().find(batch=>batch.from==='music0');
  assert.equal(crossing.count,1);assert.equal(crossing.expected,'chess8');
  assert.ok(f.batches().some(batch=>batch.count===4));
});

for(const barrier of ['radio','quick-search','directory','iframe','contenteditable','shadowRoot']){
  test(barrier+' barrier is approached and exited one native Tab at a time',async()=>{
    const f=corridor(33),old=f.controls[22];let sensitive=old;
    if(barrier==='radio'||barrier==='iframe'){
      sensitive=f.make(barrier==='radio'?'input':'iframe');sensitive.id=old.id;sensitive.setAttribute('aria-label',old.id);
      if(barrier==='radio')sensitive.setAttribute('type','radio');
      f.panelNode.insertBefore(sensitive,old);old.remove();f.controls[22]=sensitive;
    }else if(barrier==='quick-search')sensitive.setAttribute('data-quick-search','');
    else if(barrier==='directory')sensitive.className='assembly-directory';
    else if(barrier==='contenteditable')sensitive.setAttribute('contenteditable','true');
    else sensitive.shadowRoot={};
    f.setOrder(f.controls);
    assert.equal(await f.api.tabsTo(f.target),32);
    for(const id of ['c23','c22'])assert.equal(f.batches().find(batch=>batch.from===id)?.count,1,id+' stays observable');
    assert.ok(f.batches().every(batch=>batch.count<=4));
  });
}

test('unexpected actual focus endpoint rescans and takes a conservative single next step',async()=>{
  const f=corridor();f.state.onKey=({ordinal,setActive})=>{if(ordinal===4)setActive(f.controls[18]);};
  assert.equal(await f.api.tabsTo(f.target),22);
  assert.equal(f.state.candidateQueries,2);assert.equal(f.plans().length,2);
  assert.equal(f.plans()[1].mismatch,true);assert.equal(f.plans()[1].active,'c18');
  assert.equal(f.batches()[1].count,1);assert.equal(f.active,f.controls[0]);
});

test('replacement target with the same ID invalidates cached DOM identity',async()=>{
  const f=corridor(),original=f.controls[0];let target=original,replacement;
  const locator=f.locator(()=>[target]);
  f.state.onKey=({ordinal})=>{if(ordinal===4){
    replacement=f.make('button');replacement.id=original.id;replacement.setAttribute('aria-label',original.id);
    f.panelNode.insertBefore(replacement,original);original.remove();f.controls[0]=replacement;target=replacement;
  }};
  assert.equal(await f.api.tabsTo(locator),24);
  assert.equal(f.state.candidateQueries,2);assert.equal(f.active,replacement);assert.equal(original.isConnected,false);
  assert.equal(f.scope.window.__NEIGHBOR_TAB_ROUTE__.target,replacement);
  assert.ok(!f.scope.window.__NEIGHBOR_TAB_ROUTE__.candidates.includes(original));
});

test('visibility signature changes and detached cached candidates each force a fresh scan',async()=>{
  for(const change of ['signature','detached']){
    const f=corridor();f.state.onKey=({ordinal})=>{if(ordinal===4){
      if(change==='signature')f.document.body.className='compact';
      else{f.controls[10].remove();f.controls.splice(10,1);}
    }};
    assert.equal(await f.api.tabsTo(f.target),change==='signature'?24:23);
    assert.equal(f.state.candidateQueries,2,change);assert.equal(f.actions.at(-1).routeScans,2,change);
  }
});

test('blocked forward Tab recovers by one native reversal without scripted focus',async()=>{
  const f=corridor();f.setActive(f.controls[0]);
  f.state.onKey=({from,shift,setActive})=>{if(!shift)setActive(from);};
  assert.equal(await f.api.tabsTo(f.locator(f.controls[24])),5);
  assert.equal(f.active,f.controls[24]);assert.equal(f.reversals().length,1);
  assert.equal(f.reversals()[0].fromKey,'Tab');assert.equal(f.reversals()[0].toKey,'Shift+Tab');
  assert.equal(f.actions.at(-1).reversed,true);assert.equal(f.shiftHeld,false);
  assert.deepEqual(f.keys.map(key=>[key.method,key.key]),[...Array.from({length:4},()=>['press','Tab']),['down','Shift'],['press','Tab'],['up','Shift']]);
});

test('both directions blocked terminate at exactly 180 native Tab presses with a single reversal',async()=>{
  const f=corridor();f.state.onKey=({from,setActive})=>setActive(from);
  await assert.rejects(f.api.tabsTo(f.target),/Bounded native Tab traversal did not reach c0/);
  assert.equal(f.keys.filter(key=>key.method==='press').length,180);
  assert.equal(f.reversals().length,1);assert.equal(f.active,f.controls[24]);assert.equal(f.shiftHeld,false);
  assert.equal(f.keys.filter(key=>key.method==='down').length,1);assert.equal(f.keys.filter(key=>key.method==='up').length,1);
  assert.equal(f.scope.unreachableControl.target.id,'c0');assert.equal(f.actions.length,0);
  assert.ok(f.batches().every(batch=>batch.count<=4));
});

test('90-second deadline stops within a batch and releases Shift',async()=>{
  const f=corridor(25,{keyMs:6000});
  await assert.rejects(f.api.tabsTo(f.target),/Bounded native Tab traversal/);
  assert.equal(f.keys.filter(key=>key.method==='press').length,15);assert.equal(f.time,90000);
  assert.equal(f.batches().at(-1).count,3);assert.equal(f.shiftHeld,false);
  assert.deepEqual(f.keys.at(-1),{method:'up',key:'Shift'});
});

test('an observation consuming the deadline cannot dispatch a late native Tab',async()=>{
  const f=corridor(25,{observationMs:90000});
  await assert.rejects(f.api.tabsTo(f.target),/Bounded native Tab traversal/);
  assert.equal(f.keys.filter(key=>key.method==='press').length,0);assert.equal(f.shiftHeld,false);
  assert.equal(f.batches()[0].count,0);assert.equal(f.active,f.controls[24]);
});

test('Shift is released when native press, observation or modifier-down rejects',async()=>{
  for(const failure of ['press','observation','down']){
    const f=corridor(),error=new Error('fixture '+failure+' rejected');
    if(failure==='press')f.state.failPress=ordinal=>ordinal===2?error:null;
    else if(failure==='observation')f.state.onEvaluate=({number})=>{if(number===2)throw error;};
    else f.state.failDown=error;
    await assert.rejects(f.api.tabsTo(f.target),caught=>caught===error);
    assert.equal(f.shiftHeld,false,failure);assert.deepEqual(f.keys.at(-1),{method:'up',key:'Shift'},failure);
    assert.equal(f.keys.filter(key=>key.method==='down').length,1,failure);
    assert.equal(f.keys.filter(key=>key.method==='up').length,1,failure);
    assert.equal(f.actions.length,0,failure);
  }
});

test('already-focused target dispatches no keys and does not reuse a prior route token',async()=>{
  const f=corridor(9);assert.equal(await f.api.tabsTo(f.target),8);
  const token=f.scope.window.__NEIGHBOR_TAB_ROUTE__.token,keys=f.keys.length;
  assert.equal(await f.api.tabsTo(f.target),0);assert.equal(f.keys.length,keys);
  f.setActive(f.controls[8]);assert.equal(await f.api.tabsTo(f.target),8);
  assert.ok(f.scope.window.__NEIGHBOR_TAB_ROUTE__.token>token);assert.equal(f.state.candidateQueries,2);
});

test('hit makes one atomic evaluateAll for uniqueness, exact focus and native point observation',async()=>{
  const f=corridor(2);f.setActive(f.controls[0]);
  const child=f.make('span');f.controls[0].append(child);f.setPoint(child);
  const result=await f.api.hit(f.target,{requireFocus:true});
  assert.equal(result.x,40);assert.equal(result.y,40);assert.equal(result.width,60);
  assert.deepEqual(f.target.calls,{evaluate:0,evaluateAll:1,count:0});assert.equal(f.keys.length,0);
});

test('atomic hit rejects duplicate and absent targets before reading geometry',async()=>{
  const f=corridor(2);f.controls[0].getBoundingClientRect=()=>{throw Error('duplicate geometry must not be read');};
  for(const nodes of [[],[f.controls[0],f.controls[1]]]){
    const locator=f.locator(nodes);assert.equal(await f.api.hit(locator,{requireFocus:true}),null);
    assert.deepEqual(locator.calls,{evaluate:0,evaluateAll:1,count:0});
  }
});

test('atomic hit rejects no focus, disabled, inert, hidden and occluded controls',async()=>{
  for(const reason of ['focus','disabled','inert','hidden','occluded']){
    const f=corridor(2);f.setActive(f.controls[0]);
    if(reason==='focus')f.setActive(f.controls[1]);
    if(reason==='disabled')f.controls[0].disabled=true;
    if(reason==='inert')f.panelNode.setAttribute('inert','');
    if(reason==='hidden')f.panelNode.hidden=true;
    if(reason==='occluded')f.setPoint(f.controls[1]);
    assert.equal(await f.api.hit(f.target,{requireFocus:true}),null,reason);
    assert.deepEqual(f.target.calls,{evaluate:0,evaluateAll:1,count:0},reason);assert.equal(f.keys.length,0);
  }
});
