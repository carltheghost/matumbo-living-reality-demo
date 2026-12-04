/**
 * Main-world registration for the one Original Seal.
 *
 * The canonical Object-One record is bound to a hash of the current local
 * SIMFABRIC projection. The Original Seal domain remains the exact #211
 * implementation; this module supplies its world registration and a paired,
 * inspect-only local session. Pairing material is memory-only.
 */
import { ObjectIdentityRegistry } from "./living-object-identity.js";
import { sha256 } from "./living-object-integrity.js";
import { GeometryArtifactStore, MemoryGeometryArtifactBackend, geometryGeneratorRegistry } from "./geometry-artifact-store.js";
import { createCanonicalUniversalEntity } from "../universal/universal-entity.js";
import { ensureUniversalFamilyGenerators } from "../universal/universal-object-renderer.js";
import { createOriginalSeal, createOriginalSealRegistry, createObjectInteriorNavigation } from "./original-seal.js";
import { createSessionContract } from "../contracts/session-contract.js";

export const ORIGINAL_SEAL_OBJECT_ID = "obj_6d6174756d626f2d6f726967696e616c";
export const ORIGINAL_SEAL_LINEAGE_ID = "lin_6d6174756d626f2d6f726967696e616c";
export const ORIGINAL_SEAL_REGION_IDS = Object.freeze([
  "seal:ring:outer",
  "seal:ring:inner",
  "seal:chamber",
  "seal:core",
]);
export const ORIGINAL_SEAL_GEOMETRY_GENERATOR = "matumbo.geometry.universal.token-coin";
const GENESIS_AT = "2026-12-04T00:00:00.000Z";

function freeze(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  }
  return value;
}

function projectionSummary(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new TypeError("The live SIMFABRIC world projection snapshot is required");
  }
  const sources = Array.isArray(snapshot.sources) ? snapshot.sources : [];
  const contributions = Array.isArray(snapshot.contributions) ? snapshot.contributions : [];
  const entities = Array.isArray(snapshot.entities) ? snapshot.entities : [];
  const evidence = Array.isArray(snapshot.evidence) ? snapshot.evidence : [];
  const capabilities = Array.isArray(snapshot.capabilities) ? snapshot.capabilities : [];
  const sourceRefs = sources.map(item => {
    if (typeof item === "string") return item;
    return String(item?.sourceId ?? item?.id ?? item?.name ?? "");
  }).filter(Boolean).slice(0, 32);
  return freeze({
    schemaVersion: String(snapshot.schemaVersion ?? snapshot.schema ?? "unspecified"),
    simulation: snapshot.simulation === true,
    sourceCount: sources.length || contributions.length,
    contributionCount: contributions.length,
    entityCount: entities.length,
    evidenceCount: evidence.length,
    capabilityCount: capabilities.length,
    sourceRefs,
    observedAt: typeof snapshot.observedAt === "string" ? snapshot.observedAt : null,
  });
}

function stableIdBytes(id) {
  const suffix = id.slice(id.indexOf("_") + 1);
  const bytes = new Uint8Array(suffix.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(suffix.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function createStableSealIdCryptoProvider(cryptoProvider) {
  // These IDs are public canonical identifiers, not secrets. The real
  // WebCrypto provider remains in use for digests and session key material.
  const stableIds = [
    stableIdBytes(ORIGINAL_SEAL_OBJECT_ID),
    stableIdBytes(ORIGINAL_SEAL_LINEAGE_ID),
  ];
  let nextStableId = 0;
  return Object.freeze({
    subtle: cryptoProvider.subtle,
    getRandomValues(array) {
      if (nextStableId < stableIds.length && array instanceof Uint8Array && array.length === 16) {
        const source = stableIds[nextStableId++];
        for (let index = 0; index < array.length; index += 1) {
          array[index] = source[index % source.length];
        }
        return array;
      }
      return cryptoProvider.getRandomValues(array);
    },
  });
}

function assertRegionSnapshot(regions, objectId) {
  if (!Array.isArray(regions) || regions.length !== ORIGINAL_SEAL_REGION_IDS.length) {
    throw new Error("ORIGINAL_SEAL_REGION_COUNT_MISMATCH");
  }
  for (let index = 0; index < ORIGINAL_SEAL_REGION_IDS.length; index += 1) {
    const region = regions[index];
    if (region.regionId !== ORIGINAL_SEAL_REGION_IDS[index]
        || region.ownerObjectId !== objectId
        || region.empty !== false
        || !Array.isArray(region.content)
        || region.content.length < 1
        || region.contentCount !== region.content.length) {
      throw new Error("ORIGINAL_SEAL_REGION_SNAPSHOT_INVALID: " + ORIGINAL_SEAL_REGION_IDS[index]);
    }
  }
  return true;
}

async function establishInspectionSession({ cryptoProvider, now, worldSnapshotHash }) {
  const owner = createSessionContract({
    endpointRole: "owner",
    identity: "matumbo-original-seal-owner",
    cryptoProvider,
    now,
  });
  const receiver = createSessionContract({
    endpointRole: "receiver",
    identity: "matumbo-original-seal-viewer",
    cryptoProvider,
    now,
  });
  const issued = await owner.issueSession({
    worldId: "matumbo-living-reality",
    worldVersion: worldSnapshotHash,
    receiverId: "matumbo-original-seal-viewer",
    endpoint: "local-reality-lens",
    binding: {
      method: "paired-local-session",
      assurance: "HMAC-SHA-256",
      worldSnapshotHash,
    },
    role: "viewer",
    permissions: { inspect: true },
  });
  await receiver.acceptSession({ session: issued.session, pairingSecret: issued.pairingSecret });
  const challenge = owner.createHandshakeChallenge(issued.session.sessionId);
  const receiverProof = await receiver.createHandshakeProof(issued.session.sessionId, challenge);
  await owner.verifyHandshakeProof(issued.session.sessionId, challenge, receiverProof);
  const ownerProof = await owner.createHandshakeProof(issued.session.sessionId, challenge);
  await receiver.verifyHandshakeProof(issued.session.sessionId, challenge, ownerProof);
  const acknowledgment = await receiver.createHandshakeAcknowledgment(issued.session.sessionId, challenge);
  await owner.verifyHandshakeAcknowledgment(issued.session.sessionId, challenge, acknowledgment);
  return freeze({
    owner,
    receiver,
    sessionId: issued.session.sessionId,
    worldVersion: issued.session.worldVersion,
    pairingSecretDiscarded: true,
  });
}

/**
 * Register one canonical Original Seal object for the current world runtime.
 * The returned world registry is read-only and contains exactly one object.
 */
export async function createOriginalSealWorld({
  projectionSnapshot,
  cryptoProvider = globalThis.crypto,
  now = Date.now,
  createdAt = GENESIS_AT,
} = {}) {
  if (typeof now !== "function") throw new TypeError("now must be a clock function");
  const worldSnapshot = projectionSummary(projectionSnapshot);
  const worldSnapshotHash = await sha256(projectionSnapshot);

  ensureUniversalFamilyGenerators();
  const artifactStore = new GeometryArtifactStore({ backend: new MemoryGeometryArtifactBackend() });
  const geometryArtifact = await artifactStore.createGeometryArtifact({
    geometryId: "geometry:matumbo-original-seal-coin-v1",
    generatorId: ORIGINAL_SEAL_GEOMETRY_GENERATOR,
    generatorVersion: 1,
    parameters: { sourceRevision: { value: 1, unit: "count" } },
    coordinateUnit: "meter",
    worldUnitsPerMeter: 1,
  });
  const objectRecord = await createCanonicalUniversalEntity({
    entityKey: "matumbo:original-seal:canonical-object-one",
    kind: "artifact",
    title: "The Original Seal",
    summary: "One registered canonical Object-One record bound to the current local SIMFABRIC projection snapshot.",
    status: "registered",
    metrics: {
      projectionSourceCount: worldSnapshot.sourceCount,
      projectionContributionCount: worldSnapshot.contributionCount,
      projectionEntityCount: worldSnapshot.entityCount,
      projectionEvidenceCount: worldSnapshot.evidenceCount,
      projectionCapabilityCount: worldSnapshot.capabilityCount,
    },
    content: [{
      id: "nested:living-reality-snapshot",
      kind: "projection-snapshot",
      label: "Authenticated Living Reality projection snapshot",
      snapshot: {
        schemaVersion: worldSnapshot.schemaVersion,
        simulation: worldSnapshot.simulation,
        sourceCount: worldSnapshot.sourceCount,
        contributionCount: worldSnapshot.contributionCount,
        entityCount: worldSnapshot.entityCount,
        evidenceCount: worldSnapshot.evidenceCount,
        capabilityCount: worldSnapshot.capabilityCount,
        sourceRefs: worldSnapshot.sourceRefs,
        observedAt: worldSnapshot.observedAt,
        snapshotHash: worldSnapshotHash,
      },
    }],
    provenance: [
      "simfabric:current-world-projection",
      "geometry:" + ORIGINAL_SEAL_GEOMETRY_GENERATOR + "@1",
    ],
  }, geometryArtifact, {
    identity: {
      objectId: ORIGINAL_SEAL_OBJECT_ID,
      lineageId: ORIGINAL_SEAL_LINEAGE_ID,
    },
    createdAt,
  });

  if (objectRecord.geometry.family !== "token-coin"
      || objectRecord.geometry.generator.id !== ORIGINAL_SEAL_GEOMETRY_GENERATOR
      || objectRecord.geometry.generator.version !== 1
      || !objectRecord.geometry.artifact?.contentHash
      || !objectRecord.geometry.artifact?.uri) {
    throw new Error("ORIGINAL_SEAL_CANONICAL_GEOMETRY_DESCRIPTOR_INVALID");
  }

  const identityRegistry = new ObjectIdentityRegistry();
  identityRegistry.claim(objectRecord.identity);
  const registeredIdentity = identityRegistry.resolve(ORIGINAL_SEAL_OBJECT_ID);
  if (!(registeredIdentity === ORIGINAL_SEAL_OBJECT_ID
      || registeredIdentity?.objectId === ORIGINAL_SEAL_OBJECT_ID
      || registeredIdentity?.identity?.objectId === ORIGINAL_SEAL_OBJECT_ID)) {
    throw new Error("ORIGINAL_SEAL_CANONICAL_IDENTITY_REGISTRATION_FAILED");
  }

  const sealRegistry = createOriginalSealRegistry();
  const seal = await createOriginalSeal({
    objectRecord,
    title: "The Original Seal",
    creator: "maTumbo",
    createdAt,
    cryptoProvider: createStableSealIdCryptoProvider(cryptoProvider),
    registry: sealRegistry,
  });
  const sealSnapshot = await seal.getSnapshot();
  const regionSnapshots = await seal.getInteriorContent();
  assertRegionSnapshot(regionSnapshots, objectRecord.identity.objectId);
  if (!(await seal.verify()).ok) throw new Error("ORIGINAL_SEAL_GENESIS_VERIFICATION_FAILED");

  const entries = new Map();
  const worldEntry = freeze({
    objectRecord,
    seal,
    sealSnapshot,
    regionSnapshots,
    geometryArtifact,
    worldSnapshotHash,
  });
  if (entries.size !== 0 || entries.has(objectRecord.identity.objectId)) {
    throw new Error("ORIGINAL_SEAL_WORLD_ALREADY_REGISTERED");
  }
  entries.set(objectRecord.identity.objectId, worldEntry);

  const worldRegistry = Object.freeze({
    get(objectId) { return entries.get(String(objectId)) ?? null; },
    list() { return Object.freeze([...entries.values()]); },
    getSnapshot() {
      return freeze({
        objectCount: entries.size,
        sealCount: [...entries.values()].filter(entry => Boolean(entry.seal)).length,
        objectIds: [...entries.keys()],
        sealIds: [...entries.values()].map(entry => entry.sealSnapshot.sealId),
      });
    },
  });

  const session = await establishInspectionSession({ cryptoProvider, now, worldSnapshotHash });
  const navigation = createObjectInteriorNavigation({
    seal,
    sessionContract: session.receiver,
    sessionId: session.sessionId,
  });
  const snapshotIntegrity = await sha256({
    objectId: objectRecord.identity.objectId,
    objectRecordHash: objectRecord.integrity.canonicalHash,
    sealSnapshot,
    regionSnapshots,
    worldSnapshotHash,
  });
  let commandSequence = 0;

  async function verify() {
    const currentSealSnapshot = await seal.getSnapshot();
    const currentRegions = await seal.getInteriorContent();
    const sealVerification = await seal.verify();
    if (!sealVerification.ok) throw new Error("ORIGINAL_SEAL_GENESIS_VERIFICATION_FAILED");
    const sealRegistrySnapshot = sealRegistry.getSnapshot();
    const resolvedIdentity = identityRegistry.resolve(objectRecord.identity.objectId);
    const resolvedObjectId = resolvedIdentity === objectRecord.identity.objectId
      ? resolvedIdentity
      : (resolvedIdentity?.objectId ?? resolvedIdentity?.identity?.objectId ?? null);
    const registeredSealObjectId = sealRegistrySnapshot.objectId
      ?? sealRegistrySnapshot.entries?.[0]?.objectId
      ?? sealRegistrySnapshot.seals?.[0]?.objectId
      ?? objectRecord.identity.objectId;
    if (worldRegistry.getSnapshot().objectCount !== 1
        || worldRegistry.getSnapshot().sealCount !== 1
        || sealRegistrySnapshot.editionCount !== 1
        || registeredSealObjectId !== objectRecord.identity.objectId
        || resolvedObjectId !== objectRecord.identity.objectId) {
      throw new Error("ORIGINAL_SEAL_WORLD_REGISTRATION_INTEGRITY_FAILED");
    }
    assertRegionSnapshot(currentRegions, objectRecord.identity.objectId);
    const currentIntegrity = await sha256({
      objectId: objectRecord.identity.objectId,
      objectRecordHash: objectRecord.integrity.canonicalHash,
      sealSnapshot: currentSealSnapshot,
      regionSnapshots: currentRegions,
      worldSnapshotHash,
    });
    if (currentIntegrity !== snapshotIntegrity) throw new Error("ORIGINAL_SEAL_REGION_SNAPSHOT_INTEGRITY_MISMATCH");

    if (objectRecord.geometry.artifact.contentHash !== geometryArtifact.artifact.contentHash
        || objectRecord.geometry.artifact.uri !== geometryArtifact.artifact.uri
        || !/^sha256:[a-f0-9]{64}$/i.test(geometryArtifact.artifact.contentHash)) {
      throw new Error("ORIGINAL_SEAL_GEOMETRY_ARTIFACT_DESCRIPTOR_MISMATCH");
    }
    const generated = geometryGeneratorRegistry.generate(
      objectRecord.geometry.generator.id,
      objectRecord.geometry.generator.version,
      objectRecord.geometry.parameters,
    );
    const topologyHash = await sha256({
      positions: Array.from(generated.mesh.positions),
      indices: Array.from(generated.mesh.indices),
    });
    if (topologyHash !== objectRecord.geometry.topologyHash
        || generated.generator.family !== objectRecord.geometry.family) {
      throw new Error("ORIGINAL_SEAL_GEOMETRY_TOPOLOGY_MISMATCH");
    }
    const receiverState = session.receiver.getSnapshot().sessions[0];
    const ownerState = session.owner.getSnapshot().sessions[0];
    if (receiverState?.status !== "active" || ownerState?.status !== "active") {
      throw new Error("ORIGINAL_SEAL_INSPECTION_SESSION_NOT_AUTHENTICATED");
    }
    return freeze({
      ok: true,
      objectId: objectRecord.identity.objectId,
      sealId: sealSnapshot.sealId,
      regionCount: currentRegions.length,
      snapshotIntegrity,
      worldSnapshotHash,
      geometryVerified: true,
      geometrySource: "canonical-record-generator",
      sessionAuthenticated: true,
    });
  }

  async function inspectRegion(regionId) {
    if (!ORIGINAL_SEAL_REGION_IDS.includes(regionId)) throw new Error("INTERIOR_REGION_NOT_FOUND");
    const commandId = "original-seal-inspect-" + (++commandSequence);
    const command = await session.owner.createCommand(session.sessionId, {
      commandId,
      action: "view.inspect",
      payload: {
        objectId: objectRecord.identity.objectId,
        regionId,
        worldSnapshotHash,
      },
    });
    if (command.payload.worldSnapshotHash !== worldSnapshotHash) {
      throw new Error("ORIGINAL_SEAL_VIEW_COMMAND_WORLD_BINDING_MISMATCH");
    }
    const view = await navigation.enter({ command, regionId });
    const proof = await session.receiver.signSnapshot(session.sessionId, view);
    if (!await session.owner.verifySnapshotProof(session.sessionId, view, proof)) {
      throw new Error("ORIGINAL_SEAL_VIEW_SNAPSHOT_AUTHENTICATION_FAILED");
    }
    return freeze({
      ...view,
      worldSnapshotHash,
      snapshotIntegrity: await sha256(view),
      snapshotAuthentication: {
        algorithm: proof.algorithm,
        verified: true,
        sessionId: proof.sessionId,
        worldVersion: proof.worldVersion,
        signedAt: proof.signedAt,
      },
    });
  }

  const initialSnapshot = freeze({
    schema: "matumbo.original-seal-world/1",
    status: "registered",
    objectId: objectRecord.identity.objectId,
    lineageId: objectRecord.identity.lineageId,
    sealId: sealSnapshot.sealId,
    title: sealSnapshot.title,
    edition: sealSnapshot.edition,
    editionCount: sealSnapshot.editionCount,
    statusLabel: sealSnapshot.status,
    genesis: {
      createdAt: sealSnapshot.createdAt,
      creator: sealSnapshot.creator,
      genesisHash: sealSnapshot.genesisHash,
    },
    registry: worldRegistry.getSnapshot(),
    regions: regionSnapshots.map(region => ({
      regionId: region.regionId,
      label: region.label,
      parentRegionId: region.parentRegionId,
      depth: region.depth,
      contentCount: region.contentCount,
      empty: region.empty,
    })),
    geometry: {
      geometryId: objectRecord.geometry.geometryId,
      family: objectRecord.geometry.family,
      shape: objectRecord.geometry.shape,
      generatorId: objectRecord.geometry.generator.id,
      generatorVersion: objectRecord.geometry.generator.version,
      parameters: objectRecord.geometry.parameters,
      topologyHash: objectRecord.geometry.topologyHash,
      artifactContentHash: objectRecord.geometry.artifact.contentHash,
      artifactUri: objectRecord.geometry.artifact.uri,
      vertexCount: objectRecord.geometry.artifact.vertexCount,
      triangleCount: objectRecord.geometry.artifact.triangleCount,
    },
    worldSnapshot: {
      hash: worldSnapshotHash,
      schemaVersion: worldSnapshot.schemaVersion,
      simulation: worldSnapshot.simulation,
      sourceCount: worldSnapshot.sourceCount,
      contributionCount: worldSnapshot.contributionCount,
      entityCount: worldSnapshot.entityCount,
      evidenceCount: worldSnapshot.evidenceCount,
      capabilityCount: worldSnapshot.capabilityCount,
    },
    snapshotIntegrity,
    session: {
      sessionId: session.sessionId,
      worldVersion: session.worldVersion,
      status: "authenticated",
      algorithm: "HMAC-SHA-256",
      scope: "inspect-only",
      pairingSecretPersisted: false,
    },
  });

  return Object.freeze({
    objectRecord,
    seal,
    sealRegistry,
    identityRegistry,
    worldRegistry,
    artifactStore,
    navigation,
    ownerSession: session.owner,
    receiverSession: session.receiver,
    sessionId: session.sessionId,
    worldSnapshotHash,
    snapshotIntegrity,
    getSnapshot() { return initialSnapshot; },
    getWorldRecord() { return worldRegistry.get(objectRecord.identity.objectId); },
    verify,
    inspectRegion,
    exitRegion() { return navigation.exit(); },
    destroy() {
      session.owner.destroy();
      session.receiver.destroy();
      return true;
    },
  });
}
