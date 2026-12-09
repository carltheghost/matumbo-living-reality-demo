import test from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleCastSenderAdapter } from '../src/presentation/platform-endpoint-adapters.js';
const NS = 'urn:x-cast:com.matumbo.objectspace.v1';
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function deadline(promise) { let timer; return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('CAST_DELIVERY_CANCEL_NOT_OBSERVED')),100);})]).finally(()=>clearTimeout(timer)); }
const states = Object.fromEntries(['NO_SESSION','SESSION_STARTING','SESSION_STARTED','SESSION_START_FAILED','SESSION_ENDING','SESSION_ENDED','SESSION_RESUMED'].map(x=>[x,x]));

function fixture(t, { existing = true, picker = null, onStatus = () => {}, acknowledgementTimeoutMs = 200 } = {}) {
  const events = new Set(), sessions = [], reports = [];
  let current = null, requests = 0, adapter;
  function makeSession(id) {
    const listeners = new Set();
    const session = { id, state:states.SESSION_STARTED, sent:[], endCalls:0, failClose:false, holdClose:false, sendResult:null,
      getSessionId:()=>id,getSessionState:()=>session.state,
      addMessageListener(channel,listener){assert.equal(channel,NS);listeners.add(listener);},
      removeMessageListener(channel,listener){assert.equal(channel,NS);listeners.delete(listener);},
      sendMessage(channel,payload){assert.equal(channel,NS);session.sent.push(payload);return session.sendResult??Promise.resolve();},
      endSession(){session.endCalls++;if(session.failClose)throw Error('fixture close failed');if(session.holdClose){session.state=states.SESSION_ENDING;emit();return;}
        session.state=states.SESSION_ENDED;if(current===session)current=null;emit();},
      receive(data,channel=NS){for(const listener of [...listeners])listener(channel,typeof data==='string'?data:JSON.stringify(data));},
      listeners,
    };
    sessions.push(session);return session;
  }
  function emit(){for(const listener of [...events])listener({session:current,sessionState:current?.state??states.NO_SESSION});}
  const first=makeSession('fixture:cast-session-1');if(existing)current=first;
  const context={setOptions(){},getCurrentSession:()=>current,getSessionState:()=>current?.state??states.NO_SESSION,
    addEventListener(type,fn){assert.equal(type,'SESSION_STATE_CHANGED');events.add(fn);},
    removeEventListener(type,fn){assert.equal(type,'SESSION_STATE_CHANGED');events.delete(fn);},
    requestSession(){requests++;return (picker?.promise??Promise.resolve()).then(()=>{current=first;emit();context.afterRequest?.();});},
    endCurrentSession(){return current?.endSession();},
  };
  adapter=createGoogleCastSenderAdapter({applicationId:'fixture-registered-app-id',acknowledgementTimeoutMs,connectTimeoutMs:100,disconnectTimeoutMs:25,
    castRoot:{framework:{CastContext:{getInstance:()=>context},CastContextEventType:{SESSION_STATE_CHANGED:'SESSION_STATE_CHANGED'},SessionState:states}},
    onStatus:status=>{reports.push(status);onStatus(status,adapter);}});
  t.after(async()=>{for(const session of sessions){session.failClose=false;session.holdClose=false;}picker?.resolve();await adapter.disconnect().catch(()=>{});await tick();});
  const base={sessionId:'phone-session',receiverId:'phone',presenterId:'fixture:presenter',viewRevision:7,contentDigest:'a'.repeat(64),
    viewContext:{sessionId:'phone-session',receiverId:'phone',presenterId:'fixture:presenter'}};
  const ack=(snapshot,extra={})=>({type:'matumbo:presentation-applied',sessionId:snapshot.sessionId,receiverId:snapshot.receiverId,
    presenterId:snapshot.presenterId,viewRevision:snapshot.viewRevision,contentDigest:snapshot.contentDigest,...extra});
  return {adapter,first,base,ack,reports,events,makeSession,emit,context,requests:()=>requests,current:()=>current,
    setCurrent(value,{notify=true}={}){current=value;if(notify)emit();}};
}
function observe(promise){const state={settled:false,resolved:false,error:null};promise.then(()=>{state.settled=true;state.resolved=true;},error=>{state.settled=true;state.error=error;});return state;}
async function bound(f){await f.adapter.connect();return f.adapter.bindSnapshot(f.base);}

test('Cast send success alone stays pending until exact applied receipt',async t=>{
  const f=fixture(t),snapshot=await bound(f),promise=f.adapter.publishSnapshot(snapshot),state=observe(promise);
  await tick();assert.equal(f.first.sent.length,1);assert.equal(state.settled,false);
  assert.equal(f.adapter.getSnapshot().worldSynced,false);assert.equal(f.adapter.getSnapshot().phase,'synchronizing');
  f.first.receive(f.ack(snapshot));const receipt=await promise;
  assert.equal(receipt.applied,true);assert.equal(receipt.viewRevision,7);assert.equal(receipt.contentDigest,snapshot.contentDigest);
  assert.equal(f.adapter.getSnapshot().worldSynced,true);
});
test('wrong receipt identity, namespace and malformed data cannot complete the waiting revision',async t=>{
  const f=fixture(t),snapshot=await bound(f),promise=f.adapter.publishSnapshot(snapshot),state=observe(promise);
  for(const changed of [{sessionId:'other'},{receiverId:'other'},{presenterId:'other'},{viewRevision:8},{contentDigest:'b'.repeat(64)}]){
    f.first.receive(f.ack(snapshot,changed));await tick();assert.equal(state.settled,false);
  }
  f.first.receive(f.ack(snapshot),'urn:x-cast:wrong');f.first.receive('{');f.first.receive('x'.repeat(4097));
  await tick();assert.equal(state.settled,false);f.first.receive(f.ack(snapshot));await promise;
});
test('matched receiver application rejection rejects delivery and remains unsynchronized',async t=>{
  const f=fixture(t),snapshot=await bound(f),promise=f.adapter.publishSnapshot(snapshot);observe(promise);
  f.first.receive(f.ack(snapshot,{type:'matumbo:presentation-rejected'}));
  await assert.rejects(promise,/APPLICATION_REJECTED/);assert.equal(f.adapter.getSnapshot().worldSynced,false);
});
test('missing receipt has a bounded failure instead of delivered success',async t=>{
  const f=fixture(t,{acknowledgementTimeoutMs:20}),snapshot=await bound(f);
  await assert.rejects(f.adapter.publishSnapshot(snapshot),/ACKNOWLEDGEMENT_TIMEOUT/);
  assert.equal(f.adapter.getSnapshot().worldSynced,false);assert.equal(f.adapter.getSnapshot().pending,false);
});
test('disconnect rejects pending delivery, detaches listeners and clears synchronization',async t=>{
  const f=fixture(t),snapshot=await bound(f),promise=f.adapter.publishSnapshot(snapshot);observe(promise);
  await f.adapter.disconnect();await assert.rejects(promise,/DISCONNECTED/);
  assert.equal(f.adapter.getSnapshot().connected,false);assert.equal(f.adapter.getSnapshot().worldSynced,false);
  assert.equal(f.first.listeners.size,0);assert.equal(f.events.size,0);
});
test('actual SDK session end rejects pending delivery and updates control subscribers',async t=>{
  const f=fixture(t),snapshot=await bound(f),promise=f.adapter.publishSnapshot(snapshot);observe(promise);
  f.first.state=states.SESSION_ENDED;f.setCurrent(null);
  await assert.rejects(promise,/DISCONNECTED/);assert.equal(f.adapter.getSnapshot().connected,false);
  const status=f.reports.at(-1);assert.equal(status.connected,false);assert.equal(status.worldSynced,false);assert.equal(status.state,'disconnected');
});
test('old listener and late send failure cannot complete or reject a new session',async t=>{
  const f=fixture(t),snapshot=await bound(f),sendGate=deferred();f.first.sendResult=sendGate.promise;
  const old=f.adapter.publishSnapshot(snapshot);observe(old);const stale=[...f.first.listeners][0];
  await f.adapter.disconnect();await assert.rejects(deadline(old),/DISCONNECTED/);
  const next=f.makeSession('fixture:cast-session-2');f.setCurrent(next);await f.adapter.connect();
  const update=await f.adapter.bindSnapshot({...f.base,viewRevision:8}),fresh=f.adapter.publishUpdate(update),state=observe(fresh);
  stale?.(NS,JSON.stringify(f.ack(snapshot)));sendGate.reject(Error('old send failure'));await tick();
  assert.equal(state.settled,false);next.receive(f.ack(update));assert.equal((await fresh).viewRevision,8);
});
test('synchronous Stop from synchronizing status cannot send after cancellation',async t=>{
  let stopping=null;const f=fixture(t,{onStatus:(status,adapter)=>{if(status.state==='synchronizing')stopping=adapter.disconnect();}});
  const snapshot=await bound(f),promise=f.adapter.publishSnapshot(snapshot);observe(promise);
  await assert.rejects(promise,/DISCONNECTED/);await stopping;
  assert.equal(f.first.sent.length,0);assert.equal(f.adapter.getSnapshot().connected,false);
});
test('synchronous Stop from connected status cannot return an active connection',async t=>{
  let stopping=null;const f=fixture(t,{onStatus:(status,adapter)=>{if(status.state==='connected')stopping=adapter.disconnect();}});
  await assert.rejects(f.adapter.connect(),/DISCONNECTED/);await stopping;
  assert.equal(f.adapter.getSnapshot().connected,false);assert.equal(f.first.endCalls,1);
});
test('late chooser after Stop closes its result and never reactivates',async t=>{
  const picker=deferred(),f=fixture(t,{existing:false,picker});
  const connecting=f.adapter.connect();observe(connecting);await f.adapter.disconnect();
  picker.resolve();await assert.rejects(connecting,/CANCELED/);
  assert.equal(f.first.endCalls,1);assert.equal(f.adapter.getSnapshot().connected,false);assert.equal(f.adapter.getSnapshot().pending,false);
});
test('failed late cleanup keeps Stop retry available and forbids another chooser',async t=>{
  const picker=deferred(),f=fixture(t,{existing:false,picker});f.first.failClose=true;
  const connecting=f.adapter.connect();observe(connecting);await f.adapter.disconnect();picker.resolve();
  await assert.rejects(connecting,/CANCELED/);assert.equal(f.adapter.getSnapshot().stopUnconfirmed,true);
  await assert.rejects(f.adapter.connect(),/STOP_UNCONFIRMED/);assert.equal(f.requests(),1);
  f.first.failClose=false;await f.adapter.disconnect();assert.equal(f.adapter.getSnapshot().stopUnconfirmed,false);
});
test('cleanup does not end a different externally current session',async t=>{
  const f=fixture(t);await f.adapter.connect();const external=f.makeSession('fixture:external-session');
  f.setCurrent(external,{notify:false});await f.adapter.disconnect();
  assert.equal(external.endCalls,0);assert.equal(f.current(),external);assert.equal(f.adapter.getSnapshot().connected,false);
});
test('Stop during SDK starting state ends the captured pending target',async t=>{
  const f=fixture(t);f.first.state=states.SESSION_STARTING;
  const connecting=f.adapter.connect();observe(connecting);await tick();await f.adapter.disconnect();
  await assert.rejects(connecting,/CANCELED/);assert.equal(f.first.endCalls,1);assert.equal(f.current(),null);
});
test('unconfirmed SDK stop retains target until an explicit successful retry',async t=>{
  const f=fixture(t);await f.adapter.connect();f.first.holdClose=true;
  await assert.rejects(f.adapter.disconnect(),/STOP_UNCONFIRMED/);assert.equal(f.adapter.getSnapshot().stopUnconfirmed,true);
  await assert.rejects(f.adapter.connect(),/STOP_UNCONFIRMED/);f.first.holdClose=false;
  await f.adapter.disconnect();assert.equal(f.adapter.getSnapshot().stopUnconfirmed,false);assert.equal(f.first.endCalls,2);
});
test('binding never opens a chooser and malformed snapshot identity never sends',async t=>{
  const f=fixture(t,{existing:false});await assert.rejects(f.adapter.bindSnapshot(f.base),/DISCONNECTED/);assert.equal(f.requests(),0);
  const snapshot=await bound(f);
  await assert.rejects(f.adapter.publishSnapshot({...snapshot,sessionId:'wrong'}),/BINDING_MISMATCH/);
  await assert.rejects(f.adapter.publishSnapshot({...snapshot,contentDigest:''}),/IDENTITY_REQUIRED/);assert.equal(f.first.sent.length,0);
});
test('only one unapplied update is pending and every subscriber sees a full status',async t=>{
  const f=fixture(t),statuses=[],unsubscribe=f.adapter.subscribeStatus(status=>statuses.push(status));
  const snapshot=await bound(f),promise=f.adapter.publishSnapshot(snapshot);observe(promise);
  await assert.rejects(f.adapter.publishUpdate({...snapshot,viewRevision:8}),/UPDATE_PENDING/);
  f.first.receive(f.ack(snapshot));await promise;unsubscribe();
  for(const status of statuses)for(const key of ['connected','worldSynced','pending','phase','stopUnconfirmed'])assert.ok(key in status,key);
});

test('canceled picker cleanup uses the observed session rather than a later externally current session',async t=>{
  const picker=deferred(),f=fixture(t,{existing:false,picker}),external=f.makeSession('fixture:external-after-picker');
  f.context.afterRequest=()=>f.setCurrent(external);
  const connecting=f.adapter.connect();observe(connecting);await f.adapter.disconnect();picker.resolve();
  await assert.rejects(connecting,/CANCELED|REPLACED/);
  assert.equal(external.endCalls,0,'later externally current session must not be ended');
  assert.equal(f.current(),external);assert.equal(f.adapter.getSnapshot().connected,false);
});

test('an unobserved canceled picker session remains unconfirmed without ending an unrelated current session',async t=>{
  const picker=deferred(),f=fixture(t,{existing:false,picker}),external=f.makeSession('fixture:unobserved-external');
  f.context.requestSession=()=>picker.promise.then(()=>f.setCurrent(external,{notify:false}));
  const connecting=f.adapter.connect();observe(connecting);await f.adapter.disconnect();picker.resolve();
  await assert.rejects(connecting,/CANCELED/);assert.equal(external.endCalls,0);assert.equal(f.adapter.getSnapshot().stopUnconfirmed,true);
  await assert.rejects(f.adapter.disconnect(),/STOP_UNCONFIRMED/);assert.equal(external.endCalls,0);
  f.setCurrent(null);await f.adapter.disconnect();assert.equal(f.adapter.getSnapshot().stopUnconfirmed,false);
});

test('SDK session replacement while starting cannot bind or close the replacement',async t=>{
  const f=fixture(t);f.first.state=states.SESSION_STARTING;
  const connecting=f.adapter.connect();observe(connecting);await tick();
  const external=f.makeSession('fixture:replacement-while-starting');f.setCurrent(external);
  await assert.rejects(connecting,/REPLACED/);assert.equal(external.endCalls,0);assert.equal(f.current(),external);
  assert.equal(f.adapter.getSnapshot().connected,false);
});
