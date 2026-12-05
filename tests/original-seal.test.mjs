import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { test } from "node:test";
import { createOriginalSeal, createOriginalSealRegistry, createObjectInteriorNavigation } from "../src/domains/original-seal.js";
import { createSessionContract } from "../src/contracts/original-seal-session-contract.js";
import { GeometryArtifactStore, MemoryGeometryArtifactBackend } from "../src/domains/geometry-artifact-store.js";
import { ensureUniversalFamilyGenerators } from "../src/universal/universal-object-renderer.js";
import { createCanonicalUniversalEntity } from "../src/universal/universal-entity.js";

async function createObjectRecord() {
  ensureUniversalFamilyGenerators();
  const store = new GeometryArtifactStore({ backend: new MemoryGeometryArtifactBackend() });
  const artifact = await store.createGeometryArtifact({
    generatorId: "matumbo.geometry.universal.artifact-stone",
    generatorVersion: 1,
    parameters: { sourceRevision: { value: 1, unit: "count" } },
  });
  return createCanonicalUniversalEntity({
    entityKey: "seal-fixture:original",
    kind: "artifact",
    title: "Original Seal",
    summary: "One original canonical Object-One fixture",
    evidence: {
      writers: { status: "verified", sourceRefs: ["writers:source-1"], value: { author: "Tumbo", works: 12 } },
      h2h: { status: "verified", sourceRefs: ["h2h:source-1"], value: { meetings: 4, record: "3-1" } },
      form: { status: "verified", sourceRefs: ["form:source-1"], value: { recent: ["W", "W", "L"] } },
      transitive: { status: "partial", sourceRefs: ["transitive:source-1"], value: { pathCount: 3 } },
      ownRead: { status: "verified", sourceRefs: ["own-read:source-1"], value: { note: "owner review" } },
      possession: { status: "verified", sourceRefs: ["possession:source-1"], value: { possessionPct: 62 } },
    },
    content: [
      { id: "nested:seal-manifest", kind: "document", label: "Seal Manifest", body: "Original inventory and provenance." },
      { id: "nested:micro-core", objectId: "obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", kind: "nested-object", label: "Micro Core", relation: "contains" },
    ],
    provenance: ["origin:atelier", "deed:genesis"],
  }, artifact);
}
const T0 = "2026-12-04T09:00:00.000Z";
const newSeal = options => createOriginalSeal({ ...options, registry: createOriginalSealRegistry() });

test("Original Seal is one original and begins awaiting its first holder", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, title: "Original Seal", creator: "Tumbo", createdAt: T0 });
  const state = await seal.getSnapshot();
  assert.equal(state.edition, "one-original");
  assert.equal(state.editionCount, 1);
  assert.equal(state.status, "awaiting-first-holder");
  assert.equal(state.holder, null);
  assert.equal(state.firstHolder, null);
  assert.equal(state.objectId, objectRecord.identity.objectId);
  assert.match(state.genesisHash, /^sha256:[a-f0-9]{64}$/);
});

test("one-original registry refuses a second original even for another Object-One record", async () => {
  const registry = createOriginalSealRegistry();
  const firstObject = await createObjectRecord();
  const secondObject = await createObjectRecord();
  await createOriginalSeal({ objectRecord: firstObject, registry, createdAt: T0 });
  await assert.rejects(
    createOriginalSeal({ objectRecord: secondObject, registry, createdAt: T0 }),
    /ORIGINAL_SEAL_ALREADY_REGISTERED/,
  );
  assert.equal(registry.getSnapshot().editionCount, 1);
});

test("published seal schema requires non-empty content on every interior region", async () => {
  const { readFile } = await import("node:fs/promises");
  const schema = JSON.parse(await readFile(new URL("../schemas/matumbo.object-seal.v1.schema.json", import.meta.url), "utf8"));
  const region = schema.properties.interiorRegions.items;
  assert.ok(region.required.includes("content"));
  assert.ok(region.required.includes("contentCount"));
  assert.ok(region.required.includes("empty"));
  assert.equal(region.properties.content.minItems, 1);
  assert.equal(region.properties.empty.const, false);
});

test("first holder can be claimed exactly once and is not replaceable", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, createdAt: T0 });
  const claimed = await seal.claimFirstHolder({ actor: "tumbo", at: T0 });
  assert.equal(claimed.status, "sealed");
  assert.equal(claimed.firstHolder, "tumbo");
  await assert.rejects(seal.claimFirstHolder({ actor: "mallory", at: T0 }), /ORIGINAL_ALREADY_HAS_FIRST_HOLDER/);
  assert.equal((await seal.getSnapshot()).holder, "tumbo");
});

test("only current holder can unseal or reseal", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, createdAt: T0 });
  await seal.claimFirstHolder({ actor: "tumbo", at: T0 });
  await assert.rejects(seal.unseal({ actor: "mallory", at: T0 }), /ONLY_CURRENT_HOLDER_CAN_UNSEAL/);
  const open = await seal.unseal({ actor: "tumbo", at: T0 });
  assert.equal(open.status, "unsealed");
  await assert.rejects(seal.unseal({ actor: "tumbo", at: T0 }), /ALREADY_UNSEALED/);
  const closed = await seal.seal({ actor: "tumbo", at: T0 });
  assert.equal(closed.status, "sealed");
});

test("ownership transfers require current holder and sealed lifecycle", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, createdAt: T0 });
  await seal.claimFirstHolder({ actor: "tumbo", at: T0 });
  await assert.rejects(seal.transfer({ actor: "mallory", toHolder: "alice", at: T0 }), /ONLY_CURRENT_HOLDER_CAN_TRANSFER/);
  await seal.unseal({ actor: "tumbo", at: T0 });
  await assert.rejects(seal.transfer({ actor: "tumbo", toHolder: "alice", at: T0 }), /SEAL_MUST_BE_CLOSED_BEFORE_TRANSFER/);
  await seal.seal({ actor: "tumbo", at: T0 });
  const moved = await seal.transfer({ actor: "tumbo", toHolder: "alice", at: T0 });
  assert.deepEqual(moved.transfer, { from: "tumbo", to: "alice" });
  assert.equal(moved.holder, "alice");
  assert.equal(moved.firstHolder, "tumbo");
  await assert.rejects(seal.transfer({ actor: "tumbo", toHolder: "bob", at: T0 }), /ONLY_CURRENT_HOLDER_CAN_TRANSFER/);
});

test("genesis identity and one-original title remain immutable and event chain verifies", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, title: "The Original", creator: "Tumbo", createdAt: T0 });
  await seal.claimFirstHolder({ actor: "tumbo", at: T0 });
  await seal.unseal({ actor: "tumbo", at: T0 });
  await seal.seal({ actor: "tumbo", at: T0 });
  const snapshot = await seal.getSnapshot();
  assert.equal(snapshot.title, "The Original");
  assert.equal(snapshot.editionCount, 1);
  assert.equal(snapshot.events.length, 3);
  assert.equal((await seal.verify()).ok, true);
  assert.throws(() => { snapshot.title = "Fake"; }, TypeError);
  assert.throws(() => { snapshot.interiorRegions[0].label = "Fake"; }, TypeError);
});

test("seal requires a fully validated canonical Object-One 3.1 record", async () => {
  await assert.rejects(createOriginalSeal({ objectRecord: { schema: "other", version: 1 } }));
  const objectRecord = await createObjectRecord();
  const tampered = { ...objectRecord, semanticSurface: { ...objectRecord.semanticSurface, ownerObjectId: "obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" } };
  await assert.rejects(createOriginalSeal({ objectRecord: tampered }));
});

test("interior has addressable ring, chamber and core regions bound to the seal", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, createdAt: T0 });
  const regions = seal.getInteriorRegions();
  assert.deepEqual(regions.map(region => region.regionId), ["seal:ring:outer", "seal:ring:inner", "seal:chamber", "seal:core"]);
  assert.equal(new Set(regions.map(region => region.regionId)).size, regions.length);
  assert.equal(regions.find(region => region.regionId === "seal:core").parentRegionId, "seal:chamber");
  assert.equal(seal.getRegion("seal:core").navigationTarget, "volume:original-core");
  assert.equal(seal.getRegion("empty-space"), null);
});

async function authorizedPair({
  role = "presenter", permissions = { inspect: true }, ttlMs = 5000,
  endpoint = "google-cast", binding = { method: "cast-platform", assurance: "platform-session" },
} = {}) {
  let now = Date.parse(T0);
  const owner = createSessionContract({ endpointRole: "owner", identity: "owner-1", cryptoProvider: webcrypto, now: () => now });
  const receiver = createSessionContract({ endpointRole: "receiver", identity: "receiver-1", cryptoProvider: webcrypto, now: () => now });
  const issued = await owner.issueSession({
    worldId: "world-1", worldVersion: "v1", receiverId: "receiver-1",
    endpoint, binding, role, permissions, ttlMs,
  });
  await receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
  const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
  const receiverProof = await receiver.createHandshakeProof(issued.session.sessionId, challenge);
  await owner.verifyHandshakeProof(issued.session.sessionId, challenge, receiverProof);
  const ownerProof = await owner.createHandshakeProof(issued.session.sessionId, challenge);
  await receiver.verifyHandshakeProof(issued.session.sessionId, challenge, ownerProof);
  const ack = await receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge);
  await owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, ack);
  return { owner, receiver, sessionId: issued.session.sessionId, advance(ms) { now += ms; } };
}

test("all four interior regions surface canonical information, six evidence records, deeds and nested objects", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, createdAt: T0 });
  await seal.claimFirstHolder({ actor: "tumbo", at: T0 });
  await seal.unseal({ actor: "tumbo", at: T0 });
  const sealSnapshot = await seal.getSnapshot();
  const interiors = await seal.getInteriorContent();
  assert.equal(sealSnapshot.interiorRegions.length, 4);
  assert.ok(sealSnapshot.interiorRegions.every(region => region.content.length > 0 && region.empty === false));
  assert.equal(interiors.length, 4);
  assert.ok(interiors.every(region => region.ownerObjectId === objectRecord.identity.objectId));
  assert.ok(interiors.every(region => region.contentCount > 0 && region.empty === false));
  const outer = interiors.find(region => region.regionId === "seal:ring:outer");
  assert.ok(outer.content.some(item => item.kind === "collectible-title"));
  assert.ok(outer.content.some(item => item.kind === "deed-index"));
  const inner = interiors.find(region => region.regionId === "seal:ring:inner");
  assert.deepEqual(inner.content.map(item => item.contentId), [
    "lens:writers", "lens:h2h", "lens:form", "lens:transitive", "lens:own-read", "lens:possession",
  ]);
  assert.equal(inner.content[0].value.value.author, "Tumbo");
  assert.equal(inner.content[5].value.value.possessionPct, 62);
  const chamber = interiors.find(region => region.regionId === "seal:chamber");
  assert.ok(chamber.content.find(item => item.contentId === "seal:ownership-history").value.some(event => event.kind === "first-holder-claimed"));
  assert.ok(chamber.content.find(item => item.contentId === "seal:nested-objects").value.some(item => item.kind === "nested-object-reference"));
  const core = interiors.find(region => region.regionId === "seal:core");
  assert.ok(core.content.some(item => item.kind === "immutable-genesis"));
  assert.ok(core.content.some(item => item.kind === "integrity-commitment"));
});

test("interior entry requires authenticated SessionContract inspect permission and emits a ViewContext snapshot", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, createdAt: T0 });
  const pair = await authorizedPair();
  const navigation = createObjectInteriorNavigation({ seal, sessionContract: pair.receiver, sessionId: pair.sessionId });
  const command = await pair.owner.createCommand(pair.sessionId, {
    commandId: "inspect-core-1",
    action: "view.inspect",
    payload: { objectId: objectRecord.identity.objectId, regionId: "seal:core" },
  });
  const view = await navigation.enter({ command, regionId: "seal:core" });
  assert.equal(view.objectId, objectRecord.identity.objectId);
  assert.equal(view.regionId, "seal:core");
  assert.equal(view.cameraMode, "independent-interior");
  assert.equal(view.viewRevision, 1);
  assert.equal(view.canonicalMutation, false);
  assert.ok(view.contentCount > 0);
  assert.ok(view.content.some(item => item.contentId === "seal:genesis" || item.contentId === "lens:writers"));
  assert.equal(navigation.getSnapshot().currentRegionId, "seal:core");
  assert.equal(navigation.exit().exited, true);
});

test("unauthorized interior commands, forged object IDs and empty-space targets are rejected", async () => {
  const objectRecord = await createObjectRecord();
  const seal = await newSeal({ objectRecord, createdAt: T0 });
  const pair = await authorizedPair();
  const navigation = createObjectInteriorNavigation({ seal, sessionContract: pair.receiver, sessionId: pair.sessionId });
  const forged = await pair.owner.createCommand(pair.sessionId, {
    commandId: "inspect-other-object",
    action: "view.inspect",
    payload: { objectId: "obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", regionId: "seal:core" },
  });
  await assert.rejects(navigation.enter({ command: forged, regionId: "seal:core" }), /INTERIOR_INSPECTION_COMMAND_REQUIRED/);
  await assert.rejects(navigation.enter({ command: { ...forged, sessionId: "other-session" }, regionId: "seal:core" }), /INTERIOR_INSPECTION_COMMAND_REQUIRED/);
  await assert.rejects(navigation.enter({ command: forged, regionId: "empty-space" }), /INTERIOR_REGION_NOT_FOUND/);
});

test("interior entry fails closed without an authorized SessionContract receiver", () => {
  assert.throws(() => createObjectInteriorNavigation({ seal: { getInteriorRegions() { return []; } } }), /SessionContract receiver authorization required/);
});

const interiorRegionIds = ["seal:ring:outer", "seal:ring:inner", "seal:chamber", "seal:core"];

test("real Cast and QR sessions authorize every Seal region without changing canonical state", async t => {
  for (const options of [
    { endpoint: "google-cast", binding: { method: "cast-platform", assurance: "platform-session" } },
    { endpoint: "projector", binding: { method: "qr-relay", assurance: "ephemeral-key-possession", relayAudience: "seal-test" } },
  ]) {
    await t.test(options.binding.method, async () => {
      const objectRecord = await createObjectRecord();
      const seal = await newSeal({ objectRecord, createdAt: T0 });
      const before = await seal.getSnapshot();
      const pair = await authorizedPair(options);
      const applied = [];
      const navigation = createObjectInteriorNavigation({ seal, sessionContract: pair.receiver, sessionId: pair.sessionId,
        viewContext: { applyInteriorSnapshot(view) { applied.push(view); } } });
      for (const [index, regionId] of interiorRegionIds.entries()) {
        const command = await pair.owner.createCommand(pair.sessionId, { commandId: `inspect-${index}`, action: "view.inspect",
          payload: { objectId: objectRecord.identity.objectId, regionId } });
        const view = await navigation.enter({ command, regionId });
        assert.equal(view.regionId, regionId);
        assert.equal(view.viewRevision, index + 1);
        assert.equal(applied.at(-1), view);
        assert.deepEqual(view.content, before.interiorRegions[index].content);
        assert.equal(view.canonicalMutation, false);
      }
      assert.equal(applied.length, interiorRegionIds.length);
      assert.deepEqual(await seal.getSnapshot(), before);
      assert.equal(seal.getCanonicalRecord(), objectRecord);
    });
  }
});

test("tampered commands and replays cannot change Seal navigation or consume a valid inspection", async t => {
  for (const regionId of interiorRegionIds) {
    await t.test(regionId, async () => {
      const objectRecord = await createObjectRecord();
      const seal = await newSeal({ objectRecord, createdAt: T0 });
      const pair = await authorizedPair();
      const applied = [];
      const navigation = createObjectInteriorNavigation({ seal, sessionContract: pair.receiver, sessionId: pair.sessionId,
        viewContext: { applyInteriorSnapshot(view) { applied.push(view); } } });
      const before = navigation.getSnapshot();
      const command = await pair.owner.createCommand(pair.sessionId, { commandId: "inspect-valid", action: "view.inspect",
        payload: { objectId: objectRecord.identity.objectId, regionId } });
      const otherRegionId = interiorRegionIds.find(id => id !== regionId);
      const badProof = (command.proof.startsWith("0") ? "1" : "0") + command.proof.slice(1);
      for (const [candidate, target, reason] of [
        [{ ...command, proof: badProof }, regionId, /COMMAND_AUTHENTICATION_FAILED/],
        [{ ...command, worldId: "other-world" }, regionId, /COMMAND_WORLD_MISMATCH/],
        [{ ...command, worldVersion: "other-version" }, regionId, /COMMAND_WORLD_MISMATCH/],
        [{ ...command, receiverId: "other-receiver" }, regionId, /COMMAND_RECEIVER_MISMATCH/],
        [{ ...command, payload: { ...command.payload, regionId: otherRegionId } }, otherRegionId, /COMMAND_AUTHENTICATION_FAILED/],
      ]) {
        await assert.rejects(navigation.enter({ command: candidate, regionId: target }), reason);
        assert.deepEqual(navigation.getSnapshot(), before);
        assert.equal(applied.length, 0);
      }
      const view = await navigation.enter({ command, regionId });
      assert.equal(view.viewRevision, 1);
      assert.equal(applied.length, 1);
      const accepted = navigation.getSnapshot();
      await assert.rejects(navigation.enter({ command, regionId }), /COMMAND_SEQUENCE_INVALID/);
      assert.deepEqual(navigation.getSnapshot(), accepted);
      assert.equal(applied.length, 1);
    });
  }
});

test("session expiry and authenticated revocation preserve the last accepted Seal view", async t => {
  for (const state of ["expired", "revoked"]) {
    for (const regionId of interiorRegionIds) {
      await t.test(`${state}: ${regionId}`, async () => {
        const objectRecord = await createObjectRecord();
        const seal = await newSeal({ objectRecord, createdAt: T0 });
        const pair = await authorizedPair({ ttlMs: 5000 });
        const navigation = createObjectInteriorNavigation({ seal, sessionContract: pair.receiver, sessionId: pair.sessionId });
        pair.advance(4999);
        const first = await pair.owner.createCommand(pair.sessionId, { commandId: "before-invalidation", action: "view.inspect",
          payload: { objectId: objectRecord.identity.objectId, regionId: "seal:ring:outer" } });
        await navigation.enter({ command: first, regionId: "seal:ring:outer" });
        const pending = await pair.owner.createCommand(pair.sessionId, { commandId: "after-invalidation", action: "view.inspect",
          payload: { objectId: objectRecord.identity.objectId, regionId } });
        const before = navigation.getSnapshot();
        if (state === "expired") pair.advance(1);
        else await pair.receiver.applyRevocationNotice(await pair.owner.createRevocationNotice(pair.sessionId));
        await assert.rejects(navigation.enter({ command: pending, regionId }), state === "expired" ? /SESSION_EXPIRED/ : /SESSION_REVOKED/);
        assert.deepEqual(navigation.getSnapshot(), before);
      });
    }
  }
});

test("a view-only session cannot acquire Seal inspection by changing a signed action", async t => {
  for (const regionId of interiorRegionIds) {
    await t.test(regionId, async () => {
      const objectRecord = await createObjectRecord();
      const seal = await newSeal({ objectRecord, createdAt: T0 });
      const pair = await authorizedPair({ role: "viewer", permissions: { inspect: false } });
      const navigation = createObjectInteriorNavigation({ seal, sessionContract: pair.receiver, sessionId: pair.sessionId });
      const before = navigation.getSnapshot();
      const payload = { objectId: objectRecord.identity.objectId, regionId };
      await assert.rejects(pair.owner.createCommand(pair.sessionId, { commandId: "inspection-denied", action: "view.inspect", payload }), /COMMAND_PERMISSION_DENIED/);
      const viewCommand = await pair.owner.createCommand(pair.sessionId, { commandId: "view-only", action: "view.snapshot", payload });
      await assert.rejects(navigation.enter({ command: { ...viewCommand, action: "view.inspect" }, regionId }), /COMMAND_PERMISSION_DENIED/);
      assert.deepEqual(navigation.getSnapshot(), before);
    });
  }
});
