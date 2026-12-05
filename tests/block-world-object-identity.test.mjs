import test from "node:test";
import assert from "node:assert/strict";
import {
  createBlockWorldContribution, createBlockWorldMoveDraft,
  createBlockWorldGrabDraft, createBlockWorldPlaceDraft
} from "../src/domains/block-world.js";
import {
  createBlockWorldSnapshot, serializeBlockWorldSnapshot,
  validateBlockWorldSnapshot, applyBlockWorldSnapshot
} from "../src/domains/block-world-snapshot.js";

function emptyNeighbor(base, block) {
  const deltas=[[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]];
  for(const d of deltas){
    const x=block.x+d[0],y=block.y+d[1],z=block.z+d[2];
    if(x<0||x>=base.dimensions.width||y<0||y>=base.dimensions.height||z<0||z>=base.dimensions.depth)continue;
    if(!base.blocks.some(b=>b.x===x&&b.y===y&&b.z===z))return d;
  }
  return null;
}

test("Block World fixture IDs are stable canonical IDs and never coordinate strings",()=>{
  const a=createBlockWorldContribution(),b=createBlockWorldContribution();
  assert.deepEqual(a.blocks,b.blocks);
  assert.equal(new Set(a.blocks.map(x=>x.id)).size,a.blocks.length);
  assert.ok(a.blocks.every(x=>/^obj_[0-9a-f]{32}$/.test(x.id)));
  assert.ok(a.blocks.every(x=>!/^block:-?\d+:-?\d+:-?\d+$/.test(x.id)));
});

test("moving a block preserves object and nested content identity",()=>{
  const base=createBlockWorldContribution();
  const block=base.blocks.find(x=>x.contentCount>0&&emptyNeighbor(base,x))??base.blocks.find(x=>emptyNeighbor(base,x));
  const delta=emptyNeighbor(base,block);
  assert.ok(block&&delta);
  const moved=createBlockWorldMoveDraft(base,block.id,{dx:delta[0],dy:delta[1],dz:delta[2]});
  const after=moved.blocks.find(x=>x.id===block.id);
  assert.ok(after);
  assert.notDeepEqual(after.coordinate,block.coordinate);
  assert.deepEqual(after.contents.map(x=>x.id),block.contents.map(x=>x.id));
  assert.ok(after.contents.every(x=>x.ownerBlockId===after.id));
});

test("grab and place preserve the same canonical block identity",()=>{
  const base=createBlockWorldContribution();
  const block=base.blocks.find(x=>x.container&&x.contentCount>0)??base.blocks[0];
  const grabbed=createBlockWorldGrabDraft(base,block.id);
  const placed=createBlockWorldPlaceDraft(grabbed,block.coordinate);
  const restored=placed.blocks.find(x=>x.id===block.id);
  assert.ok(restored);
  assert.equal(restored.id,block.id);
  assert.deepEqual(restored.contents.map(x=>x.id),block.contents.map(x=>x.id));
});

test("snapshot serialize, reload and apply preserve object and content IDs",()=>{
  const base=createBlockWorldContribution();
  const first=createBlockWorldSnapshot(base);
  const validated=validateBlockWorldSnapshot(serializeBlockWorldSnapshot(first));
  assert.equal(validated.valid,true);
  assert.deepEqual(validated.snapshot.blocks.map(x=>x.id),first.blocks.map(x=>x.id));
  const applied=applyBlockWorldSnapshot(base,validated.snapshot);
  assert.deepEqual(applied.blocks.map(x=>x.id).sort(),base.blocks.map(x=>x.id).sort());
});

test("duplicate canonical block IDs stop normalization",()=>{
  const id="obj_"+"a".repeat(32);
  assert.throws(()=>createBlockWorldContribution({blocks:[
    {id,x:0,y:0,z:0,blockType:"stone"},
    {id,x:1,y:0,z:0,blockType:"grass"}
  ]}),/OBJECT_ID_COLLISION/);
});

test("legacy coordinate IDs migrate once and survive later movement",()=>{
  const base=createBlockWorldContribution({width:3,depth:3,blocks:[
    {id:"block:1:0:1",x:1,y:0,z:1,blockType:"stone"}
  ]});
  const old=base.blocks[0];
  assert.notEqual(old.id,"block:1:0:1");
  assert.match(old.id,/^obj_[0-9a-f]{32}$/);
  assert.equal(old.legacyId,"block:1:0:1");
  const repeated=createBlockWorldContribution({width:3,depth:3,blocks:[
    {id:"block:1:0:1",x:1,y:0,z:1,blockType:"stone"}
  ]});
  assert.equal(repeated.blocks[0].id,old.id,"one legacy coordinate alias must map to the same generated UUID within the migration session");
  const moved=createBlockWorldMoveDraft(base,old.id,{dx:1,dy:0,dz:0});
  assert.equal(moved.blocks[0].id,old.id);
  const snapshot=createBlockWorldSnapshot(moved);
  const restored=applyBlockWorldSnapshot(moved,validateBlockWorldSnapshot(serializeBlockWorldSnapshot(snapshot)).snapshot);
  assert.equal(restored.blocks[0].id,old.id);
  assert.equal(restored.blocks[0].legacyId,"block:1:0:1");
});
