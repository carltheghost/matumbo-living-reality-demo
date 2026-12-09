import test from 'node:test';
import assert from 'node:assert/strict';
import { createObjectSpacePresentationSnapshot } from '../src/presentation/object-space-presentation.js';
import { projectObjectInformation, projectObjectInformationRegion } from '../src/render/object-space-information.js';
import { createObjectSpaceReceiverFrame } from '../src/presentation/object-space-receiver-frame.js';
import { createGoogleCastReceiverAdapter } from '../src/presentation/platform-endpoint-adapters.js';

// Production Cast receiver and frame bridge. CAF transport, child-window
// messages and application work are explicit fixtures; no physical TV claim.
const namespace='urn:x-cast:com.matumbo.objectspace.v1';
const senderId='sender:phone',sessionId='cast:session',receiverId='cast-receiver',presenterId='phone:owner';
const snapshot=(revision=1)=>({sessionId,receiverId,presenterId,viewRevision:revision,contentDigest:'digest:'+revision,
  viewContext:{sessionId,receiverId,presenterId}});
const receipt=value=>({applied:true,viewRevision:value.viewRevision,contentDigest:value.contentDigest});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
async function until(predicate,label){const deadline=Date.now()+1500;while(!predicate()){assert.ok(Date.now()<deadline,'Fixture did not reach '+label);await new Promise(resolve=>setImmediate(resolve));}}
function fixture(t,{validate=async value=>value,apply=async value=>receipt(value),onStatus}={}){
  let listener=null,senders=[{id:senderId}],starts=0,stops=0;
  const replies=[],statuses=[],removed=[],applied=[],validated=[];
  const context={
    addCustomMessageListener(ns,fn){assert.equal(ns,namespace);listener=fn;},
    removeCustomMessageListener(...args){removed.push(args);},
    getSenders:()=>senders,
    sendCustomMessage(ns,to,data){replies.push({namespace:ns,to,data});},
    start(){starts++;},stop(){stops++;},
  };
  const adapter=createGoogleCastReceiverAdapter({receiverContext:context,
    validateSnapshot:async(value,transport)=>{validated.push(value);return validate(value,transport);},
    onSnapshot:async(value,transport)=>{applied.push(value);return apply(value,transport);},
    onStatus:value=>{statuses.push(value);onStatus?.(value);},
  });
  adapter.start();const originalListener=listener;
  t.after(()=>adapter.destroy());
  return {adapter,context,replies,statuses,removed,applied,validated,originalListener,
    send:(value=snapshot(),sender=senderId,type='snapshot')=>originalListener({senderId:sender,data:{type,snapshot:value}}),
    setSenders:value=>{senders=value;},starts:()=>starts,stops:()=>stops};
}
function expectedAck(value,type='matumbo:presentation-applied'){
  return {namespace,to:senderId,data:{type,sessionId:value.sessionId,receiverId:value.receiverId,
    presenterId:value.presenterId,viewRevision:value.viewRevision,contentDigest:value.contentDigest}};
}

test('Cast receipt is directed to the actual sender only after exact application completes',async t=>{
  const gate=deferred(),f=fixture(t,{apply:()=>gate.promise}),value=snapshot();
  const pending=f.send(value);await until(()=>f.applied.length===1,'application');
  assert.equal(f.replies.length,0);assert.equal(f.statuses.some(s=>s.state==='world-applied'),false);
  gate.resolve(receipt(value));await pending;
  assert.deepEqual(f.replies,[expectedAck(value)]);
  assert.equal(f.statuses.filter(s=>s.state==='world-applied').length,1);
});

test('Cast serializes validation and application of queued revisions',async t=>{
  const first=deferred(),f=fixture(t,{apply:value=>value.viewRevision===1?first.promise:receipt(value)});
  const one=f.send(snapshot(1)),two=f.send(snapshot(2));
  await until(()=>f.applied.length>0,'first application');
  assert.deepEqual(f.validated.map(v=>v.viewRevision),[1]);
  assert.deepEqual(f.applied.map(v=>v.viewRevision),[1]);
  first.resolve(receipt(snapshot(1)));await Promise.all([one,two]);
  assert.deepEqual(f.replies,[expectedAck(snapshot(1)),expectedAck(snapshot(2))]);
});

test('a second authenticated sender cannot race initial validation to replace the pin',async t=>{
  const gate=deferred(),f=fixture(t,{validate:value=>value.viewRevision===1?gate.promise:value});
  f.setSenders([{id:senderId},{id:'sender:other'}]);
  const one=f.send(snapshot(1)),two=f.send(snapshot(2),'sender:other');
  await until(()=>f.validated.length>0,'validation');
  assert.deepEqual(f.validated.map(v=>v.viewRevision),[1]);
  gate.resolve(snapshot(1));await Promise.all([one,two]);
  assert.deepEqual(f.applied.map(v=>v.viewRevision),[1]);
  assert.deepEqual(f.replies,[expectedAck(snapshot(1))]);
  assert.equal(f.adapter.getSnapshot().senderId,senderId);
});

test('missing or mismatched renderer receipts return only a bound rejection',async t=>{
  for(const returned of [undefined,{applied:false,viewRevision:1,contentDigest:'digest:1'},
    {applied:true,viewRevision:2,contentDigest:'digest:1'},{applied:true,viewRevision:1,contentDigest:'wrong'}]){
    const f=fixture(t,{apply:()=>returned});await f.send();
    assert.deepEqual(f.replies,[expectedAck(snapshot(),'matumbo:presentation-rejected')]);
    assert.equal(f.statuses.some(s=>s.state==='world-applied'),false);
  }
});

test('application rejection does not poison the next queued valid revision',async t=>{
  const f=fixture(t,{apply:value=>{if(value.viewRevision===1)throw Error('canonical application failed');return receipt(value);}});
  await Promise.all([f.send(snapshot(1)),f.send(snapshot(2))]);
  assert.deepEqual(f.replies,[expectedAck(snapshot(1),'matumbo:presentation-rejected'),expectedAck(snapshot(2))]);
});

test('unknown sender or invalid session never applies or receives an application ACK',async t=>{
  const f=fixture(t);await f.send(snapshot(),'sender:unknown');
  await f.send({...snapshot(),sessionId:'',viewContext:{...snapshot().viewContext,sessionId:''}});
  await f.send({...snapshot(),receiverId:'other'});
  assert.equal(f.applied.length,0);assert.equal(f.replies.length,0);
  assert.equal(f.adapter.getSnapshot().sessionId,null);
});

test('destroy during validation skips application and every already queued message',async t=>{
  const gate=deferred(),f=fixture(t,{validate:()=>gate.promise});
  const one=f.send(snapshot(1)),two=f.send(snapshot(2));
  await until(()=>f.validated.length>0,'validation');f.adapter.destroy();
  gate.resolve(snapshot(1));await Promise.all([one,two]);
  assert.equal(f.applied.length,0);assert.equal(f.replies.length,0);
  assert.equal(f.adapter.getSnapshot().sessionId,null);
});

test('destroy during application suppresses late ACK and queued work',async t=>{
  const gate=deferred(),f=fixture(t,{apply:()=>gate.promise});
  const one=f.send(snapshot(1)),two=f.send(snapshot(2));
  await until(()=>f.applied.length>0,'application');f.adapter.destroy();const statusCount=f.statuses.length;
  gate.resolve(receipt(snapshot(1)));await Promise.all([one,two]);
  assert.deepEqual(f.applied.map(v=>v.viewRevision),[1]);
  assert.equal(f.replies.length,0);assert.equal(f.statuses.length,statusCount);
});

test('sender loss during validation prevents the application',async t=>{
  const gate=deferred(),f=fixture(t,{validate:()=>gate.promise});const pending=f.send();
  await until(()=>f.validated.length>0,'validation');f.setSenders([]);gate.resolve(snapshot());await pending;
  assert.equal(f.applied.length,0);assert.equal(f.replies.length,0);
});

test('sender loss during application never emits an ACK to the departed sender',async t=>{
  const gate=deferred(),f=fixture(t,{apply:()=>gate.promise});const pending=f.send();
  await until(()=>f.applied.length>0,'application');f.setSenders([]);gate.resolve(receipt(snapshot()));await pending;
  assert.equal(f.replies.length,0);assert.equal(f.statuses.some(s=>s.state==='world-applied'),false);
});

test('throwing status observers cannot turn an accepted receipt into a rejection',async t=>{
  const f=fixture(t,{onStatus:()=>{throw Error('observer failed');}});await f.send();
  assert.deepEqual(f.replies,[expectedAck(snapshot())]);
});

test('accepted-status observer disposal cannot send a later ACK or apply another queued view',async t=>{
  let f;
  f=fixture(t,{onStatus:status=>{if(status.state==='snapshot-accepted')f.adapter.destroy();}});
  await Promise.all([f.send(snapshot(1)),f.send(snapshot(2))]);
  assert.deepEqual(f.replies,[expectedAck(snapshot(1))]);
  assert.deepEqual(f.applied.map(value=>value.viewRevision),[1]);
  assert.equal(f.adapter.getSnapshot().closed,true);
  assert.equal(f.statuses.some(value=>value.state==='world-applied'),false);
});

test('destroy removes exactly the installed CAF listener and never restarts a closed receiver',async t=>{
  const f=fixture(t);f.adapter.destroy();f.adapter.destroy();f.adapter.start();
  assert.deepEqual(f.removed,[[namespace,f.originalListener]]);
  assert.equal(f.starts(),1);assert.equal(f.stops(),1);
  await f.send();assert.equal(f.applied.length,0);
});

function frameFixture(t){
  const origin='https://matumbo.example',root=new EventTarget();
  root.location={origin,href:origin+'/cast-receiver.html'};
  const messages=[],frame={hidden:true,style:{},contentWindow:{postMessage:value=>messages.push(value)}},fallback={hidden:false};
  const bridge=createObjectSpaceReceiverFrame({globalRoot:root,frame,fallback,receiverId});
  t.after(()=>bridge.destroy());
  const session={transport:'cast',receiverId,sessionId,presenterId,senderId,authenticated:true,readOnly:true};
  const deliver=(type,data={},envelope={})=>{const event=new Event('message');Object.assign(event,
    {source:frame.contentWindow,origin,data:{type,receiverId,sessionId,...data},...envelope});root.dispatchEvent(event);};
  return {bridge,session,frame,fallback,messages,deliver};
}

test('joined production frame waits for exact same-origin child receipt before Cast ACK and clear ACK',async t=>{
  const frame=frameFixture(t),f=fixture(t,{apply:value=>frame.bridge.presentAndWait(value,frame.session)});
  const first=f.send(snapshot(1));await until(()=>f.applied.length===1,'frame application');
  assert.equal(f.replies.length,0);
  frame.deliver('matumbo:receiver-world-ready');
  frame.deliver('matumbo:receiver-snapshot-applied',{revision:1,contentDigest:'wrong'});
  frame.deliver('matumbo:receiver-snapshot-applied',{revision:1,contentDigest:'digest:1'},{origin:'https://foreign.example'});
  await Promise.resolve();assert.equal(f.replies.length,0);
  frame.deliver('matumbo:receiver-snapshot-applied',{revision:1,contentDigest:'digest:1'});await first;
  assert.deepEqual(f.replies,[expectedAck(snapshot(1))]);assert.equal(frame.fallback.hidden,true);
  const clear={...snapshot(2),clearInterior:true},second=f.send(clear);
  await until(()=>f.applied.length===2,'clear application');
  assert.equal(f.replies.length,1);
  frame.deliver('matumbo:receiver-snapshot-applied',{revision:2,contentDigest:'digest:2'});await second;
  assert.deepEqual(f.replies,[expectedAck(snapshot(1)),expectedAck(clear)]);
});

test('joined production frame rejects unaccepted world application with the matching Cast identity',async t=>{
  const frame=frameFixture(t),f=fixture(t,{apply:value=>frame.bridge.presentAndWait(value,frame.session)});
  const pending=f.send();await until(()=>f.applied.length===1,'frame application');
  frame.deliver('matumbo:receiver-world-ready');
  frame.deliver('matumbo:receiver-snapshot-rejected',{revision:1,reason:'canonical application rejected'});await pending;
  assert.deepEqual(f.replies,[expectedAck(snapshot(),'matumbo:presentation-rejected')]);
  assert.equal(frame.fallback.hidden,false);
});

test('installed Cast entry awaits the real frame application receipt',async t=>{
  const origin='https://matumbo.example',root=new EventTarget(),messages=[],replies=[];
  root.location={origin,href:origin+'/cast-receiver.html'};
  const node=()=>({children:[],dataset:{},style:{},textContent:'',hidden:false,
    append(...items){this.children.push(...items);},replaceChildren(...items){this.children=[...items];}});
  const frame={...node(),contentWindow:{postMessage:message=>messages.push(message)}};
  const status=node(),title=node(),fallback=node();
  const nodes=new Map([['#status',status],['#title',title],['#fallback',fallback],['#full-world',frame]]);
  const document={querySelector:selector=>nodes.get(selector)??null,createElement:()=>node(),documentElement:{}};
  let listener=null;
  root.cast={framework:{CastReceiverContext:{getInstance:()=>({
    addCustomMessageListener(ns,fn){assert.equal(ns,namespace);listener=fn;},
    getSenders:()=>[{id:senderId}],start(){},stop(){},removeCustomMessageListener(){},
    sendCustomMessage(ns,to,data){replies.push({namespace:ns,to,data});},
  })}}};
  const oldWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'window',{value:root,configurable:true,writable:true});
  Object.defineProperty(globalThis,'document',{value:document,configurable:true,writable:true});
  t.after(()=>{root.dispatchEvent(new Event('beforeunload'));
    if(oldWindow)Object.defineProperty(globalThis,'window',oldWindow);else delete globalThis.window;
    if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else delete globalThis.document;});
  await import(new URL('../src/presentation/cast-receiver-entry.js?entry-test',import.meta.url));
  assert.equal(typeof listener,'function');
  const objectId='object:entry',projection=projectObjectInformation({id:objectId,identity:{objectId},label:'Entry object',revision:{aggregate:1},
    information:{content:[{id:'document:entry',kind:'document',label:'Source',value:{text:'canonical'},sourceRevision:1}]}});
  const region=projectObjectInformationRegion(projection,'object:information');
  const value=await createObjectSpacePresentationSnapshot({viewContext:{schema:'matumbo.view-context/v1',worldId:'world:entry',worldVersion:'v1',
    sessionId,receiverId,presenterId,viewRevision:5,cameraAuthority:presenterId,cameraMode:'presenter',selectedObjectId:objectId,
    camera:{position:{x:0,y:1,z:5},quaternion:{x:0,y:0,z:0,w:1},target:{x:0,y:0,z:0}}},
    objectSpace:projection.objectSpace,interior:{objectId,regionId:'object:information',content:region.content},
    objectIndex:{worldVersion:'v1',objectIds:[objectId]}});
  let settled=false;const pending=listener({senderId,data:{type:'snapshot',snapshot:value}}).then(result=>{settled=true;return result;});
  await until(()=>Boolean(frame.src),'entry frame start');
  assert.ok(fallback.children.length>0,'fallback content still renders');
  assert.equal(settled,false,'entry must await application, not merely schedule the frame');assert.equal(replies.length,0);
  const deliver=(type,data={})=>{const event=new Event('message');Object.assign(event,{source:frame.contentWindow,origin,data:{type,receiverId,sessionId,...data}});root.dispatchEvent(event);};
  deliver('matumbo:receiver-world-ready');
  assert.equal(messages.at(-1).snapshot.objectSpace.objectId,objectId);
  deliver('matumbo:receiver-snapshot-applied',{revision:value.viewRevision,contentDigest:value.contentDigest});await pending;
  assert.deepEqual(replies,[expectedAck(value)]);assert.equal(fallback.hidden,true);
});
