import test from "node:test";
import assert from "node:assert/strict";
import { createObjectInteriorNavigator } from "../src/render/object-interior-navigation.js";
import { createOriginalSealViewer, ORIGINAL_SEAL_PRESENTATION } from "../src/render/original-seal-viewer.js";

const manifest = {
  schema: "matumbo.object-interior/v1",
  objectId: "original-seal",
  nodes: [
    { id: "obverse", parentId: null, label: "Obverse face" },
    { id: "rim", parentId: "obverse", label: "Outer rim" },
    { id: "inner-ring", parentId: "rim", label: "Inner ring" },
    { id: "core", parentId: "inner-ring", label: "Core inscription" },
    { id: "reverse", parentId: "obverse", label: "Reverse face" },
  ],
};

function camera() {
  const applied = [];
  return { applied, adapter: { applyView(view) { applied.push(view); }, detach() { applied.push({ detached: true }); } } };
}

test("object viewer enters actual interior state and walks nested depth", () => {
  const target = camera();
  const viewer = createObjectInteriorNavigator({
    objectId: "original-seal", worldId: "world-1", worldVersion: "v1",
    manifest, cameraAdapter: target.adapter,
  });
  assert.equal(viewer.getSnapshot().mode, "exterior");
  assert.equal(viewer.enter().mode, "interior");
  assert.equal(viewer.getSnapshot().currentNodeId, "obverse");
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "rim");
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "inner-ring");
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "core");
  viewer.previous();
  assert.equal(viewer.getSnapshot().currentNodeId, "inner-ring");
  assert.ok(target.applied.length >= 5);
});

test("reverse, float and zoom apply in exterior and interior without losing depth", () => {
  const target = camera();
  const viewer = createObjectInteriorNavigator({
    objectId: "original-seal", worldId: "world-1", worldVersion: "v1",
    manifest, cameraAdapter: target.adapter,
  });
  viewer.enter();
  viewer.showReverse(true);
  viewer.setFloat(true);
  viewer.zoomIn(1.5);
  assert.equal(viewer.getSnapshot().reverse, true);
  assert.equal(viewer.getSnapshot().floating, true);
  assert.equal(viewer.getSnapshot().zoom, 1.5);
  assert.equal(viewer.getSnapshot().mode, "interior");
  viewer.setZoom(100);
  assert.equal(viewer.getSnapshot().zoom, 4);
  viewer.zoomOut(2);
  assert.equal(viewer.getSnapshot().zoom, 2);
});

test("invalid hierarchy, duplicate nodes and cycles fail closed", () => {
  const target = camera();
  const create = (nodes) => createObjectInteriorNavigator({
    objectId: "original-seal", worldId: "world-1", worldVersion: "v1",
    manifest: { ...manifest, nodes }, cameraAdapter: target.adapter,
  });
  assert.throws(() => create([{ id: "a", parentId: "missing" }]), /PARENT_MISSING/);
  assert.throws(() => create([{ id: "a", parentId: null }, { id: "a", parentId: null }]), /DUPLICATE/);
  assert.throws(() => create([{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }]), /CYCLE|ROOT/);
});

test("Original Seal remains unawarded until an explicit presentation transition", () => {
  const target = camera();
  const seal = createOriginalSealViewer({
    worldId: "world-1", worldVersion: "v1", cameraAdapter: target.adapter,
    interiorManifest: manifest,
  });
  assert.equal(seal.getSnapshot().collectible.edition, "One original");
  assert.equal(seal.getSnapshot().collectible.holderLabel, "Original awaiting its first holder");
  assert.equal(seal.getSnapshot().ownershipClaim, false);
  seal.enter();
  seal.next();
  seal.showReverse(true);
  seal.setFloat(true);
  seal.sealPresentation();
  assert.equal(seal.getSnapshot().presentation, "sealed");
  assert.equal(seal.getSnapshot().mode, "interior");
  seal.unsealPresentation();
  assert.equal(seal.getSnapshot().presentation, "unsealed");
  seal.reset();
  assert.equal(seal.getSnapshot().presentation, "unawarded");
  assert.equal(seal.getSnapshot().mode, "exterior");
  assert.equal(ORIGINAL_SEAL_PRESENTATION.ownershipClaim, false);
});

test("viewer exit and destroy preserve canonical object data and close adapter", () => {
  const target = camera();
  const viewer = createObjectInteriorNavigator({
    objectId: "original-seal", worldId: "world-1", worldVersion: "v1",
    manifest, cameraAdapter: target.adapter,
  });
  viewer.enter();
  viewer.exit();
  assert.equal(viewer.getSnapshot().mode, "exterior");
  viewer.destroy();
  assert.deepEqual(target.applied.at(-1), { detached: true });
  assert.throws(() => viewer.enter(), /CLOSED/);
});
