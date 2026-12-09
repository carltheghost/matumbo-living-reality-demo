import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createWorldMovement } from "../src/render/world-movement.js";
import * as THREE from "../vendor/three-r179.1/build/three.module.js";
import {
  createObjectSpacePresentationSnapshot,
  validateObjectSpacePresentationSnapshot,
} from "../src/presentation/object-space-presentation.js";
import { createObjectSpaceReceiverFrame } from "../src/presentation/object-space-receiver-frame.js";
import { installObjectSpaceWorldReceiver } from '../src/presentation/object-space-world-receiver.js';
import { createGoogleCastReceiverAdapter } from '../src/presentation/platform-endpoint-adapters.js';
import { projectObjectInformation, projectObjectInformationRegion } from "../src/render/object-space-information.js";

// Exercise the actual vendor controls without requiring a DOM or browser.
const orbitControlsSource = await readFile(new URL("../vendor/three-r179.1/examples/jsm/controls/OrbitControls.js", import.meta.url), "utf8");
const vendorThreeUrl = new URL("../vendor/three-r179.1/build/three.module.js", import.meta.url).href;
const { OrbitControls } = await import("data:text/javascript;base64," + Buffer.from(
  orbitControlsSource.replace("from 'three'", `from '${vendorThreeUrl}'`),
).toString("base64"));

// Production Cast receiver, frame bridge, installed child receiver, canonical
// snapshot builder/validator and Three.js types. CAF transport, DOM and the
// local runtime are explicit fixtures; this is not physical phone/TV proof.
const origin = "https://matumbo.example";
const receiverId = "cast-receiver";
const senderId = "cast:phone";
const sessionId = "cast:test-session";
const presenterId = "phone:owner";
const worldId = "world:projection-test";
const worldVersion = "projection-test-v1";
const objectId = "object:token";
const neighborId = "object:pinned-neighbor";

function eventOwner() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      const values = listeners.get(type) ?? new Set();
      values.add(listener); listeners.set(type, values);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    emit(type, event) { for (const listener of [...(listeners.get(type) ?? [])]) listener(event); },
  };
}

async function waitFor(predicate, label) {
  const deadline = Date.now() + 1000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("Fixture timeout: " + label);
    await new Promise(resolve => setTimeout(resolve, 2));
  }
}

function recordsFixture() {
  return [objectId, neighborId].map(id => ({
    id, identity: { objectId: id, parentObjectId: null }, label: id,
    revision: { aggregate: 3 },
    information: { content: [{ id: "document:" + id, kind: "document", label: "Source",
      value: { text: "Local canonical content" }, sourceRevision: 3 }] },
  }));
}

function view(revision = 12, selected = objectId) {
  return { schema: "matumbo.view-context/v1", worldId, worldVersion,
    sessionId: "phone-local-session", presenterId, receiverId: "phone",
    cameraAuthority: presenterId, cameraMode: "presenter", viewRevision: revision,
    camera: { position: { x: 0, y: 1, z: 5 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, target: { x: 0, y: 0, z: 0 } },
    selectedObjectId: selected };
}

async function snapshotFixture(revision = 12, { clear = false } = {}) {
  const records = recordsFixture();
  const projection = projectObjectInformation(records[0], { children: [] });
  const region = projectObjectInformationRegion(projection, "object:information");
  return createObjectSpacePresentationSnapshot({
    viewContext: view(revision, clear ? null : objectId),
    objectSpace: clear ? null : projection.objectSpace,
    interior: clear ? null : { objectId, regionId: "object:information", content: region.content },
    clearInterior: clear,
    objectIndex: { worldVersion, objectIds: records.map(record => record.id) },
  });
}

function runtimeFixture() {
  const path = [], listeners = new Map();
  let regionId = "information", revision = 10, selected = null;
  const movement = {
    isInsideObject: false, interiorObjectId: null,
    getSnapshot: () => ({ worldId, worldVersion, viewRevision: revision, viewContext: view(revision, selected) }),
    getLivePose: () => ({ camera: view().camera, selectedObjectId: selected, viewRevision: revision }),
    setSelectedObjectId(id, options = {}) {
      selected = id;
      if (options.publishChange !== false) { revision++; movement.emit("view"); }
    },
    syncFromRenderer() { return true; },
    subscribe(type, callback) {
      const values = listeners.get(type) ?? new Set(); values.add(callback); listeners.set(type, values);
      return () => values.delete(callback);
    },
    emit(type) { for (const callback of [...(listeners.get(type) ?? [])]) callback({ type }); },
  };
  const runtime = {
    async enterInside(id, region = null) { path.push(id); regionId = region ?? "information"; movement.isInsideObject = true; movement.interiorObjectId = id; revision++; return true; },
    async enterNested(id) { return this.enterInside(id); },
    async exitInside() { path.pop(); movement.isInsideObject = path.length > 0; movement.interiorObjectId = path.at(-1) ?? null; revision++; movement.emit(path.length ? "nested-interior-exited" : "interior-exited"); return true; },
    selectRegion(region) { regionId = region; return true; },
    getInsideSnapshot: () => ({ depth: path.length, objectPath: path.map(id => ({ objectId: id })),
      current: path.length ? { currentRegionId: regionId, region: { id: regionId, content: [] }, navigation: { currentNodeId: regionId } } : null }),
  };
  return { runtime, movement, path };
}

async function pairedCastWorld(t) {
  const local=runtimeFixture(),records=recordsFixture(),worldMessages=[],castReplies=[],frameStatuses=[];
  const parent={...eventOwner(),location:{origin,href:origin+'/cast-receiver.html'}};
  const session={transport:'cast',receiverId,sessionId,presenterId,senderId,authenticated:true,readOnly:true};
  const child={...eventOwner(),location:{origin},document:eventOwner(),__MATUMBO_RECEIVER_SESSION__:session,
    __TUMBO_OBJECT_SPACE__:local.runtime,__TUMBO_WORLD_MOVEMENT__:local.movement,
    __TUMBO_WORLD_CAMERA__:{position:new THREE.Vector3(),quaternion:new THREE.Quaternion(),updateMatrixWorld(){}},
    __TUMBO_WORLD_CONTROLS__:{target:new THREE.Vector3(),update(){}},
    __TUMBO_WORLD_RENDERER__:{isWebGLRenderer:true,domElement:{...eventOwner(),tagName:'CANVAS'}},
    __TUMBO_WORLD__:new THREE.Scene(),__TUMBO_CANONICAL_OBJECT_RECORDS__:records,
  };
  const frame={hidden:false,style:{},src:'',contentWindow:{postMessage(message,targetOrigin){
    assert.equal(targetOrigin,origin);queueMicrotask(()=>child.emit('message',{source:child.parent,origin,data:message}));
  }}};
  child.parent={postMessage(message,targetOrigin){assert.equal(targetOrigin,origin);worldMessages.push(message);
    queueMicrotask(()=>parent.emit('message',{source:frame.contentWindow,origin,data:message}));}};
  const fallback={hidden:false},bridge=createObjectSpaceReceiverFrame({globalRoot:parent,frame,fallback,receiverId,
    onStatus:status=>frameStatuses.push(status)});
  let listener=null,worldReceiver=null;
  class TransformControls{constructor(){this.helper=new THREE.Group();}getHelper(){return this.helper;}
    addEventListener(){}removeEventListener(){}attach(){}detach(){}dispose(){}}
  const context={addCustomMessageListener(ns,fn){listener=fn;},removeCustomMessageListener(){},
    getSenders:()=>[{id:senderId}],start(){},stop(){},sendCustomMessage(ns,to,message){castReplies.push({to,message});}};
  const receiver=createGoogleCastReceiverAdapter({receiverContext:context,
    validateSnapshot:(snapshot,transport)=>validateObjectSpacePresentationSnapshot(snapshot,{
      objectIndex:{worldVersion,objectIds:records.map(record=>record.id)},expectedSessionId:transport.sessionId,expectedReceiverId:receiverId}),
    onSnapshot(snapshot){const pending=bridge.presentAndWait(snapshot,session);
      if(!worldReceiver)worldReceiver=installObjectSpaceWorldReceiver({globalRoot:child,THREE,TransformControlsClass:TransformControls});
      return pending;}});
  receiver.start();t.after(()=>{receiver.destroy();worldReceiver?.destroy();bridge.destroy();});
  const bound=async(revision=12,options={})=>{const value=await snapshotFixture(revision,options);return {...value,receiverId,sessionId,
    viewContext:{...value.viewContext,receiverId,sessionId}};};
  return {send:snapshot=>listener({senderId,data:{type:'snapshot',snapshot}}),bound,worldMessages,castReplies,frameStatuses,
    local,child,session,frame,fallback,receiver,bridge,
    restartWorld(){worldReceiver.destroy();worldReceiver=installObjectSpaceWorldReceiver({globalRoot:child,THREE,TransformControlsClass:TransformControls});},
    get worldReceiver(){return worldReceiver;}};
}

test('same Cast snapshot can recover a lost outer ACK without a second world application',async t=>{
  const f=await pairedCastWorld(t),value=await f.bound();
  await f.send(value);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-applied');
  assert.deepEqual(f.local.path,[objectId]);
  const revisionAfterApply=f.local.movement.getSnapshot().viewRevision;
  // The first outer Cast ACK is discarded by the fixture. Sync resends the
  // publisher's identical session/revision/digest envelope to this receiver.
  await f.send(value);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-applied');
  assert.equal(f.local.movement.getSnapshot().viewRevision,revisionAfterApply,'receipt replay must not apply the world again');
  assert.equal(f.fallback.hidden,true);
});

test('same revision and digest with a changed camera is rejected without rollback',async t=>{
  const f=await pairedCastWorld(t),value=await f.bound();await f.send(value);
  const before=f.local.movement.getSnapshot().viewRevision,cameraBefore=f.child.__TUMBO_WORLD_CAMERA__.position.toArray();
  const changed={...value,viewContext:{...value.viewContext,camera:{...value.viewContext.camera,
    position:{...value.viewContext.camera.position,x:8}}}};
  assert.equal(changed.contentDigest,value.contentDigest);
  await f.send(changed);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-rejected');
  assert.equal(f.worldMessages.at(-1).reason,'OBJECT_SPACE_PRESENTATION_STALE_OR_INVALID_REVISION');
  assert.equal(f.local.movement.getSnapshot().viewRevision,before);
  assert.deepEqual(f.child.__TUMBO_WORLD_CAMERA__.position.toArray(),cameraBefore);
});

test('conflicting digest or complete envelope cannot borrow the cached child receipt',async t=>{
  const f=await pairedCastWorld(t),value=await f.bound();await f.send(value);
  const before=f.local.movement.getSnapshot().viewRevision;
  for(const changed of [{...value,contentDigest:'wrong-digest'},{...value,readOnly:false},
    {...value,viewContext:{...value.viewContext,cameraMode:'independent'}}]){
    f.child.emit('message',{source:f.child.parent,origin,data:{type:'matumbo:receiver-snapshot',
      receiverId,sessionId,session:f.session,snapshot:changed}});
    assert.equal(f.worldMessages.at(-1).type,'matumbo:receiver-snapshot-rejected');
    assert.equal(f.worldMessages.at(-1).reason,'OBJECT_SPACE_PRESENTATION_STALE_OR_INVALID_REVISION');
  }
  assert.equal(f.local.movement.getSnapshot().viewRevision,before);
});

test('older previously applied revisions cannot replay after a newer view',async t=>{
  const f=await pairedCastWorld(t),old=await f.bound(12),current=await f.bound(13);
  await f.send(old);await f.send(current);const before=f.local.movement.getSnapshot().viewRevision;
  await f.send(old);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-rejected');
  assert.equal(f.local.movement.getSnapshot().viewRevision,before);
  assert.equal(f.worldReceiver.getSnapshot().appliedRevision,13);
});

test('same clear envelope replays its receipt without another local mutation',async t=>{
  const f=await pairedCastWorld(t);await f.send(await f.bound(12));
  const clear=await f.bound(13,{clear:true});await f.send(clear);
  assert.deepEqual(f.local.path,[]);const before=f.local.movement.getSnapshot().viewRevision;
  await f.send(clear);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-applied');
  assert.equal(f.local.movement.getSnapshot().viewRevision,before);
  assert.deepEqual(f.local.path,[]);
});

test('a changed receiver-local selection or camera prevents stale receipt replay',async t=>{
  for(const change of [f=>f.local.movement.setSelectedObjectId(neighborId),f=>{f.child.__TUMBO_WORLD_CAMERA__.position.x+=1;}]){
    const f=await pairedCastWorld(t),value=await f.bound();await f.send(value);change(f);
    const before=f.local.movement.getSnapshot().viewRevision,cameraBefore=f.child.__TUMBO_WORLD_CAMERA__.position.toArray();
    await f.send(value);
    assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-rejected');
    assert.equal(f.local.movement.getSnapshot().viewRevision,before);
    assert.deepEqual(f.child.__TUMBO_WORLD_CAMERA__.position.toArray(),cameraBefore);
  }
});

test('receipt replay still requires the original parent source, origin and complete inner session',async t=>{
  const f=await pairedCastWorld(t),value=await f.bound();await f.send(value);
  const data={type:'matumbo:receiver-snapshot',receiverId,sessionId,session:f.session,snapshot:value};
  const count=f.worldMessages.length;
  f.child.emit('message',{source:{},origin,data});
  f.child.emit('message',{source:f.child.parent,origin:'https://other.example',data});
  assert.equal(f.worldMessages.length,count,'untrusted source or origin gets no response');
  f.child.emit('message',{source:f.child.parent,origin,data:{...data,session:{...f.session,senderId:'different-sender'}}});
  assert.equal(f.worldMessages.at(-1).type,'matumbo:receiver-snapshot-rejected');
  assert.equal(f.worldMessages.at(-1).reason,'OBJECT_SPACE_PRESENTATION_STALE_OR_INVALID_REVISION');
});

test('failed application never creates a replayable receipt',async t=>{
  const f=await pairedCastWorld(t);await f.send(await f.bound(12));
  const original=f.local.movement.syncFromRenderer;
  f.local.movement.syncFromRenderer=()=>{throw Error('test application failure');};
  const next=await f.bound(13);await f.send(next);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-rejected');
  f.local.movement.syncFromRenderer=original;
  await f.send(next);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-rejected');
  assert.equal(f.worldReceiver.getSnapshot().appliedRevision,12);
});

test('disposed child cannot replay and a fresh child instance must apply again',async t=>{
  const f=await pairedCastWorld(t),value=await f.bound();await f.send(value);
  const count=f.worldMessages.length;f.worldReceiver.destroy();
  f.child.emit('message',{source:f.child.parent,origin,data:{type:'matumbo:receiver-snapshot',receiverId,sessionId,session:f.session,snapshot:value}});
  assert.equal(f.worldMessages.length,count);
  f.restartWorld();await waitFor(()=>f.worldReceiver.getSnapshot().worldReady,'fresh child ready');
  assert.equal(f.worldReceiver.getSnapshot().appliedRevision,-1);
  const before=f.local.movement.getSnapshot().viewRevision;
  await f.send(value);
  assert.equal(f.castReplies.at(-1).message.type,'matumbo:presentation-applied');
  assert.ok(f.local.movement.getSnapshot().viewRevision>before,'fresh instance must apply, not borrow old receipt');
});


function cameraPose(camera, controls) {
  const vector = value => ({ x: value.x, y: value.y, z: value.z });
  return { position: vector(camera.position),
    quaternion: { ...vector(camera.quaternion), w: camera.quaternion.w }, target: vector(controls.target) };
}

async function realControlsFixture(t) {
  const f = await pairedCastWorld(t);
  const camera = new THREE.PerspectiveCamera(52, 390 / 844, 0.1, 220);
  camera.position.set(0, 10, 30);
  const controls = new OrbitControls(camera, null);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  f.child.__TUMBO_WORLD_CAMERA__ = camera;
  f.child.__TUMBO_WORLD_CONTROLS__ = controls;
  const value = await f.bound(), authoredCamera = new THREE.PerspectiveCamera();
  authoredCamera.position.set(0.2, 0.07, -7.2);
  authoredCamera.lookAt(new THREE.Vector3());
  const snapshot = { ...value, viewContext: { ...value.viewContext,
    camera: cameraPose(authoredCamera, { target: new THREE.Vector3() }) } };
  return { ...f, camera, controls, snapshot };
}

test('real OrbitControls idle arithmetic preserves the exact applied snapshot receipt', async t => {
  const f = await realControlsFixture(t);
  await f.send(f.snapshot);
  assert.equal(f.castReplies.at(-1).message.type, 'matumbo:presentation-applied');
  const before = cameraPose(f.camera, f.controls), revision = f.local.movement.getSnapshot().viewRevision;
  f.controls.update();
  const after = cameraPose(f.camera, f.controls);
  assert.notDeepEqual(after, before, 'actual controls must reproduce the floating-point drift');
  assert.ok(Math.hypot(after.position.x - before.position.x, after.position.y - before.position.y,
    after.position.z - before.position.z) < 1e-12, 'fixture isolates idle arithmetic, not camera input');
  await f.send(f.snapshot);
  assert.equal(f.castReplies.at(-1).message.type, 'matumbo:presentation-applied');
  assert.equal(f.local.movement.getSnapshot().viewRevision, revision, 'retry must not apply again');
  assert.deepEqual(cameraPose(f.camera, f.controls), after, 'receipt replay must leave the current camera untouched');
});

test('real OrbitControls camera displacement of 1e-8 cannot reuse an old receipt', async t => {
  const f = await realControlsFixture(t);
  await f.send(f.snapshot);
  f.camera.position.x += 1e-8;
  f.controls.update();
  const after = cameraPose(f.camera, f.controls), revision = f.local.movement.getSnapshot().viewRevision;
  await f.send(f.snapshot);
  assert.equal(f.castReplies.at(-1).message.type, 'matumbo:presentation-rejected');
  assert.equal(f.local.movement.getSnapshot().viewRevision, revision);
  assert.deepEqual(cameraPose(f.camera, f.controls), after, 'rejected retry cannot roll the camera back');
});

test('nonfinite receiver camera components cannot replay a receipt', async t => {
  for (const [part, axis, value] of [['position', 'x', Infinity], ['quaternion', 'w', NaN], ['target', 'z', -Infinity]]) {
    const f = await pairedCastWorld(t), snapshot = await f.bound();
    await f.send(snapshot);
    const camera = f.child.__TUMBO_WORLD_CAMERA__, controls = f.child.__TUMBO_WORLD_CONTROLS__;
    const component = part === 'target' ? controls.target : camera[part];
    component[axis] = value;
    await f.send(snapshot);
    assert.equal(f.castReplies.at(-1).message.type, 'matumbo:presentation-rejected');
    assert.ok(Object.is(component[axis], value), 'rejected retry must not reapply the saved pose');
  }
});


for (const clear of [false, true]) {
  test(`real movement finishes ${clear ? 'clear' : 'interior'} publication before receipt capture`, async t => {
    // Keep the actual movement coalescing clock and OrbitControls callbacks.
    // Exercise both sides of the owner's 80 ms publication interval.
    for (const applicationDelay of [0, 160]) {
      const f = await realControlsFixture(t), events = [], selectionAssignments = [];
      let now = 1000, selected = null;
      const movement = createWorldMovement({ THREE, camera: f.camera, controls: f.controls,
        worldId, worldVersion, now: () => now,
        documentRoot: { addEventListener() {}, removeEventListener() {} },
        getSelectedObjectId: () => selected,
        onSelectedObjectId: id => { selected = id; selectionAssignments.push(id); },
        getObjectIndex: () => ({ worldVersion, objectIds: [objectId, neighborId] }),
        onViewContext: context => events.push({ reason: context.reason, selected: context.viewContext.selectedObjectId }),
      });
      t.after(() => movement.destroy());
      f.child.__TUMBO_WORLD_MOVEMENT__ = movement;
      if (clear) movement.setSelectedObjectId(objectId);
      const eventsBeforeApplication = events.length, assignmentsBeforeApplication = selectionAssignments.length;
      now += applicationDelay;
      const clearValue = clear ? await f.bound(12, { clear: true }) : null;
      const snapshot = clear ? { ...clearValue, viewContext: { ...clearValue.viewContext,
        camera: f.snapshot.viewContext.camera } } : f.snapshot;
      await f.send(snapshot);
      assert.equal(f.castReplies.at(-1).message.type, 'matumbo:presentation-applied');
      const revision = movement.getSnapshot().viewRevision, path = [...f.local.path];
      const eventsAfterApplication = events.length;
      now += 96;
      movement.update(0.096);
      f.controls.update();
      assert.equal(movement.getSnapshot().viewRevision, revision,
        'idle frame must not finish publication of an already acknowledged application');
      assert.equal(events.length, eventsAfterApplication, 'no application camera event may remain queued');
      await f.send(snapshot);
      assert.equal(f.castReplies.at(-1).message.type, 'matumbo:presentation-applied');
      assert.equal(movement.getSnapshot().viewRevision, revision, 'receipt replay must not reapply the world');
      assert.deepEqual(f.local.path, path);
      assert.equal(movement.getSnapshot().viewContext.selectedObjectId, clear ? null : objectId);
      if (clear) {
        assert.equal(events.length, eventsBeforeApplication, 'clear retains silent publication without stale selection events');
        assert.ok(selectionAssignments.slice(assignmentsBeforeApplication).every(id => id === null),
          'clear callbacks may only assign the accepted empty selection');
      }
    }
  });
}
