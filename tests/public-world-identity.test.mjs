import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  createBlockWorldContribution, createBlockWorldDraft, createBlockWorldMoveDraft,
  createBlockWorldGrabDraft, createBlockWorldPlaceDraft, createBlockWorldOpenDraft,
} from "../src/domains/block-world.js";

const root = fileURLToPath(new URL("..", import.meta.url));
function freshBoot(source, input = undefined) {
  return execFileSync(process.execPath, ["--input-type=module", "--eval", source], {
    cwd: root, input, encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024,
  });
}

test("independent production boots resolve the entire same published world", () => {
  const source = `
    import { createLivingRealityProjection } from './src/core/demo-projection.js';
    process.stdout.write(JSON.stringify(createLivingRealityProjection()));
  `;
  const sender = freshBoot(source);
  const receiver = freshBoot(source);
  assert.ok(sender === receiver, "complete independently booted production projection must match byte-for-byte");
  const projection = JSON.parse(sender);
  assert.match(projection.world.worldVersion, /^living-reality-public\//);
  assert.equal(projection.world.entities.filter(record => record.kind === "semantic-block").length, 102);
});

test("public canonical identity survives JSON snapshot transfer into a fresh process", () => {
  const source = freshBoot(`
    import { createBlockWorldContribution } from './src/domains/block-world.js';
    import { createBlockWorldSnapshot } from './src/domains/block-world-snapshot.js';
    const world = createBlockWorldContribution();
    process.stdout.write(JSON.stringify({ blocks: world.blocks, snapshot: createBlockWorldSnapshot(world) }));
  `);
  const receiver = freshBoot(`
    import { readFileSync } from 'node:fs';
    import { createBlockWorldContribution } from './src/domains/block-world.js';
    import { applyBlockWorldSnapshot } from './src/domains/block-world-snapshot.js';
    const { snapshot } = JSON.parse(readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify(applyBlockWorldSnapshot(createBlockWorldContribution(), snapshot).blocks));
  `, source);
  assert.ok(receiver === JSON.stringify(JSON.parse(source).blocks), "public object, lineage, content, transform, and source records must survive fresh-process snapshot import");
});

test("authored public IDs do not replace fresh minting or unknown migration aliases", () => {
  const source = `
    import { createObjectId, createStableObjectId } from './src/domains/living-object-identity.js';
    import { createBlockWorldContribution, createBlockWorldDraft } from './src/domains/block-world.js';
    const publicWorld = createBlockWorldContribution();
    const customA = createBlockWorldContribution({ worldId: 'custom:a' });
    const customB = createBlockWorldContribution({ worldId: 'custom:b' });
    const customSize = createBlockWorldContribution({ width: 8 });
    const empty = createBlockWorldContribution({ blocks: [] });
    const added = createBlockWorldDraft(empty, { action: 'add', x: 0, y: 0, z: 0 });
    process.stdout.write(JSON.stringify({
      publicIds: publicWorld.blocks.map(record => record.id),
      customA: customA.blocks.map(record => record.id), customB: customB.blocks.map(record => record.id),
      customSize: customSize.blocks.map(record => record.id),
      minted: [createObjectId(), createObjectId(), added.blocks[0].id],
      migrated: createStableObjectId('unpublished-test-world', 'immutable-source-slot'),
    }));
  `;
  const left = JSON.parse(freshBoot(source));
  const right = JSON.parse(freshBoot(source));
  for (const boot of [left, right]) {
    const ids = [...boot.publicIds, ...boot.customA, ...boot.customB, ...boot.customSize, ...boot.minted, boot.migrated];
    assert.equal(new Set(ids).size, ids.length, "different worlds and newly created objects cannot reuse published identities");
    assert.ok(ids.every(id => /^obj_[0-9a-f]{12}7[0-9a-f]{3}[89ab][0-9a-f]{15}$/.test(id)));
  }
  assert.notDeepEqual(left.customA, right.customA, "custom fixture aliases remain process-local until persisted by their owner");
  assert.notDeepEqual(left.minted, right.minted);
  assert.notEqual(left.migrated, right.migrated);
});

test("supplied canonical lineage survives normalization and ordinary block interactions", () => {
  const id = "obj_" + "a".repeat(32);
  const lineageId = "lin_" + "b".repeat(32);
  const base = createBlockWorldContribution({ width: 3, depth: 3, blocks: [{
    id, identity: { objectId: id, lineageId }, x: 0, y: 0, z: 0,
    blockType: "crystal", container: true, contents: [{
      id: id + "/content:one", ownerBlockId: id, contentType: "memory", label: "Preserved content",
    }],
  }] });
  assert.equal(base.blocks[0].identity.lineageId, lineageId);
  const opened = createBlockWorldOpenDraft(base, id, true);
  const grabbed = createBlockWorldGrabDraft(opened, id);
  assert.equal(grabbed.heldBlock.identity.lineageId, lineageId);
  const placed = createBlockWorldPlaceDraft(grabbed, [1, 0, 0]);
  const moved = createBlockWorldMoveDraft(placed, id, { dx: 1, dy: 0, dz: 0 });
  assert.equal(moved.blocks[0].identity.lineageId, lineageId);
  assert.deepEqual(moved.blocks[0].contents.map(record => record.id), base.blocks[0].contents.map(record => record.id));
  const replaced = createBlockWorldDraft(moved, { action: "replace", x: 2, y: 0, z: 0, blockType: "wood" });
  assert.equal(replaced.blocks[0].identity.lineageId, lineageId);
});

test("published public object IDs reject conflicting supplied lineage", () => {
  const block = createBlockWorldContribution().blocks[0];
  assert.throws(() => createBlockWorldContribution({ blocks: [{
    ...block, identity: { ...block.identity, lineageId: "lin_" + "f".repeat(32) },
  }] }), /PUBLIC_FIXTURE_LINEAGE_CONFLICT/);
});

test("invalid supplied canonical lineage fails normalization", () => {
  assert.throws(() => createBlockWorldContribution({ blocks: [{
    id: "obj_" + "c".repeat(32), identity: { lineageId: "untrusted-lineage" },
    x: 0, y: 0, z: 0, blockType: "stone",
  }] }), /lineageId/);
});
