import test from 'node:test';
import assert from 'node:assert/strict';
import {createRealityTimeline} from '../src/domains/reality-timeline.js';

const profile={body:{width:3,height:1,depth:.2},contour:'rounded-rectangle',coverage:.9};
function fixture({objects=[],...options}={}){return createRealityTimeline({...options,
  shapeProfiles:{archive:{'wide-archive':profile}},objects:[
    {id:'archive',position:[0,0,0]},{id:'neighbor',position:[20,0,0]},...objects]});}

test('Creator batch changes existing registered forms in one observation and leaves coordinates intact',()=>{
  const owner=fixture(),before=owner.getSnapshot();
  const after=owner.configureMany([{id:'archive',shape:'wide-archive',size:1.3},{id:'neighbor',shape:'sphere'}]);
  assert.equal(after.revision,before.revision+1);assert.equal(after.frames.length,before.frames.length+1);
  assert.equal(after.mutationRevision,before.mutationRevision+1);
  assert.deepEqual(after.objects.map(object=>object.position),before.objects.map(object=>object.position));
  assert.deepEqual(after.objects.map(object=>object.shape),['wide-archive','sphere']);
  assert.doesNotMatch(owner.exportHistory(),/"body"|"coverage"/);
  assert.deepEqual(owner.configureMany([{id:'archive',shape:'wide-archive',size:1.3},{id:'neighbor',shape:'sphere'}]),after);
  assert.deepEqual(owner.configureMany([]),after);
});

test('a late invalid, immutable, duplicate or foreign-profile target rolls the whole batch back',()=>{
  const owner=fixture({objects:[{id:'locked',position:[-20,0,0],locked:true},
    {id:'anchor',position:[0,20,0],anchor:true},{id:'pinned',position:[0,-20,0],pinned:true}]});
  for(const bad of [{id:'missing',shape:'cube'},{id:'neighbor',shape:'wide-archive'},
    {id:'locked',shape:'sphere'},{id:'anchor',shape:'sphere'},{id:'pinned',shape:'sphere'},
    {id:'neighbor',size:NaN},{id:'neighbor',position:[1,2,3]},{id:'archive',shape:'phone'}]){
    const before=owner.getSnapshot(),history=owner.exportHistory();
    assert.throws(()=>owner.configureMany([{id:'archive',shape:'wide-archive'},bad]));
    assert.deepEqual(owner.getSnapshot(),before);assert.equal(owner.exportHistory(),history);
  }
});

test('batches respect proposed branch isolation and recorded read-only history',()=>{
  const owner=fixture();owner.propose('Draft forms');const before=owner.getSnapshot();
  const changed=owner.configureMany([{id:'archive',shape:'wide-archive'},{id:'neighbor',shape:'phone'}]);
  assert.deepEqual(changed.present,before.present);assert.deepEqual(changed.frames,before.frames);
  assert.equal(changed.mutationRevision,before.mutationRevision+1);
  owner.goTo(0);const past=owner.getSnapshot();
  assert.throws(()=>owner.configureMany([{id:'archive',shape:'cube'}]),/read-only/);
  assert.deepEqual(owner.getSnapshot(),past);
});

test('invalid clock and invalid transform never leave half an edit committed',()=>{
  let time=1;const owner=fixture({clock:()=>time});const before=owner.getSnapshot();
  time=NaN;assert.throws(()=>owner.configureMany([{id:'archive',shape:'cube'},{id:'neighbor',shape:'sphere'}]),/clock/);
  assert.deepEqual(owner.getSnapshot(),before);
  time=2;assert.throws(()=>owner.transform('archive',{size:2,position:[NaN,0,0],rotation:[0,0,.2]}),/coordinates/);
  assert.deepEqual(owner.getSnapshot(),before);
  const next=owner.transform('archive',{size:2,position:[4,0,0],rotation:[0,0,.2]});
  assert.equal(next.frames.length,before.frames.length+1);assert.deepEqual(next.objects[0].rotation,[0,0,.2]);
  owner.goTo(0);assert.deepEqual(owner.getSnapshot().objects[0].rotation,[0,0,0]);
});
