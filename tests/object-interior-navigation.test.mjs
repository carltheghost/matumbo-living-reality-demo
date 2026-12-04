import test from "node:test";
import assert from "node:assert/strict";
import { createObjectInteriorNavigator } from "../src/render/object-interior-navigation.js";
import { createOriginalSealViewer, ORIGINAL_SEAL_PRESENTATION } from "../src/render/original-seal-viewer.js";
import { buildObjectInformationInterior, buildOriginalSealInterior } from "../src/render/object-interior-content.js";

const manifest = {
  schema: "matumbo.object-interior/v1",
  objectId: "original-seal",
  nodes: [
    { id: "obverse", parentId: null, label: "Obverse face", content: { contentType: "evidence", items: [{ id: "mint-mark", label: "Mint mark", value: "Original die mark", source: "seal-record" }] } },
    { id: "rim", parentId: "obverse", label: "Outer rim", content: { contentType: "seal-region", items: [{ id: "edge", label: "Rim inscription", value: "First issue", source: "frozen-core" }] } },
    { id: "inner-ring", parentId: "rim", label: "Inner ring", content: { contentType: "seal-region", items: [{ id: "term", label: "Original term", value: "Unawarded", source: "frozen-core" }] } },
    { id: "core", parentId: "inner-ring", label: "Core inscription", content: { contentType: "integrity", items: [{ id: "hash", label: "Genesis hash", value: "sha256:abc", source: "frozen-core" }] } },
    { id: "reverse", parentId: "obverse", label: "Reverse face", content: { contentType: "history", items: [{ id: "reverse-proof", label: "Reverse evidence", value: "Recorded die evidence", source: "seal-history" }] } },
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
  assert.equal(viewer.getSnapshot().content.items[0].value, "Original die mark");
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "rim");
  assert.equal(viewer.getSnapshot().content.items[0].value, "First issue");
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "inner-ring");
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "core");
  assert.equal(viewer.getSnapshot().content.items[0].value, "sha256:abc");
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


test("generic object interiors reveal actual evidence, history and nested child records", () => {
  const manifest = buildObjectInformationInterior({
    id: "obj-parent", worldId: "world-1", worldVersion: "v7",
    label: "Evidence Vault", kind: "container",
    evidence: [{ id: "ev-1", label: "Signed receipt", value: "receipt:sha256:123", source: "ledger", verification: "verified" }],
    history: [{ seq: 1, kind: "created", detail: "Vault assembled", at: "2026-12-01T00:00:00Z" }],
    provenance: { source: "genesis-record", reference: "origin-1" },
  }, {
    children: [{ id: "obj-child", label: "Nested Relic", kind: "relic", identity: { objectId: "obj-child", lineageRole: "contained" } }],
  });
  const evidence = manifest.nodes.find((node) => node.id === "evidence");
  const history = manifest.nodes.find((node) => node.id === "history");
  const children = manifest.nodes.find((node) => node.id === "nested-objects");
  assert.equal(evidence.content.items[0].value, "receipt:sha256:123");
  assert.equal(history.content.items[0].value, "Vault assembled");
  assert.equal(children.content.items[0].childObjectId, "obj-child");
  assert.equal(manifest.summary.evidenceCount, 1);
  assert.equal(manifest.summary.historyCount, 1);
});

test("Original Seal four regions are populated from actual Frozen Relic data", () => {
  const relic = {
    id: "relic:seal:0001", name: "Original Seal", collection: "Frozen Relics", form: "glass-cube",
    frozenCore: {
      origin: "atelier:genesis", creator: "Tumbo", mintedAt: "2026-12-04T00:00:00Z",
      genesisHash: "abc123",
      terms: { edition: "one original", status: "unawarded" },
    },
    life: {
      holder: "atelier", stage: "sealed", patina: "gold-veined", claimed: false,
      history: [{ seq: 1, kind: "sealed", detail: "Frozen core sealed", at: "2026-12-04T00:00:00Z" }],
      annotations: [{ seq: 1, note: "Awaiting first holder", at: "2026-12-04T00:01:00Z" }],
    },
    boundary: "Local simulated collectible",
  };
  const manifest = buildOriginalSealInterior(relic);
  assert.deepEqual(manifest.regions.map((region) => region.id), ["outer-ring", "inner-ring", "chamber", "core"]);
  assert.ok(manifest.regions.every((region) => region.items.length > 0));
  assert.equal(manifest.regions[0].items.find((item) => item.id === "seal-name").value, "Original Seal");
  assert.equal(manifest.regions[1].items.find((item) => item.id === "creator").value, "Tumbo");
  assert.equal(manifest.regions[2].items.find((item) => item.id === "history-0").value, "Frozen core sealed");
  assert.equal(manifest.regions[3].items.find((item) => item.id === "genesis-hash").value, "abc123");
});

test("Original Seal builder rejects absent source data rather than inventing interior contents", () => {
  assert.throws(() => buildOriginalSealInterior({ id: "original-seal" }), /actual Frozen Relic/);
});


test("Original Seal viewer exposes actual outer ring, inner ring, chamber and core content when entered", () => {
  const relic = {
    id: "relic:seal:actual", name: "Original Seal", collection: "Frozen Relics", form: "glass-cube",
    frozenCore: { origin: "atelier:genesis", creator: "Tumbo", mintedAt: "2026-12-04T00:00:00Z", genesisHash: "sha256:actual", terms: { edition: "one original", status: "unawarded" } },
    life: { holder: "atelier", stage: "sealed", patina: "gold-veined", claimed: false,
      history: [{ seq: 1, kind: "sealed", detail: "Core sealed", at: "2026-12-04T00:00:00Z" }],
      annotations: [{ seq: 1, note: "Awaiting first holder", at: "2026-12-04T00:01:00Z" }] },
    boundary: "Simulation only",
  };
  const target = camera();
  const viewer = createOriginalSealViewer({
    worldId: "world-1", worldVersion: "v1", relic, cameraAdapter: target.adapter,
  });
  viewer.enter();
  assert.equal(viewer.getSnapshot().content.contentType, "seal-region");
  assert.equal(viewer.getSnapshot().currentNodeId, "outer-ring");
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "inner-ring");
  assert.ok(viewer.getSnapshot().content.items.some((item) => item.label === "Creator" && item.value === "Tumbo"));
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "chamber");
  assert.ok(viewer.getSnapshot().content.items.some((item) => item.label === "Core sealed"));
  viewer.next();
  assert.equal(viewer.getSnapshot().currentNodeId, "core");
  assert.ok(viewer.getSnapshot().content.items.some((item) => item.label === "Genesis hash" && item.value === "sha256:actual"));
});

test("an explicit interior entry point is validated before camera effects", () => {
  for (const entryNodeId of ["missing", "", "bad entry", 42]) {
    const target = camera();
    const changes = [];
    assert.throws(() => createObjectInteriorNavigator({
      objectId: manifest.objectId, worldId: "world-1", worldVersion: "v1",
      manifest: { ...manifest, entryNodeId }, cameraAdapter: target.adapter,
      onChange: (...args) => changes.push(args),
    }), /ENTRY_NODE_MISSING|entryNodeId/);
    assert.deepEqual(target.applied, []);
    assert.deepEqual(changes, []);
  }
});

test("actual Seal records and supplied manifests preserve populated four-region navigation", () => {
  const regionIds = ["outer-ring", "inner-ring", "chamber", "core"];
  for (const objectId of ["original-seal", "relic:seal:001", "obj_seal-v2"]) {
    for (const history of [[], [{ kind: "sealed", detail: "Core sealed" }], [
      { kind: "sealed", detail: "Core sealed", at: "2026-12-04T00:00:00Z" },
      { kind: "inspected", summary: "Source examined" },
      { kind: "recorded" },
    ]]) {
      const relic = {
        id: objectId, name: "Original Seal", collection: "Frozen Relics", form: "coin",
        frozenCore: { origin: "atelier", creator: "Tumbo", genesisHash: "actual:" + objectId },
        life: { history, annotations: [], claimed: false }, boundary: "Local simulation",
      };
      const before = structuredClone(relic);
      const built = buildOriginalSealInterior(relic);
      for (const source of [{ relic }, { interiorManifest: built }]) {
        const target = camera();
        const changes = [];
        const viewer = createOriginalSealViewer({
          worldId: "world-1", worldVersion: "v1", cameraAdapter: target.adapter,
          onChange: (state, action) => changes.push({ state, action }), ...source,
        });
        const entered = viewer.enter();
        assert.equal(entered.objectId, objectId);
        assert.equal(entered.currentNodeId, "outer-ring");
        assert.deepEqual(entered.transitions, ["enter:outer-ring"]);
        assert.equal(target.applied.length, 1, "entry has no empty overview camera frame");
        assert.equal(target.applied[0].interiorNodeId, "outer-ring");
        assert.equal(changes.length, 1);
        assert.equal(changes[0].state.currentNodeId, "outer-ring");
        viewer.enter();
        assert.equal(target.applied.length, 1, "repeated Enter is idempotent");
        for (let index = 0; index < 8; index += 1) {
          const state = viewer.getSnapshot();
          assert.equal(state.currentNodeId, regionIds[index % 4]);
          assert.deepEqual(state.content, built.regions[index % 4]);
          assert.ok(state.content.items.length > 0);
          viewer.next();
        }
        for (const expected of ["core", "chamber", "inner-ring", "outer-ring"]) {
          assert.equal(viewer.previous().currentNodeId, expected);
        }
        viewer.exit();
        assert.equal(viewer.getSnapshot().mode, "exterior");
        assert.equal(viewer.enter().currentNodeId, "outer-ring");
        viewer.reset();
        assert.equal(viewer.enter().currentNodeId, "outer-ring");
        viewer.destroy();
      }
      assert.deepEqual(relic, before, "viewing never changes the source record");
    }
  }
});

test("Seal history exposes actual descriptions without losing event kinds or generic labels", () => {
  const history = [
    { kind: "sealed", detail: "Core sealed" },
    { kind: "inspected", summary: "Source examined" },
    { type: "annotated", description: "A recorded description" },
    { kind: "recorded" },
  ];
  const seal = buildOriginalSealInterior({ id: "seal", frozenCore: {}, life: { history } });
  const entries = seal.regions.find(region => region.id === "chamber").items.filter(item => item.contentType === "history");
  assert.deepEqual(entries.map(item => item.label), ["Core sealed", "Source examined", "A recorded description", "recorded"]);
  assert.deepEqual(entries.map(item => item.eventKind), ["sealed", "inspected", "annotated", "recorded"]);
  const generic = buildObjectInformationInterior({ id: "object", history });
  assert.deepEqual(generic.nodes.find(node => node.id === "history").content.items.map(item => item.label), ["sealed", "inspected", "annotated", "recorded"]);
});
