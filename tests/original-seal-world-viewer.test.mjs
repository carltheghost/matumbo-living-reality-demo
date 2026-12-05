import assert from "node:assert/strict";
import { test } from "node:test";
import { webcrypto } from "node:crypto";
import {
  createOriginalSealWorld,
  ORIGINAL_SEAL_GEOMETRY_GENERATOR,
  ORIGINAL_SEAL_REGION_IDS,
} from "../src/domains/original-seal-world.js";
import { createOriginalSealViewer } from "../src/render/original-seal-viewer.js";
import { createLivingRealityProjection } from "../src/core/demo-projection.js";
import { canonicalJson, sha256 } from "../src/domains/living-object-integrity.js";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
}

const GENESIS_AT = "2026-12-04T00:00:00.000Z";
const NOW = Date.parse(GENESIS_AT);

function createProjectionSnapshot() {
  return Object.freeze({
    schemaVersion: "simfabric.world/1",
    simulation: true,
    sources: Object.freeze(["simfabric:local-world"]),
    contributions: Object.freeze([{ contributionId: "fixture:contribution-1" }]),
    entities: Object.freeze([{ entityId: "fixture:entity-1" }]),
    evidence: Object.freeze([{ evidenceId: "fixture:evidence-1" }]),
    capabilities: Object.freeze([{ capabilityId: "fixture:capability-1" }]),
  });
}

async function createRuntime() {
  return createOriginalSealWorld({
    projectionSnapshot: createProjectionSnapshot(),
    cryptoProvider: webcrypto,
    now: () => NOW,
    createdAt: GENESIS_AT,
  });
}

test("the actual composed world is JSON-compatible and registers the Original Seal with its complete snapshot hash", async () => {
  const projectionSnapshot = createLivingRealityProjection().world;
  assert.equal(canonicalJson(projectionSnapshot), canonicalJson(JSON.parse(JSON.stringify(projectionSnapshot))),
    "projection producers must emit JSON values without silently dropping properties during hashing");
  const runtime = await createOriginalSealWorld({ projectionSnapshot, cryptoProvider: webcrypto,
    now: () => NOW, createdAt: GENESIS_AT });
  try {
    assert.equal(runtime.worldSnapshotHash, await sha256(projectionSnapshot));
    assert.deepEqual(runtime.getSnapshot().regions.map(region => region.regionId), ORIGINAL_SEAL_REGION_IDS);
    assert.ok(runtime.getSnapshot().regions.every(region => region.empty === false && region.contentCount > 0));
  } finally { runtime.destroy(); }
  await assert.rejects(createOriginalSealWorld({ projectionSnapshot: { ...projectionSnapshot, invalid: undefined } }),
    /RFC 8785 accepts only JSON-compatible plain values/, "the integrity boundary remains strict");
});

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.style = { cssText: "" };
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this.parentNode = null;
    this.hidden = false;
    this.disabled = false;
    this.textContent = "";
    this.className = "";
    this.type = "";
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  append(...children) {
    for (const child of children) {
      if (!child) continue;
      child.parentNode = this;
      this.children.push(child);
    }
  }

  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...children);
  }

  addEventListener(name, callback) {
    this.listeners[name] = callback;
  }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(child => child !== this);
    this.parentNode = null;
  }
}

function createFakeDocument() {
  return { createElement: tagName => new FakeElement(tagName) };
}

class FakeVector3 {
  constructor() { this.x = 0; this.y = 0; this.z = 0; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setScalar(value) { this.x = value; this.y = value; this.z = value; return this; }
}

class FakeQuaternion {
  constructor() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; }
  set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
}

class FakeGroup {
  constructor() {
    this.children = [];
    this.parent = null;
    this.position = new FakeVector3();
    this.rotation = { x: 0, y: 0, z: 0 };
    this.scale = new FakeVector3();
    this.scale.setScalar(1);
    this.userData = {};
    this.name = "";
  }

  add(child) {
    child.parent = this;
    this.children.push(child);
  }

  remove(child) {
    this.children = this.children.filter(item => item !== child);
    child.parent = null;
  }
}

class FakeBufferAttribute {
  constructor(array, itemSize) {
    this.array = array;
    this.itemSize = itemSize;
  }
}

class FakeBufferGeometry {
  constructor() {
    this.attributes = {};
    this.index = null;
    this.disposed = false;
  }

  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(index) { this.index = index; }
  computeVertexNormals() { this.attributes.normal = new FakeBufferAttribute(new Float32Array(0), 3); }
  computeBoundingSphere() {}
  dispose() { this.disposed = true; }
}

class FakeMaterial {
  constructor(options) { this.options = options; this.disposed = false; }
  dispose() { this.disposed = true; }
}

class FakeMesh extends FakeGroup {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
    this.quaternion = new FakeQuaternion();
    this.castShadow = false;
    this.receiveShadow = false;
  }
}

const FakeThree = {
  BufferGeometry: FakeBufferGeometry,
  BufferAttribute: FakeBufferAttribute,
  MeshStandardMaterial: FakeMaterial,
  Mesh: FakeMesh,
  Group: FakeGroup,
};

function createAssembly(featureRoot, capture) {
  return {
    getFeatureObject(featureId) {
      assert.equal(featureId, "original-seal");
      return { root: featureRoot, shape: "cylinder" };
    },
    mountFeatureSurface(featureId, panel) {
      capture.featureId = featureId;
      capture.panel = panel;
      return true;
    },
    clearFeatureSurface() {
      capture.panel = null;
      return true;
    },
    getSnapshot() {
      return { selectedId: "original-seal" };
    },
  };
}

test("main world registers exactly one canonical Original Seal record and instance", async () => {
  const runtime = await createRuntime();
  const snapshot = runtime.getSnapshot();
  const entry = runtime.worldRegistry.get(snapshot.objectId);

  assert.equal(snapshot.status, "registered");
  assert.equal(snapshot.objectId, runtime.objectRecord.identity.objectId);
  assert.equal(snapshot.lineageId, runtime.objectRecord.identity.lineageId);
  assert.equal(snapshot.registry.objectCount, 1);
  assert.equal(snapshot.registry.sealCount, 1);
  assert.equal(runtime.worldRegistry.list().length, 1);
  assert.equal(entry.objectRecord, runtime.objectRecord);
  assert.equal(entry.seal, runtime.seal);
  assert.equal(snapshot.editionCount, 1);
  assert.ok(snapshot.genesis.genesisHash);
  assert.equal(runtime.sealRegistry.getSnapshot().editionCount, 1);
  assert.equal(snapshot.geometry.generatorId, ORIGINAL_SEAL_GEOMETRY_GENERATOR);
  assert.equal(snapshot.geometry.generatorVersion, 1);
  assert.equal((await runtime.verify()).ok, true);
  const secondRuntime = await createRuntime();
  assert.equal(secondRuntime.getSnapshot().objectId, snapshot.objectId);
  assert.equal(secondRuntime.getSnapshot().sealId, snapshot.sealId);
  assert.equal(secondRuntime.getSnapshot().genesis.genesisHash, snapshot.genesis.genesisHash);
  secondRuntime.destroy();
  runtime.destroy();
});

test("the four region snapshots are non-empty, ordered, and integrity-verified", async () => {
  const runtime = await createRuntime();
  const snapshot = runtime.getSnapshot();
  const verification = await runtime.verify();

  assert.deepEqual(snapshot.regions.map(region => region.regionId), ORIGINAL_SEAL_REGION_IDS);
  assert.equal(snapshot.regions.length, 4);
  assert.ok(snapshot.regions.every(region => region.contentCount > 0));
  assert.ok(snapshot.regions.every(region => region.empty === false));
  assert.ok(snapshot.regions.every(region => region.label));
  assert.ok(verification.geometryVerified);
  assert.equal(verification.snapshotIntegrity, snapshot.snapshotIntegrity);
  assert.equal(verification.worldSnapshotHash, snapshot.worldSnapshot.hash);
  runtime.destroy();
});

test("viewer mounts the record-generated coin mesh and its in-object surface", async () => {
  const runtime = await createRuntime();
  const featureRoot = new FakeGroup();
  const targets = [];
  const capture = {};
  const assembly = createAssembly(featureRoot, capture);
  const viewer = createOriginalSealViewer({
    THREE: FakeThree,
    runtime,
    targets,
    documentRoot: createFakeDocument(),
  });

  assert.equal(await viewer.mount(assembly), true);
  assert.equal(capture.featureId, "original-seal");
  assert.equal(capture.panel, viewer.panel);
  assert.ok(featureRoot.children.length > 0);
  assert.ok(viewer.mesh);
  assert.ok(targets.includes(viewer.mesh));
  assert.equal(viewer.mesh.userData.canonicalObjectId, runtime.getSnapshot().objectId);
  assert.equal(viewer.mesh.userData.originalSealId, runtime.getSnapshot().sealId);
  assert.equal(viewer.mesh.userData.meshSource, "objectRecord.geometry.generator");
  assert.equal(viewer.mesh.userData.geometry.generatorId, ORIGINAL_SEAL_GEOMETRY_GENERATOR);
  assert.equal(viewer.getSnapshot().geometryVerified, true);
  assert.equal(viewer.getSnapshot().meshAttached, true);

  viewer.destroy();
  assert.equal(targets.length, 0);
  runtime.destroy();
});

test("inside navigation enters all four regions through authenticated parent steps", async () => {
  const runtime = await createRuntime();
  const featureRoot = new FakeGroup();
  const targets = [];
  const capture = {};
  const assembly = createAssembly(featureRoot, capture);
  const viewer = createOriginalSealViewer({
    THREE: FakeThree,
    runtime,
    targets,
    documentRoot: createFakeDocument(),
  });

  await viewer.mount(assembly);
  const outer = await viewer.enterRegion(ORIGINAL_SEAL_REGION_IDS[0]);
  const inner = await viewer.enterRegion(ORIGINAL_SEAL_REGION_IDS[1]);
  const chamber = await viewer.enterRegion(ORIGINAL_SEAL_REGION_IDS[2]);
  const core = await viewer.enterRegion(ORIGINAL_SEAL_REGION_IDS[3]);

  for (const view of [outer, inner, chamber, core]) {
    assert.equal(view.snapshotAuthentication.algorithm, "HMAC-SHA-256");
    assert.equal(view.snapshotAuthentication.verified, true);
    assert.ok(view.snapshotIntegrity.startsWith("sha256:"));
    assert.ok(view.contentCount > 0);
  }
  assert.equal(core.regionId, "seal:core");
  assert.equal(core.objectId, runtime.getSnapshot().objectId);
  assert.equal(core.worldSnapshotHash, runtime.worldSnapshotHash);
  assert.equal(viewer.getSnapshot().activeRegionId, "seal:core");
  await assert.rejects(
    () => viewer.enterRegion("seal:ring:outer"),
    /ORIGINAL_SEAL_PARENT_REGION_REQUIRED/,
  );

  const parent = await viewer.back();
  assert.equal(parent.regionId, "seal:chamber");
  assert.equal(viewer.getSnapshot().activeRegionId, "seal:chamber");
  viewer.destroy();
  runtime.destroy();
});
