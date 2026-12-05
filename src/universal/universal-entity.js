import { sha256 } from "../domains/living-object-integrity.js";
import { stableHash } from "../domains/surface-semantic-field.js";
import { adaptLegacyIdentity, createObjectId, createLineageId } from "../domains/living-object-identity.js";

export const UNIVERSAL_ENTITY_SCHEMA = "matumbo.universal-entity";
export const UNIVERSAL_ENTITY_VERSION = 1;

export const ENTITY_KINDS = Object.freeze([
  "contract",
  "slip",
  "contractor",
  "person",
  "pool",
  "position",
  "proof",
  "ledger",
  "room",
  "message",
  "bot",
  "treasury",
  "market",
  "event",
  "artifact",
  "token",
  "gateway",
  "media",
  "generic",
]);

export const GEOMETRY_FAMILIES = Object.freeze([
  "contract-shell",
  "slip-capsule",
  "person-vessel",
  "pool-ring",
  "position-spire",
  "proof-crystal",
  "ledger-block",
  "room-shell",
  "message-fold",
  "bot-orb",
  "treasury-vault",
  "market-ring",
  "event-orb",
  "artifact-stone",
  "token-coin",
  "gateway-ring",
  "media-orb",
  "generic-body",
]);

const FEATURE_KIND = Object.freeze({
  "contracts": "contract",
  "contract-atelier": "contract",
  "paycore": "ledger",
  "ledger": "ledger",
  "t402": "gateway",
  "asset-token": "token",
  "asset-market": "market",
  "launch-distribution": "event",
  "person": "person",
  "rooms": "room",
  "social-explorer": "room",
  "social-mirror": "media",
  "youtube": "media",
  "agent": "bot",
  "neural-mesh": "bot",
  "muse-agent": "bot",
  "bot-plaza": "bot",
  "luna-companion": "person",
  "picture-matter": "artifact",
  "nft-atelier": "artifact",
  "wardrobe-atelier": "artifact",
  "white-paper": "artifact",
  "gesture-lens": "artifact",
  "gateway": "gateway",
  "world-events": "event",
  "sports-events": "event",
  "multi-sport-events": "event",
  "arena": "event",
  "chess": "event",
  "web-ai": "bot",
  "academy": "artifact",
  "projections": "gateway",
  "reality-lens": "gateway",
  "block-world": "artifact",
  "runtime-sync": "gateway",
  "migration": "gateway",
});

const GROUP_KIND = Object.freeze({
  system: "artifact",
  identity: "person",
  social: "room",
  media: "media",
  simulation: "contract",
  creative: "artifact",
  intelligence: "bot",
  knowledge: "artifact",
  interface: "gateway",
  world: "event",
  sport: "event",
  play: "event",
});

const KIND_GEOMETRY = Object.freeze({
  contract: "contract-shell",
  slip: "slip-capsule",
  contractor: "person-vessel",
  person: "person-vessel",
  pool: "pool-ring",
  position: "position-spire",
  proof: "proof-crystal",
  ledger: "ledger-block",
  room: "room-shell",
  message: "message-fold",
  bot: "bot-orb",
  treasury: "treasury-vault",
  market: "market-ring",
  event: "event-orb",
  artifact: "artifact-stone",
  token: "token-coin",
  gateway: "gateway-ring",
  media: "media-orb",
  generic: "generic-body",
});

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number(value) || 0));

function freeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) freeze(item);
  return value;
}

// Domain records remain caller-owned and mutable. Freeze only detached copies.
function copyData(value, seen = new Map()) {
  if (!value || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  const copy = Array.isArray(value) ? [] : {};
  seen.set(value, copy);
  for (const [key, item] of Object.entries(value)) copy[key] = copyData(item, seen);
  return copy;
}

function deterministic01(seed) {
  return stableHash(String(seed)) / 0xffffffff;
}

function safeScalar(value, fallback = "") {
  return value == null ? fallback : typeof value === "object" ? JSON.stringify(value) : String(value);
}

function normalizeMetrics(metrics = {}) {
  const result = {};
  for (const [key, value] of Object.entries(metrics)) {
    if (typeof value === "number" && Number.isFinite(value)) result[key] = value;
    else if (typeof value === "string" || typeof value === "boolean") result[key] = value;
  }
  return result;
}

function normalizeRelations(relations = []) {
  return [...new Set((Array.isArray(relations) ? relations : []).map(String).filter(Boolean))].slice(0, 16);
}

function defaultStateForKind(kind) {
  if (kind === "contract") return "draft";
  if (kind === "slip") return "attached";
  if (kind === "proof") return "verified";
  if (kind === "ledger") return "balanced";
  if (kind === "pool") return "open";
  if (kind === "bot") return "advisory";
  if (kind === "event") return "observed";
  return "live";
}

export function geometryFamilyForKind(kind) {
  const resolved = ENTITY_KINDS.includes(kind) ? kind : "generic";
  return KIND_GEOMETRY[resolved] ?? KIND_GEOMETRY.generic;
}

export function inferEntityKind(input = {}) {
  const explicit = String(input.kind ?? input.type ?? "").toLowerCase();
  if (ENTITY_KINDS.includes(explicit)) return explicit;
  const featureId = String(input.featureId ?? input.id ?? "").toLowerCase();
  if (FEATURE_KIND[featureId]) return FEATURE_KIND[featureId];
  const group = String(input.group ?? "").toLowerCase();
  return GROUP_KIND[group] ?? "generic";
}

const CANONICAL_REQUIRED_KEYS = Object.freeze([
  "schema", "version", "identity", "revision", "transform", "geometry",
  "semanticSurface", "information", "liveState", "settlementCapsule",
  "lifecycle", "presentation", "actions", "concurrency", "integrity",
]);

export async function assertCanonicalUniversalEntity(record, { verifyHashes = true } = {}) {
  const fail = (code) => { throw new TypeError(code); };
  const object = value => value && typeof value === "object" && !Array.isArray(value);
  const has = (value, keys) => object(value) && keys.every(key => Object.hasOwn(value, key));
  const exact = (value, keys) => has(value, keys) && Object.keys(value).length === keys.length;
  const finite = value => typeof value === "number" && Number.isFinite(value);
  if (!exact(record, CANONICAL_REQUIRED_KEYS)
      || record.schema !== "matumbo.living-object" || record.version !== "3.1") {
    fail("CANONICAL_LIVING_OBJECT_3_1_REQUIRED");
  }
  const identity = record.identity;
  if (!exact(identity, ["objectId", "lineageId", "kind", "createdAt", "parentObjectId", "lineageRole"])
      || !/^obj_[0-9a-f]{32}$/.test(identity.objectId ?? "")
      || !/^lin_[0-9a-f]{32}$/.test(identity.lineageId ?? "")
      || typeof identity.kind !== "string" || !identity.kind
      || !Number.isFinite(Date.parse(identity.createdAt))
      || !["root", "child", "transformed-information"].includes(identity.lineageRole)
      || !(identity.parentObjectId === null || typeof identity.parentObjectId === "string")
      || (identity.lineageRole === "root" && identity.parentObjectId !== null)
      || (identity.lineageRole !== "root" && !identity.parentObjectId)) {
    fail("CANONICAL_LIVING_OBJECT_IDENTITY_INVALID");
  }
  const revision = record.revision;
  if (!exact(revision, ["aggregate", "information", "surface", "live", "settlement"])
      || Object.values(revision).some(value => !Number.isSafeInteger(value) || value < 0)) {
    fail("CANONICAL_LIVING_OBJECT_REVISION_INVALID");
  }
  const transform = record.transform;
  if (!exact(transform, ["position", "rotation", "rotationUnit", "scale", "scaleUnit", "unit", "revision"])
      || transform.unit !== "world-unit" || transform.rotationUnit !== "dimensionless"
      || transform.scaleUnit !== "dimensionless" || !Number.isSafeInteger(transform.revision)
      || !has(transform.position, ["x", "y", "z"])
      || !["x", "y", "z"].every(axis => finite(transform.position[axis]))
      || !has(transform.scale, ["x", "y", "z"])
      || !["x", "y", "z"].every(axis => finite(transform.scale[axis]) && transform.scale[axis] > 0)
      || !has(transform.rotation, ["x", "y", "z", "w"])
      || !["x", "y", "z", "w"].every(axis => finite(transform.rotation[axis]))
      || Math.abs(Math.hypot(transform.rotation.x, transform.rotation.y, transform.rotation.z, transform.rotation.w) - 1) > 1e-9) {
    fail("CANONICAL_LIVING_OBJECT_TRANSFORM_INVALID");
  }
  const geometry = record.geometry;
  const artifact = geometry?.artifact;
  if (!exact(geometry, ["schema", "version", "geometryId", "family", "shape", "generator", "parameters", "artifact", "revision", "topologyRevision", "topologyHash", "shapeChangePolicy"])
      || geometry.schema !== "matumbo.geometry" || geometry.version !== 1
      || !GEOMETRY_FAMILIES.includes(geometry.family)
      || typeof geometry.geometryId !== "string" || !geometry.geometryId
      || typeof geometry.shape !== "string" || !geometry.shape
      || !exact(geometry.generator, ["id", "version"]) || typeof geometry.generator.id !== "string"
      || !Number.isSafeInteger(geometry.generator.version) || geometry.generator.version < 1
      || !object(geometry.parameters)
      || !exact(artifact, ["format", "mediaType", "contentHash", "uri", "byteLength", "coordinateUnit", "worldUnitsPerMeter", "storage", "vertexCount", "triangleCount"])
      || artifact.format !== "glb" || artifact.mediaType !== "model/gltf-binary"
      || artifact.storage !== "content-addressed" || artifact.coordinateUnit !== "meter"
      || !/^sha256:[a-f0-9]{64}$/.test(artifact.contentHash ?? "")
      || artifact.uri !== "cas://sha256/" + artifact.contentHash.slice(7)
      || !Number.isSafeInteger(artifact.byteLength) || artifact.byteLength < 1
      || !Number.isSafeInteger(artifact.vertexCount) || artifact.vertexCount < 3
      || !Number.isSafeInteger(artifact.triangleCount) || artifact.triangleCount < 1
      || !finite(artifact.worldUnitsPerMeter) || artifact.worldUnitsPerMeter <= 0
      || !/^sha256:[a-f0-9]{64}$/.test(geometry.topologyHash ?? "")
      || geometry.shapeChangePolicy !== "transform") {
    fail("CANONICAL_LIVING_OBJECT_GEOMETRY_INVALID");
  }
  const order = ["lens:writers", "lens:h2h", "lens:form", "lens:transitive", "lens:own-read", "lens:possession"];
  const surface = record.semanticSurface;
  if (!exact(surface, ["ownerObjectId", "revision", "evidenceSectionOrder", "layout", "regions"])
      || surface.ownerObjectId !== identity.objectId
      || !Number.isSafeInteger(surface.revision) || surface.revision < 0
      || JSON.stringify(surface.evidenceSectionOrder) !== JSON.stringify(order)
      || !exact(surface.layout, ["policy", "version", "geometryFamily", "status"])
      || surface.layout.policy !== "topology-ranked-six-section"
      || surface.layout.geometryFamily !== geometry.family
      || !Number.isSafeInteger(surface.layout.version) || surface.layout.version < 1
      || !["resolved", "partial", "unresolved"].includes(surface.layout.status)
      || !Array.isArray(surface.regions)) {
    fail("CANONICAL_LIVING_OBJECT_SURFACE_INVALID");
  }
  const regionIds = surface.regions.map(region => region?.regionId);
  if (new Set(regionIds).size !== regionIds.length || JSON.stringify(regionIds) !== JSON.stringify(order)) {
    fail("CANONICAL_LIVING_OBJECT_SIX_REGIONS_INVALID");
  }
  for (const id of order) {
    const region = surface.regions.find(item => item.regionId === id);
    if (!has(region, ["regionId", "ownerObjectId", "sectionId", "contentKey", "kind", "label", "value", "action", "topologyAnchor", "anchorStatus", "status", "transformedToObjectId"])
        || region.ownerObjectId !== identity.objectId || region.sectionId !== id
        || region.status !== "active" || typeof region.contentKey !== "string"
        || !region.contentKey) fail("CANONICAL_LIVING_OBJECT_REGION_INVALID:" + id);
  }
  const info = record.information;
  const six = info?.evidence?.sixLenses;
  if (!has(info, ["event", "evidence", "forecastHistory", "content", "provenance", "transformations"])
      || !has(info.evidence, ["sixLenses"])
      || !has(six, ["writers", "h2h", "form", "transitive", "ownRead", "possession"])
      || !has(info.forecastHistory, ["headReceiptId", "receipts"])
      || !Array.isArray(info.forecastHistory.receipts)
      || !Array.isArray(info.content) || !Array.isArray(info.provenance)
      || !Array.isArray(info.transformations)) fail("CANONICAL_LIVING_OBJECT_INFORMATION_INVALID");
  const live = record.liveState;
  const settlement = record.settlementCapsule;
  const dispute = settlement?.disputeResolution;
  const lifecycle = record.lifecycle;
  const recovery = lifecycle?.recovery;
  if (!has(live, ["revision", "sequence", "status", "score", "period", "clock", "providerUpdatedAt", "observedAt", "freshness", "missingRevisions", "reconciliationRequired", "history"])
      || !Number.isSafeInteger(live.revision) || live.revision < 0
      || !Array.isArray(live.missingRevisions) || !Array.isArray(live.history)
      || typeof live.reconciliationRequired !== "boolean"
      || !has(settlement, ["status", "identityLock", "termsCommitment", "fundingCommitment", "finalResultId", "parentCommitment", "childCommitments", "participantOwnership", "feePolicyVersion", "entitlements", "claimReceipts", "voidRecords", "integrityChain", "disputeResolution"])
      || !has(settlement.identityLock, ["locked", "lockedAt", "commitmentId", "economicIdentityHash"])
      || !["uncommitted", "committed", "funded", "settling", "settled", "void", "disputed"].includes(settlement.status)
      || !["locked", "lockedAt", "commitmentId", "economicIdentityHash"].every(key => Object.hasOwn(settlement.identityLock, key))
      || !Array.isArray(settlement.childCommitments) || !Array.isArray(settlement.participantOwnership)
      || !Array.isArray(settlement.entitlements) || !Array.isArray(settlement.claimReceipts)
      || !Array.isArray(settlement.voidRecords) || !Array.isArray(settlement.integrityChain)
      || !has(dispute, ["policy", "status", "algorithmStage", "aiStage", "humanStage"])
      || dispute.policy !== "algorithms-then-ai-then-human-on-disagreement"
      || !has(dispute.algorithmStage, ["status", "algorithmIds", "result", "evidenceHash"])
      || !Array.isArray(dispute.algorithmStage.algorithmIds) || !dispute.algorithmStage.algorithmIds.length
      || !has(dispute.aiStage, ["status", "modelId", "result", "evidenceHash"])
      || !has(dispute.humanStage, ["required", "status", "reviewerId", "result", "evidenceHash"])
      || !has(lifecycle, ["state", "archivedAt", "deletedAt", "tombstonedAt", "recovery", "auditRetention"])
      || !has(recovery, ["policy", "status", "authorizedBy", "authorizationId"])
      || recovery.policy !== "allowed" || lifecycle.auditRetention !== "permanent-audit-record"
      || !has(record.presentation, ["visible", "visibilityScope", "displayMode"])
      || typeof record.presentation.visible !== "boolean"
      || !["world", "owner", "private", "hidden"].includes(record.presentation.visibilityScope)
      || !["normal", "compact", "minimized", "none"].includes(record.presentation.displayMode)
      || !Array.isArray(record.actions)
      || record.actions.some(action => !has(action, ["actionId", "ownerObjectId", "regionId", "handler", "arguments", "authority", "enabled"])
        || action.ownerObjectId !== identity.objectId
        || !surface.regions.some(region => region.regionId === action.regionId)
        || !/^[a-z][a-z0-9.-]*$/.test(action.handler ?? ""))
      || !has(record.concurrency, ["writePolicy", "expectedAggregateRevision", "idempotencyKeyRequired", "eventReplay"])
      || record.concurrency.writePolicy !== "optimistic-compare-and-swap"
      || record.concurrency.expectedAggregateRevision !== revision.aggregate
      || record.concurrency.idempotencyKeyRequired !== true
      || record.concurrency.eventReplay !== "ordered-idempotent") {
    fail("CANONICAL_LIVING_OBJECT_RECORD_INCOMPLETE");
  }
  const integrity = record.integrity;
  if (!has(integrity, ["algorithm", "serialization", "canonicalHash", "surfaceHash", "previousRevisionHash", "revisionHash"])
      || integrity.algorithm !== "SHA-256" || integrity.serialization !== "RFC8785"
      || !/^sha256:[a-f0-9]{64}$/.test(integrity.canonicalHash ?? "")
      || !/^sha256:[a-f0-9]{64}$/.test(integrity.surfaceHash ?? "")
      || !/^sha256:[a-f0-9]{64}$/.test(integrity.revisionHash ?? "")
      || (integrity.previousRevisionHash !== null && !/^sha256:[a-f0-9]{64}$/.test(integrity.previousRevisionHash ?? ""))) {
    fail("CANONICAL_LIVING_OBJECT_INTEGRITY_INVALID");
  }
  if (verifyHashes) {
    const withoutIntegrity = structuredClone(record);
    delete withoutIntegrity.integrity;
    const canonicalHash = await sha256(withoutIntegrity);
    const surfaceHash = await sha256(surface);
    const revisionHash = await sha256({ canonicalHash, previousRevisionHash: integrity.previousRevisionHash });
    if (canonicalHash !== integrity.canonicalHash || surfaceHash !== integrity.surfaceHash
        || revisionHash !== integrity.revisionHash) fail("CANONICAL_LIVING_OBJECT_INTEGRITY_MISMATCH");
  }
  return record;
}

export async function createCanonicalUniversalEntity(seed, artifactRecord, { identity = null, createdAt = new Date().toISOString() } = {}) {
  if (!seed || typeof seed !== "object" || !artifactRecord?.artifact) {
    throw new TypeError("canonical entity seed and verified geometry artifact are required");
  }
  const kind = ENTITY_KINDS.includes(seed.kind) ? seed.kind : "generic";
  const family = artifactRecord.family;
  if (!GEOMETRY_FAMILIES.includes(family)) throw new TypeError("canonical geometry family required");
  const objectId = identity?.objectId ?? createObjectId();
  const lineageId = identity?.lineageId ?? createLineageId("living-object", objectId);
  const order = ["lens:writers", "lens:h2h", "lens:form", "lens:transitive", "lens:own-read", "lens:possession"];
  const keys = ["writers", "h2h", "form", "transitive", "ownRead", "possession"];
  const title = String(seed.title ?? kind);
  const summary = String(seed.summary ?? "");
  const evidence = seed.evidence && typeof seed.evidence === "object" ? seed.evidence : {};
  const record = {
    schema: "matumbo.living-object",
    version: "3.1",
    identity: { objectId, lineageId, kind, createdAt, parentObjectId: null, lineageRole: "root" },
    revision: { aggregate: 1, information: 0, surface: 0, live: 0, settlement: 0 },
    transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, rotationUnit: "dimensionless", scale: { x: 1, y: 1, z: 1 }, scaleUnit: "dimensionless", unit: "world-unit", revision: 0 },
    geometry: { schema: "matumbo.geometry", version: 1, geometryId: artifactRecord.geometryId, family, shape: artifactRecord.shape, generator: artifactRecord.generator, parameters: artifactRecord.parameters, artifact: artifactRecord.artifact, revision: 1, topologyRevision: 1, topologyHash: artifactRecord.topologyHash, shapeChangePolicy: "transform" },
    semanticSurface: {
      ownerObjectId: objectId, revision: 0, evidenceSectionOrder: order,
      layout: { policy: "topology-ranked-six-section", version: 1, geometryFamily: family, status: "unresolved" },
      regions: order.map((regionId, index) => ({
        regionId, ownerObjectId: objectId, sectionId: regionId,
        contentKey: "information.evidence.sixLenses." + keys[index],
        kind: "evidence", label: regionId, value: evidence[keys[index]] ?? null,
        action: "inspect-evidence", topologyAnchor: null, anchorStatus: "pending",
        status: "active", transformedToObjectId: null,
      })),
    },
    information: {
      event: { title, summary, status: String(seed.status ?? "observed"), metrics: seed.metrics ?? {} },
      evidence: { sixLenses: Object.fromEntries(keys.map(key => [key, evidence[key] ?? {
        status: "unavailable", sourceRefs: [], observedAt: null, dataCutoffAt: null,
        sampleSize: null, coverage: null, value: null, limitations: [],
      }])) },
      forecastHistory: { headReceiptId: null, receipts: [] },
      content: Array.isArray(seed.content) ? seed.content.map(item => ({ ...item })) : [],
      provenance: Array.isArray(seed.provenance) ? seed.provenance.map(source => ({ source: String(source) })) : [],
      transformations: [],
    },
    liveState: { revision: 0, sequence: null, status: "scheduled", score: null, period: null, clock: null, providerUpdatedAt: null, observedAt: null, freshness: "unavailable", missingRevisions: [], reconciliationRequired: false, history: [] },
    settlementCapsule: {
      status: "uncommitted",
      identityLock: { locked: false, lockedAt: null, commitmentId: null, economicIdentityHash: null },
      termsCommitment: null, fundingCommitment: null, finalResultId: null, parentCommitment: null,
      childCommitments: [], participantOwnership: [], feePolicyVersion: null, entitlements: [],
      claimReceipts: [], voidRecords: [], integrityChain: [],
      disputeResolution: {
        policy: "algorithms-then-ai-then-human-on-disagreement", status: "not-disputed",
        algorithmStage: { status: "pending", algorithmIds: ["canonical-rules-v1"], result: null, evidenceHash: null },
        aiStage: { status: "not-started", modelId: null, result: null, evidenceHash: null },
        humanStage: { required: false, status: "not-required", reviewerId: null, result: null, evidenceHash: null },
      },
    },
    lifecycle: { state: "active", archivedAt: null, deletedAt: null, tombstonedAt: null, recovery: { policy: "allowed", status: "not-requested", authorizedBy: null, authorizationId: null }, auditRetention: "permanent-audit-record" },
    presentation: { visible: true, visibilityScope: "owner", displayMode: "normal" },
    actions: [],
    concurrency: { writePolicy: "optimistic-compare-and-swap", expectedAggregateRevision: 1, idempotencyKeyRequired: true, eventReplay: "ordered-idempotent" },
    integrity: { algorithm: "SHA-256", serialization: "RFC8785", canonicalHash: null, surfaceHash: null, previousRevisionHash: null, revisionHash: null },
  };
  const canonicalHash = await sha256(recordWithoutIntegrity(record));
  record.integrity.canonicalHash = canonicalHash;
  record.integrity.surfaceHash = await sha256(record.semanticSurface);
  record.integrity.revisionHash = await sha256({ canonicalHash, previousRevisionHash: null });
  return assertCanonicalUniversalEntity(record);
}

function recordWithoutIntegrity(record) {
  const copy = structuredClone(record);
  delete copy.integrity;
  return copy;
}

// Legacy renderer projection adapter retained for non-bridge renderer APIs.
// Reality Bridge never imports or calls this function: its boundary is
// assertCanonicalUniversalEntity() and complete matumbo.living-object/3.1 only.
export function normalizeUniversalEntity(input = {}) {
  const kind = inferEntityKind(input);
  const suppliedId = input.id;
  const id = String(suppliedId ?? createObjectId());
  const title = String(input.title ?? input.label ?? id);
  const status = String(input.status ?? defaultStateForKind(kind));
  const geometryFamily = GEOMETRY_FAMILIES.includes(input.geometryFamily)
    ? input.geometryFamily
    : geometryFamilyForKind(kind);
  const identity = input.identity?.objectId
    ? adaptLegacyIdentity({ ...input, id }, { namespace: "universal-entity", stableKey: id })
    : suppliedId
      ? adaptLegacyIdentity({ ...input, id }, { namespace: "universal-entity", stableKey: id })
      : Object.freeze({
          objectId: id,
          lineageId: createLineageId("universal-entity", id),
          parentObjectId: null,
          lineageRole: "root",
          legacyId: null,
        });

  const entity = {
    schema: UNIVERSAL_ENTITY_SCHEMA,
    version: UNIVERSAL_ENTITY_VERSION,
    id,
    identity,
    kind,
    title,
    summary: String(input.summary ?? input.description ?? ""),
    status,
    geometryFamily,
    geometryArtifact: input.geometryArtifact && typeof input.geometryArtifact==="object"
      ? {
          format:String(input.geometryArtifact.format??""),
          mediaType:String(input.geometryArtifact.mediaType??""),
          contentHash:String(input.geometryArtifact.contentHash??""),
          uri:String(input.geometryArtifact.uri??""),
          byteLength:Number(input.geometryArtifact.byteLength),
          coordinateUnit:String(input.geometryArtifact.coordinateUnit??""),
          worldUnitsPerMeter:Number(input.geometryArtifact.worldUnitsPerMeter),
          storage:String(input.geometryArtifact.storage??""),
          vertexCount:Number(input.geometryArtifact.vertexCount),
          triangleCount:Number(input.geometryArtifact.triangleCount),
          family:String(input.geometryArtifact.family??geometryFamily),
          generator:input.geometryArtifact.generator??null,
        }
      : null,
    geometryTopologyHash:typeof input.geometryTopologyHash==="string"?input.geometryTopologyHash:null,
    priority: clamp(input.priority ?? .72),
    metrics: normalizeMetrics(input.metrics),
    relations: normalizeRelations(input.relations),
    actions: Array.isArray(input.actions) ? input.actions.map(String).slice(0, 8) : ["inspect"],
    provenance: Array.isArray(input.provenance) ? input.provenance.map(String).slice(0, 16) : [],
    accent: copyData(input.accent ?? null),
    source: copyData(input.source ?? null),
    content: Array.isArray(input.content) ? copyData(input.content) : [],
    semanticSurface: input.semanticSurface && typeof input.semanticSurface === "object"
      ? input.semanticSurface
      : null,
    information: input.information && typeof input.information === "object"
      ? input.information
      : null,
    interactionState: {
      selected: Boolean(input.interactionState?.selected),
      focused: Boolean(input.interactionState?.focused),
      expanded: Boolean(input.interactionState?.expanded),
      alert: Boolean(input.interactionState?.alert),
      sleeping: Boolean(input.interactionState?.sleeping),
    },
  };

  return freeze(entity);
}

const CANONICAL_EVIDENCE_REGIONS = Object.freeze([
  "lens:writers",
  "lens:h2h",
  "lens:form",
  "lens:transitive",
  "lens:own-read",
  "lens:possession",
]);
const CANONICAL_EVIDENCE_KEYS = Object.freeze([
  "writers",
  "h2h",
  "form",
  "transitive",
  "ownRead",
  "possession",
]);

export function entitySemanticContent(entityInput) {
  const entity = normalizeUniversalEntity(entityInput);
  if (entity.semanticSurface) {
    const surface = entity.semanticSurface;
    const regions = surface.regions;
    if (surface.ownerObjectId !== entity.identity.objectId
        || JSON.stringify(surface.evidenceSectionOrder) !== JSON.stringify(CANONICAL_EVIDENCE_REGIONS)
        || !Array.isArray(regions)) {
      throw new Error("CANONICAL_SIX_REGION_BINDING_INVALID");
    }
    const byId = new Map(regions.map(region => [region.regionId, region]));
    if (byId.size !== regions.length
        || CANONICAL_EVIDENCE_REGIONS.some(id => !byId.has(id))) {
      throw new Error("CANONICAL_SIX_REGION_BINDING_INVALID");
    }
    const six = entity.information?.evidence?.sixLenses ?? {};
    return freeze(CANONICAL_EVIDENCE_REGIONS.map((id, index) => {
      const region = byId.get(id);
      if (region.ownerObjectId !== entity.identity.objectId
          || region.status !== "active"
          || region.sectionId !== id) {
        throw new Error("CANONICAL_SIX_REGION_OWNER_INVALID: " + id);
      }
      const evidence = six[CANONICAL_EVIDENCE_KEYS[index]];
      return {
        id,
        label: String(region.label ?? id).toUpperCase(),
        value: region.value ?? evidence ?? null,
        priority: clamp(region.priority ?? (1 - index * .08)),
        kind: region.kind ?? "evidence",
        state: region.state ?? region.status,
        action: region.action ?? "inspect-evidence",
        provenance: [...(entity.provenance ?? []), ...(region.provenance ?? [])],
      };
    }));
  }
  const metrics = Object.entries(entity.metrics).slice(0, 3);
  const relations = entity.relations.slice(0, 4);

  const blocks = [
    {
      id: "identity",
      label: entity.kind.toUpperCase(),
      value: entity.title,
      priority: 1,
      kind: "identity",
      state: entity.status,
      action: entity.actions[0] ?? "inspect",
      provenance: entity.provenance,
    },
    {
      id: "state",
      label: "STATE",
      value: entity.status,
      priority: .92,
      kind: "state",
      state: entity.status,
      action: "focus",
      provenance: entity.provenance,
    },
  ];

  metrics.forEach(([key, value], index) => {
    blocks.push({
      id: `metric-${index + 1}`,
      label: String(key).replace(/[-_]+/g, " ").toUpperCase(),
      value: safeScalar(value),
      priority: .82 - index * .06,
      kind: "metric",
      state: entity.status,
      action: "inspect",
      provenance: entity.provenance,
    });
  });

  if (relations.length) {
    blocks.push({
      id: "relations",
      label: "RELATIONS",
      value: relations.join(" · "),
      priority: .72,
      kind: "relation",
      state: entity.status,
      action: "trace",
      provenance: entity.provenance,
    });
  }

  if (entity.summary) {
    blocks.push({
      id: "summary",
      label: "DETAIL",
      value: entity.summary,
      priority: .68,
      kind: "detail",
      state: entity.status,
      action: entity.actions[1] ?? "expand",
      provenance: entity.provenance,
    });
  }

  for (const block of entity.content) {
    if (!block?.id) continue;
    blocks.push({
      id: String(block.id),
      label: String(block.label ?? block.id).toUpperCase(),
      value: block.value ?? block.text ?? "",
      priority: clamp(block.priority ?? .62),
      kind: block.kind ?? "data",
      state: block.state ?? entity.status,
      action: block.action ?? "inspect",
      provenance: [...entity.provenance, ...(block.provenance ?? [])],
    });
  }

  return freeze(blocks.slice(0, 12));
}

function deterministicMetrics(feature) {
  const seed = feature.id;
  const activity = Math.round(38 + deterministic01(`${seed}:activity`) * 61);
  const links = Math.round(2 + deterministic01(`${seed}:links`) * 18);
  const depth = Math.round(1 + deterministic01(`${seed}:depth`) * 6);
  return { activity, links, depth };
}

export function supportsUniversalEntity(input) {
  // This predicate intentionally does not migrate legacy Universal Entities.
  // Cryptographic verification is asynchronous and belongs to the canonical
  // bridge boundary via assertCanonicalUniversalEntity().
  return Boolean(input && input.schema === "matumbo.living-object"
    && input.version === "3.1"
    && /^obj_[0-9a-f]{32}$/.test(input.identity?.objectId ?? "")
    && /^lin_[0-9a-f]{32}$/.test(input.identity?.lineageId ?? "")
    && Array.isArray(input.semanticSurface?.regions)
    && input.geometry?.schema === "matumbo.geometry"
    && input.integrity?.algorithm === "SHA-256"
    && input.integrity?.serialization === "RFC8785");
}
