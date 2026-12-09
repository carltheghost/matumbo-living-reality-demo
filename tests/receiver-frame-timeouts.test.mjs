import test from "node:test";
import assert from "node:assert/strict";
import {createObjectSpaceReceiverFrame} from "../src/presentation/object-space-receiver-frame.js";
import {createPresentationApiSenderAdapter} from "../src/presentation/platform-endpoint-adapters.js";

// Only DOM/platform boundaries are fixtures. Frame scheduling, authenticated
// message checks, exact application receipts and sender deadlines are real.
const receiverId="presentation-projector",sessionId="fixture:receiver-session",presenterId="fixture:phone";
const origin="https://matumbo.example";
const snapshot=(revision=1)=>({receiverId,sessionId,presenterId,viewRevision:revision,contentDigest:"digest:"+revision,
  viewContext:{receiverId,sessionId,presenterId}});
const receiverSession={transport:"presentation",receiverId,sessionId,presenterId,
  connectionId:sessionId,authenticated:true,readOnly:true};
const flush=()=>Promise.resolve();
function observe(promise){
  const state={settled:false,value:null,error:null};
  state.done=promise.then(value=>{state.settled=true;state.value=value;},error=>{state.settled=true;state.error=error;});
  return state;
}
function frameFixture(t,options={}){
  t.mock.timers.enable({apis:["setTimeout"]});
  const target=new EventTarget();target.location={origin,href:origin+"/presentation-receiver.html"};
  const messages=[],frame={hidden:true,style:{},contentWindow:{postMessage(message){messages.push(message);}}};
  const fallback={hidden:false},statuses=[];
  const bridge=createObjectSpaceReceiverFrame({globalRoot:target,frame,fallback,receiverId,
    onStatus:status=>statuses.push(status),...options});
  t.after(()=>bridge.destroy());
  function deliver(type,values={},envelope={}){
    const event=new Event("message");
    Object.assign(event,{source:frame.contentWindow,origin,data:{type,receiverId,sessionId,...values},...envelope});
    target.dispatchEvent(event);
  }
  return {bridge,frame,fallback,messages,statuses,deliver,
    ready:()=>deliver("matumbo:receiver-world-ready"),
    ack:(revision=1)=>deliver("matumbo:receiver-snapshot-applied",{revision,contentDigest:"digest:"+revision})};
}

test("cold receiver boot longer than the measured 10.8 seconds retains a separate full application window",async t=>{
  const f=frameFixture(t),waiting=observe(f.bridge.presentAndWait(snapshot(),receiverSession));
  t.mock.timers.tick(10828);await flush();
  assert.equal(waiting.settled,false,"cold boot must not consume the 8-second application deadline");
  assert.equal(f.messages.filter(message=>message.type==="matumbo:receiver-snapshot").length,0);
  f.deliver("matumbo:receiver-world-ready",{sessionId:"wrong-session"});
  f.deliver("matumbo:receiver-world-ready",{},{origin:"https://other.example"});
  assert.equal(f.bridge.getSnapshot().worldReady,false);
  f.ready();
  t.mock.timers.tick(7999);await flush();assert.equal(waiting.settled,false);
  f.deliver("matumbo:receiver-snapshot-applied",{revision:1,contentDigest:"wrong-digest"});
  f.deliver("matumbo:receiver-snapshot-applied",{revision:1,contentDigest:"digest:1",sessionId:"wrong-session"});
  await flush();assert.equal(waiting.settled,false,"wrong-session or wrong-digest ACK cannot settle the request");
  f.ack();await waiting.done;
  assert.equal(waiting.error,null);
  assert.deepEqual(waiting.value,{applied:true,viewRevision:1,contentDigest:"digest:1"});
  assert.equal(f.bridge.getSnapshot().appliedRevision,1);
});

test("custom cold-readiness deadline stays bounded and unauthenticated readiness cannot extend it",async t=>{
  const f=frameFixture(t,{worldReadyTimeoutMs:40,applicationTimeoutMs:5});
  const waiting=observe(f.bridge.presentAndWait(snapshot(),receiverSession));
  t.mock.timers.tick(39);await flush();assert.equal(waiting.settled,false);
  f.deliver("matumbo:receiver-world-ready",{sessionId:"wrong-session"});
  t.mock.timers.tick(1);await waiting.done;
  assert.match(waiting.error?.message??"",/^OBJECT_SPACE_RECEIVER_WORLD_READY_TIMEOUT$/);
  assert.equal(f.bridge.getSnapshot().worldReady,false);
  assert.equal(f.messages.filter(message=>message.type==="matumbo:receiver-snapshot").length,0);
});

test("application timeout begins when the authenticated world becomes ready",async t=>{
  const f=frameFixture(t,{worldReadyTimeoutMs:100,applicationTimeoutMs:12});
  const waiting=observe(f.bridge.presentAndWait(snapshot(),receiverSession));
  t.mock.timers.tick(70);await flush();assert.equal(waiting.settled,false);
  f.ready();t.mock.timers.tick(11);await flush();assert.equal(waiting.settled,false);
  t.mock.timers.tick(1);await waiting.done;
  assert.match(waiting.error?.message??"",/^OBJECT_SPACE_RECEIVER_APPLICATION_TIMEOUT$/);
  assert.equal(f.bridge.getSnapshot().appliedRevision,null);
});

test("duplicate world-ready messages cannot restart the application deadline",async t=>{
  const f=frameFixture(t,{worldReadyTimeoutMs:100,applicationTimeoutMs:12});
  const waiting=observe(f.bridge.presentAndWait(snapshot(),receiverSession));
  f.ready();t.mock.timers.tick(7);f.ready();f.ready();
  t.mock.timers.tick(4);await flush();assert.equal(waiting.settled,false);
  t.mock.timers.tick(1);await waiting.done;
  assert.match(waiting.error?.message??"",/^OBJECT_SPACE_RECEIVER_APPLICATION_TIMEOUT$/);
});

test("receiver disposal cancels readiness and application waits and ignores late messages",async t=>{
  const f=frameFixture(t,{worldReadyTimeoutMs:20,applicationTimeoutMs:12});
  const cold=observe(f.bridge.presentAndWait(snapshot(),receiverSession));
  f.bridge.destroy();await cold.done;
  assert.match(cold.error?.message??"",/^OBJECT_SPACE_RECEIVER_FRAME_DISPOSED$/);
  const count=f.messages.length,statusCount=f.statuses.length;
  t.mock.timers.tick(100);f.ready();f.ack();await flush();
  assert.equal(f.messages.length,count);assert.equal(f.statuses.length,statusCount);
  assert.equal(f.bridge.getSnapshot().appliedRevision,null);

  // The second bridge uses the same fake clock and exercises Stop/disposal
  // after authenticated readiness has replaced the cold-start timer.
  const target=new EventTarget();target.location={origin,href:origin+"/presentation-receiver.html"};
  const frame={style:{},contentWindow:{postMessage(){}}};
  const applying=createObjectSpaceReceiverFrame({globalRoot:target,frame,fallback:{hidden:false},receiverId,
    worldReadyTimeoutMs:20,applicationTimeoutMs:12});
  t.after(()=>applying.destroy());
  const current=observe(applying.presentAndWait(snapshot(),receiverSession));
  const ready=new Event("message");Object.assign(ready,{source:frame.contentWindow,origin,
    data:{type:"matumbo:receiver-world-ready",receiverId,sessionId}});target.dispatchEvent(ready);
  applying.destroy();await current.done;
  assert.match(current.error?.message??"",/^OBJECT_SPACE_RECEIVER_FRAME_DISPOSED$/);
  t.mock.timers.tick(100);await flush();
  assert.equal(applying.getSnapshot().appliedRevision,null);
});

test("sender default ACK deadline covers 45-second boot plus 8-second application and retains short overrides",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  async function setup(options={}){
    const connection=new EventTarget();Object.assign(connection,{id:sessionId,state:"connected",send(){},terminate(){this.state="terminated";}});
    class PresentationRequest{start(){return Promise.resolve(connection);}}
    const sender=createPresentationApiSenderAdapter({url:origin+"/presentation-receiver.html",PresentationRequestRoot:PresentationRequest,...options});
    t.after(()=>sender.disconnect());await sender.connect();
    return {sender,waiting:observe(sender.publishSnapshot(await sender.bindSnapshot(snapshot())))};
  }
  const full=await setup();t.mock.timers.tick(53000);await flush();
  assert.equal(full.waiting.settled,false,"sender must cover both bounded receiver phases");
  t.mock.timers.tick(6999);await flush();assert.equal(full.waiting.settled,false);
  t.mock.timers.tick(1);await full.waiting.done;
  assert.match(full.waiting.error?.message??"",/^PRESENTATION_ACKNOWLEDGEMENT_TIMEOUT$/);
  const short=await setup({acknowledgementTimeoutMs:25});
  t.mock.timers.tick(25);await short.waiting.done;
  assert.match(short.waiting.error?.message??"",/^PRESENTATION_ACKNOWLEDGEMENT_TIMEOUT$/);
});
