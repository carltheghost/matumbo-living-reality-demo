import * as THREE from "../../vendor/three-r179.1/build/three.module.js";
import { TopologySurfaceObject } from "../render/topology-surface-object.js";
import { ObjectIdentityRegistry } from "../domains/living-object-identity.js";
import { sha256 } from "../domains/living-object-integrity.js";
import { geometryGeneratorRegistry, GeometryArtifactStore } from "../domains/geometry-artifact-store.js";
import { GEOMETRY_FAMILIES } from "./universal-entity.js";
import {
  entitySemanticContent,
  geometryFamilyForKind,
  normalizeUniversalEntity,
} from "./universal-entity.js";
import { createTumboCoinDetails, createTumboCoinGeometry, readTumboCoinState } from "../render/tumbo-coin.js";

const FAMILY_SHAPE = Object.freeze({
  "contract-shell": "capsule",
  "slip-capsule": "capsule",
  "person-vessel": "capsule",
  "pool-ring": "torus",
  "position-spire": "irregular",
  "proof-crystal": "irregular",
  "ledger-block": "irregular",
  "room-shell": "torus",
  "message-fold": "open",
  "bot-orb": "irregular",
  "treasury-vault": "irregular",
  "market-ring": "torus",
  "event-orb": "sphere",
  "artifact-stone": "irregular",
  "token-coin": "cylinder",
  "gateway-ring": "torus",
  "media-orb": "sphere",
  "generic-body": "irregular",
});

const DEFAULT_PALETTE = Object.freeze({
  base: "#04131d",
  base2: "#071d28",
  ink: "#dffbff",
  muted: "#7ab5c2",
  cyan: "#55e8ff",
  gold: "#d9ae60",
  grid: "rgba(107,231,255,.12)",
});

const KIND_ACCENT = Object.freeze({
  contract: "#d9ae60",
  slip: "#85e6ff",
  contractor: "#ffd08a",
  person: "#ffc978",
  pool: "#78e8b5",
  position: "#ffb45e",
  proof: "#f2e7ff",
  ledger: "#8eeaff",
  room: "#b98cff",
  message: "#ff9fe5",
  bot: "#8aa8ff",
  treasury: "#d9ae60",
  market: "#78e8b5",
  event: "#ffb45e",
  artifact: "#ffdc82",
  token: "#72edb9",
  gateway: "#77f3d0",
  media: "#ff718f",
  generic: "#68e8ff",
});

function hexToNumber(value, fallback = 0x55e8ff) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = String(value ?? "").replace("#", "");
  const parsed = Number.parseInt(text, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function deterministicWarp(geometry, amount = .08) {
  const position = geometry.getAttribute("position");
  if (!position) return geometry;
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const wave = Math.sin(x * 2.31 + y * 1.77 + z * 2.09) * amount;
    const scale = 1 + wave;
    position.setXYZ(index, x * scale, y * (1 + wave * .72), z * scale);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function foldedMessageGeometry() {
  const geometry = new THREE.PlaneGeometry(2.35, 1.5, 28, 18);
  const position = geometry.getAttribute("position");
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const fold = Math.tanh(x * 2.4) * .15 + Math.sin(y * 2.8) * .05;
    const edgeLift = Math.pow(Math.min(1, Math.abs(x) / 1.175), 2) * .11;
    position.setZ(index, fold + edgeLift);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

const preparedUniversalRecords = new WeakSet();
const universalArtifactCache = new WeakMap();
const FAMILY_GENERATOR_PREFIX="matumbo.geometry.universal.";

function meshDataFromBufferGeometry(geometry) {
  const position=geometry.getAttribute("position");
  if(!position||position.itemSize!==3||position.count<3)throw new TypeError("universal geometry has no valid position attribute");
  const normal=geometry.getAttribute("normal");
  const positions=new Float32Array(position.count*3),normals=new Float32Array(position.count*3);
  for(let i=0;i<position.count;i++){
    positions[i*3]=position.getX(i);positions[i*3+1]=position.getY(i);positions[i*3+2]=position.getZ(i);
    if(normal){normals[i*3]=normal.getX(i);normals[i*3+1]=normal.getY(i);normals[i*3+2]=normal.getZ(i);}
  }
  const sourceIndices=geometry.index?.array;
  const indices=sourceIndices?new Uint32Array(sourceIndices):Uint32Array.from({length:position.count},(_,i)=>i);
  return {positions,normals:normal?normals:undefined,indices};
}

export function ensureUniversalFamilyGenerators() {
  for(const family of GEOMETRY_FAMILIES){
    const id=FAMILY_GENERATOR_PREFIX+family;
    const existing=geometryGeneratorRegistry.get(id,1);
    if(existing){
      if(existing.descriptor.family!==family)throw new Error("UNIVERSAL_GENERATOR_FAMILY_COLLISION: "+family);
      continue;
    }
    geometryGeneratorRegistry.register({
      id,version:1,family,shape:shapeForGeometryFamily(family),
      parameterUnits:["sourceRevision:count"],
      generate:()=>{
        const geometry=createGeometryForFamily(family);
        try{return meshDataFromBufferGeometry(geometry);}
        finally{geometry.dispose();}
      },
    });
  }
}

const CANONICAL_OBJECT_SCHEMA = "matumbo.living-object";
const CANONICAL_EVIDENCE_ORDER = Object.freeze([
  "lens:writers", "lens:h2h", "lens:form",
  "lens:transitive", "lens:own-read", "lens:possession",
]);

async function assertCanonicalRendererRecord(record) {
  const required = [
    "schema", "version", "identity", "revision", "transform", "geometry",
    "semanticSurface", "information", "liveState", "settlementCapsule",
    "lifecycle", "presentation", "actions", "concurrency", "integrity",
  ];
  if (!record || typeof record !== "object" || Array.isArray(record)
      || record.schema !== CANONICAL_OBJECT_SCHEMA || record.version !== "3.1"
      || required.some(key => !Object.hasOwn(record, key))) {
    throw new Error("CANONICAL_RENDERER_RECORD_REQUIRED");
  }
  const hasKeys = (value, keys) => value && typeof value === "object"
    && !Array.isArray(value) && keys.every(key => Object.hasOwn(value, key));
  const identity = record.identity, revision = record.revision, transform = record.transform;
  if (!hasKeys(identity, ["objectId", "lineageId", "kind", "createdAt", "parentObjectId", "lineageRole"])
      || !/^obj_[0-9a-f]{32}$/.test(identity.objectId ?? "")
      || !/^lin_[0-9a-f]{32}$/.test(identity.lineageId ?? "")
      || typeof identity.kind !== "string" || !identity.kind
      || !Number.isFinite(Date.parse(identity.createdAt))
      || !(identity.parentObjectId === null || typeof identity.parentObjectId === "string")
      || !["root", "child", "transformed-information"].includes(identity.lineageRole)) {
    throw new Error("CANONICAL_RENDERER_IDENTITY_INVALID");
  }
  if (!hasKeys(revision, ["aggregate", "information", "surface", "live", "settlement"])
      || Object.values(revision).some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("CANONICAL_RENDERER_REVISION_INVALID");
  }
  const position = transform?.position, rotation = transform?.rotation;
  const scale = transform?.scale;
  if (!hasKeys(transform, ["position", "rotation", "rotationUnit", "scale", "scaleUnit", "unit", "revision"])
      || transform.unit !== "world-unit" || transform.rotationUnit !== "dimensionless"
      || transform.scaleUnit !== "dimensionless" || !Number.isSafeInteger(transform.revision)
      || transform.revision < 0
      || !position || !["x", "y", "z"].every(key => Number.isFinite(position[key]))) {
    throw new Error("CANONICAL_RENDERER_POSITION_INVALID");
  }
  if (!rotation || !["x", "y", "z", "w"].every(key => Number.isFinite(rotation[key]))
      || Math.abs(Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w) - 1) > 1e-9) {
    throw new Error("CANONICAL_RENDERER_ROTATION_INVALID");
  }
  if (!scale || !["x", "y", "z"].every(key => Number.isFinite(scale[key]) && scale[key] > 0)) {
    throw new Error("CANONICAL_RENDERER_SCALE_INVALID");
  }
  const geometry = record.geometry, artifact = geometry?.artifact;
  if (!hasKeys(geometry, ["schema", "version", "geometryId", "family", "shape", "generator", "parameters", "artifact", "revision", "topologyRevision", "topologyHash", "shapeChangePolicy"])
      || geometry.schema !== "matumbo.geometry" || geometry.version !== 1
      || typeof geometry.geometryId !== "string" || !geometry.geometryId
      || typeof geometry.shape !== "string" || !geometry.shape
      || !hasKeys(geometry.generator, ["id", "version"])
      || typeof geometry.generator.id !== "string" || !geometry.generator.id
      || !Number.isSafeInteger(geometry.generator.version) || geometry.generator.version < 1
      || !geometry.parameters || typeof geometry.parameters !== "object"
      || !Number.isSafeInteger(geometry.revision) || geometry.revision < 1
      || !Number.isSafeInteger(geometry.topologyRevision) || geometry.topologyRevision < 1
      || !GEOMETRY_FAMILIES.includes(geometry.family)
      || geometry.shapeChangePolicy !== "transform"
      || artifact?.format !== "glb" || artifact?.mediaType !== "model/gltf-binary"
      || artifact?.storage !== "content-addressed"
      || !/^sha256:[a-f0-9]{64}$/.test(artifact.contentHash ?? "")
      || artifact.uri !== "cas://sha256/" + artifact.contentHash.slice(7)
      || !Number.isSafeInteger(artifact.byteLength) || artifact.byteLength < 1
      || !Number.isSafeInteger(artifact.vertexCount) || artifact.vertexCount < 3
      || !Number.isSafeInteger(artifact.triangleCount) || artifact.triangleCount < 1
      || artifact.coordinateUnit !== "meter"
      || !Number.isFinite(artifact.worldUnitsPerMeter) || artifact.worldUnitsPerMeter <= 0
      || !/^sha256:[a-f0-9]{64}$/.test(geometry.topologyHash ?? "")) {
    throw new Error("CANONICAL_RENDERER_GEOMETRY_INVALID");
  }
  const surface = record.semanticSurface;
  if (!hasKeys(surface, ["ownerObjectId", "revision", "evidenceSectionOrder", "layout", "regions"])
      || !Number.isSafeInteger(surface.revision) || surface.revision < 0
      || !hasKeys(surface.layout, ["policy", "version", "geometryFamily", "status"])
      || surface.layout.policy !== "topology-ranked-six-section"
      || surface.layout.geometryFamily !== geometry.family
      || !Number.isSafeInteger(surface.layout.version) || surface.layout.version < 1
      || !["resolved", "partial", "unresolved"].includes(surface.layout.status)
      || surface.ownerObjectId !== identity.objectId
      || JSON.stringify(surface.evidenceSectionOrder) !== JSON.stringify(CANONICAL_EVIDENCE_ORDER)
      || !Array.isArray(surface.regions)) {
    throw new Error("CANONICAL_RENDERER_SURFACE_INVALID");
  }
  const regionIds = surface.regions.map(region => region?.regionId);
  if (new Set(regionIds).size !== regionIds.length
      || CANONICAL_EVIDENCE_ORDER.some(id => !regionIds.includes(id))) {
    throw new Error("CANONICAL_RENDERER_SIX_REGIONS_INVALID");
  }
  for (const id of CANONICAL_EVIDENCE_ORDER) {
    const region = surface.regions.find(item => item.regionId === id);
    if (!hasKeys(region, ["regionId", "ownerObjectId", "sectionId", "contentKey", "kind", "label", "value", "action", "topologyAnchor", "anchorStatus", "status", "transformedToObjectId"])
        || region.ownerObjectId !== identity.objectId || region.sectionId !== id
        || region.status !== "active") {
      throw new Error("CANONICAL_RENDERER_REGION_OWNER_INVALID: " + id);
    }
  }
  const info = record.information;
  const six = info?.evidence?.sixLenses;
  if (!hasKeys(info, ["event", "evidence", "forecastHistory", "content", "provenance", "transformations"])
      || !hasKeys(info.evidence, ["sixLenses"])
      || !hasKeys(six, ["writers", "h2h", "form", "transitive", "ownRead", "possession"])
      || !hasKeys(info.forecastHistory, ["headReceiptId", "receipts"])
      || !Array.isArray(info.forecastHistory.receipts)
      || !Array.isArray(info.content) || !Array.isArray(info.provenance)
      || !Array.isArray(info.transformations)) {
    throw new Error("CANONICAL_RENDERER_INFORMATION_INVALID");
  }
  if (!hasKeys(record.liveState, ["revision", "sequence", "status", "score", "period", "clock", "providerUpdatedAt", "observedAt", "freshness", "missingRevisions", "reconciliationRequired", "history"])
      || !hasKeys(record.settlementCapsule, ["status", "identityLock", "termsCommitment", "fundingCommitment", "finalResultId", "parentCommitment", "childCommitments", "participantOwnership", "feePolicyVersion", "entitlements", "claimReceipts", "voidRecords", "integrityChain", "disputeResolution"])
      || !hasKeys(record.lifecycle, ["state", "archivedAt", "deletedAt", "tombstonedAt", "recovery", "auditRetention"])
      || !hasKeys(record.presentation, ["visible", "visibilityScope", "displayMode"])
      || !Array.isArray(record.actions)
      || !hasKeys(record.concurrency, ["writePolicy", "expectedAggregateRevision", "idempotencyKeyRequired", "eventReplay"])) {
    throw new Error("CANONICAL_RENDERER_RECORD_INCOMPLETE");
  }
  const integrity = record.integrity;
  if (integrity?.algorithm !== "SHA-256" || integrity.serialization !== "RFC8785"
      || !/^sha256:[a-f0-9]{64}$/.test(integrity.canonicalHash ?? "")
      || !/^sha256:[a-f0-9]{64}$/.test(integrity.surfaceHash ?? "")
      || !/^sha256:[a-f0-9]{64}$/.test(integrity.revisionHash ?? "")
      || (integrity.previousRevisionHash !== null
          && !/^sha256:[a-f0-9]{64}$/.test(integrity.previousRevisionHash ?? ""))) {
    throw new Error("CANONICAL_RENDERER_INTEGRITY_INVALID");
  }
  const withoutIntegrity = structuredClone(record);
  delete withoutIntegrity.integrity;
  const canonicalHash = await sha256(withoutIntegrity);
  const surfaceHash = await sha256(surface);
  const revisionHash = await sha256({
    canonicalHash,
    previousRevisionHash: integrity.previousRevisionHash,
  });
  if (canonicalHash !== integrity.canonicalHash || surfaceHash !== integrity.surfaceHash
      || revisionHash !== integrity.revisionHash) {
    throw new Error("CANONICAL_RENDERER_INTEGRITY_MISMATCH");
  }
  return { geometry, artifact, family: geometry.family };
}

/** Prepare the exact family mesh and verified GLB before synchronous creation. */
export async function prepareUniversalEntityGeometry(entityInput,{
  artifactStore,
  worldUnitsPerMeter=1,
}={}) {
  if(!artifactStore||typeof artifactStore.createGeometryArtifact!=="function"||typeof artifactStore.get!=="function"){
    throw new TypeError("a durable geometry artifact store is required");
  }
  if (entityInput?.schema === CANONICAL_OBJECT_SCHEMA) {
    const canonical = await assertCanonicalRendererRecord(entityInput);
    const bytes = await artifactStore.get(canonical.artifact.uri);
    if (!(bytes instanceof Uint8Array)
        || bytes.byteLength !== canonical.artifact.byteLength
        || await sha256(bytes) !== canonical.artifact.contentHash) {
      throw new Error("CANONICAL_RENDERER_ARTIFACT_READBACK_INVALID");
    }
    const entity = normalizeUniversalEntity({
      id: entityInput.identity.objectId,
      identity: entityInput.identity,
      kind: entityInput.identity.kind,
      title: entityInput.information?.event?.title ?? entityInput.identity.kind,
      summary: entityInput.information?.event?.summary ?? "",
      geometryFamily: canonical.family,
      geometryArtifact: { ...canonical.artifact, family: canonical.family },
      geometryTopologyHash: entityInput.geometry.topologyHash,
      semanticSurface: entityInput.semanticSurface,
      information: entityInput.information,
    });
    const prepared = {
      entity, canonicalRecord: entityInput, artifact: canonical.artifact,
      topologyHash: entityInput.geometry.topologyHash,
      bytes: new Uint8Array(bytes), family: canonical.family,
      generatorId: entityInput.geometry.generator.id,
    };
    preparedUniversalRecords.add(prepared);
    return Object.freeze(prepared);
  }
  const entity=normalizeUniversalEntity(entityInput);
  const family=entity.geometryFamily||geometryFamilyForKind(entity.kind);
  if(!GEOMETRY_FAMILIES.includes(family))throw new RangeError("UNRESOLVABLE_GEOMETRY_FAMILY: "+family);
  ensureUniversalFamilyGenerators();
  const generatorId=FAMILY_GENERATOR_PREFIX+family;
  let cache=universalArtifactCache.get(artifactStore);
  if(!cache){cache=new Map();universalArtifactCache.set(artifactStore,cache);}
  const cacheKey=family+"|"+worldUnitsPerMeter;
  let artifactPromise=cache.get(cacheKey);
  if(!artifactPromise){
    artifactPromise=(async()=>{
      const artifactRecord=await artifactStore.createGeometryArtifact({
        generatorId,generatorVersion:1,
        parameters:{sourceRevision:{value:1,unit:"count"}},
        worldUnitsPerMeter,
      });
      if(artifactRecord.family!==family||artifactRecord.generator.id!==generatorId
        ||artifactRecord.artifact?.format!=="glb")throw new Error("UNIVERSAL_GEOMETRY_DESCRIPTOR_MISMATCH: "+family);
      const bytes=await artifactStore.get(artifactRecord.artifact.uri);
      if(!(bytes instanceof Uint8Array)||bytes.byteLength!==artifactRecord.artifact.byteLength){
        throw new Error("UNIVERSAL_GEOMETRY_BYTES_UNAVAILABLE: "+family);
      }
      return {artifact:artifactRecord.artifact,topologyHash:artifactRecord.topologyHash,bytes:new Uint8Array(bytes)};
    })();
    cache.set(cacheKey,artifactPromise);
    artifactPromise.catch(()=>{if(cache.get(cacheKey)===artifactPromise)cache.delete(cacheKey);});
  }
  const verified=await artifactPromise;
  const prepared={
    entity:Object.freeze({...entity,geometryArtifact:Object.freeze({...verified.artifact,family}),geometryTopologyHash:verified.topologyHash}),
    artifact:verified.artifact,topologyHash:verified.topologyHash,
    bytes:new Uint8Array(verified.bytes),family,generatorId,
  };
  preparedUniversalRecords.add(prepared);
  return Object.freeze(prepared);
}

export function createGeometryForFamily(family) {
  switch (family) {
    case "contract-shell": {
      const geometry = new THREE.CapsuleGeometry(.82, 1.22, 12, 32);
      geometry.rotateZ(Math.PI / 2);
      geometry.scale(1.34, 1, .62);
      return geometry;
    }
    case "slip-capsule": {
      const geometry = new THREE.CapsuleGeometry(.44, .84, 8, 24);
      geometry.rotateZ(Math.PI / 2);
      geometry.scale(1.2, .86, .55);
      return geometry;
    }
    case "person-vessel":
      return new THREE.CapsuleGeometry(.68, 1.2, 12, 28);
    case "pool-ring":
      return new THREE.TorusGeometry(1.2, .34, 32, 96);
    case "position-spire":
      return new THREE.ConeGeometry(.9, 1.95, 36, 12, false);
    case "proof-crystal":
      return deterministicWarp(new THREE.OctahedronGeometry(1.08, 3), .045);
    case "ledger-block":
      return new THREE.BoxGeometry(1.8, 1.8, 1.8, 10, 10, 10);
    case "room-shell": {
      const geometry = new THREE.TorusGeometry(1.28, .22, 28, 96);
      geometry.rotateX(Math.PI / 2);
      return geometry;
    }
    case "message-fold":
      return foldedMessageGeometry();
    case "bot-orb":
      return deterministicWarp(new THREE.IcosahedronGeometry(1.06, 3), .055);
    case "treasury-vault":
      return deterministicWarp(new THREE.DodecahedronGeometry(1.08, 2), .04);
    case "market-ring":
      return new THREE.TorusGeometry(1.22, .3, 30, 104);
    case "event-orb":
      return new THREE.SphereGeometry(1.08, 48, 32);
    case "artifact-stone":
      return deterministicWarp(new THREE.IcosahedronGeometry(1.12, 3), .095);
    case "token-coin": {
      return createTumboCoinGeometry(THREE, { radius: 1, thickness: .38 });
    }
    case "gateway-ring": {
      const geometry = new THREE.TorusGeometry(1.25, .16, 26, 110);
      geometry.rotateY(Math.PI / 2);
      return geometry;
    }
    case "media-orb":
      return new THREE.SphereGeometry(1.08, 48, 30);
    case "generic-body":
    default:
      return deterministicWarp(new THREE.IcosahedronGeometry(1.04, 2), .065);
  }
}

export function shapeForGeometryFamily(family) {
  return FAMILY_SHAPE[family] ?? "irregular";
}

function paletteForEntity(entity, basePalette = DEFAULT_PALETTE) {
  const accent = entity.accent ?? KIND_ACCENT[entity.kind] ?? KIND_ACCENT.generic;
  const accentNumber = hexToNumber(accent);
  const accentColor = new THREE.Color(accentNumber);
  const gold = new THREE.Color(0xd9ae60).lerp(accentColor, .24);
  const base = new THREE.Color(0x04131d).lerp(accentColor, .055);
  const base2 = new THREE.Color(0x071d28).lerp(accentColor, .09);
  return {
    ...basePalette,
    base: `#${base.getHexString()}`,
    base2: `#${base2.getHexString()}`,
    cyan: `#${accentColor.getHexString()}`,
    gold: `#${gold.getHexString()}`,
  };
}

export class UniversalRenderedEntity {
  constructor({
    entity,
    atlasSize = 768,
    topologyOptions = {},
    palette = DEFAULT_PALETTE,
    enableDisplacement = true,
  } = {}) {
    this.entity = normalizeUniversalEntity(entity);
    this.geometryFamily = this.entity.geometryFamily || geometryFamilyForKind(this.entity.kind);
    if(this.entity.geometryArtifact){
      if(this.entity.geometryArtifact.format!=="glb"
        ||this.entity.geometryArtifact.uri!=="cas://sha256/"+String(this.entity.geometryArtifact.contentHash??"").replace(/^sha256:/,"")
        ||this.entity.geometryArtifact.coordinateUnit!=="meter"
        ||this.entity.geometryArtifact.family!==this.geometryFamily){
        throw new Error("UNVERIFIED_OR_MISMATCHED_GEOMETRY_ARTIFACT: "+this.geometryFamily);
      }
    }
    this.geometry = createGeometryForFamily(this.geometryFamily);
    this.placeholderMaterial = new THREE.MeshBasicMaterial({ color: 0x07131d });
    this.mesh = new THREE.Mesh(this.geometry, this.placeholderMaterial);
    this.mesh.name = `universal:${this.entity.identity.objectId}`;
    this.mesh.userData.objectId = this.entity.identity.objectId;
    this.mesh.userData.universalEntityId = this.entity.identity.objectId;
    this.mesh.userData.legacyEntityId = this.entity.id;
    this.mesh.userData.universalKind = this.entity.kind;
    this.mesh.userData.geometryFamily = this.geometryFamily;
    this.coinDetails = null;
    this.coinState = null;
    this.coinStateAt = -Infinity;
    if (this.geometryFamily === "token-coin") {
      this.coinDetails = createTumboCoinDetails(THREE, {
        radius: 1,
        thickness: .38,
        frontZ: .21,
      });
      this.mesh.add(this.coinDetails.root);
      this.coinState = readTumboCoinState();
      this.mesh.userData.tumboCoinState = this.coinState;
      this.mesh.userData.tumboCoinAccessibility = this.coinState.accessibilityLabel;
    }

    this.surface = new TopologySurfaceObject({
      id: this.entity.identity.objectId,
      mesh: this.mesh,
      shape: shapeForGeometryFamily(this.geometryFamily),
      content: entitySemanticContent(this.entity),
      palette: paletteForEntity(this.entity, palette),
      atlasSize,
      enableDisplacement,
      topologyOptions: {
        seamAngle: Math.PI / 7,
        curvatureThreshold: .02,
        ...topologyOptions,
      },
    });
    this.placeholderMaterial.dispose();

    this.mesh.userData.universalSurface = this.surface;
    this.mesh.userData.topologySummary = this.surface.topologySummary;
    this.disposed = false;
  }

  update(entityInput) {
    if (this.disposed) return false;
    const next = normalizeUniversalEntity(entityInput);
    // Identity is immutable. Check it before any other update decision or mutation.
    // A rejected identity swap must leave the old entity and mesh ownership intact.
    if (next.identity.objectId !== this.entity.identity.objectId) {
      throw new Error("ENTITY_IDENTITY_CHANGE: update cannot replace the owning object");
    }
    const nextFamily = next.geometryFamily || geometryFamilyForKind(next.kind);
    if (nextFamily !== this.geometryFamily) return false;
    if(this.entity.geometryArtifact?.contentHash!==next.geometryArtifact?.contentHash)return false;

    this.entity = next;
    this.mesh.userData.objectId = next.identity.objectId;
    this.mesh.userData.universalEntityId = next.identity.objectId;
    this.mesh.userData.legacyEntityId = next.id;
    this.mesh.userData.universalKind = next.kind;
    const blocks = entitySemanticContent(next);
    const byId = new Map(blocks.map(block => [block.id, block]));
    for (const region of this.surface.regions) {
      const block = byId.get(region.id);
      if (!block) continue;
      this.surface.updateContent(region.id, {
        label: block.label,
        value: block.value,
        action: block.action,
        priority: block.priority,
        state: block.state,
        kind: block.kind,
      });
    }
    return true;
  }

  focus(regionId = null) {
    this.surface.focus(regionId);
  }

  updateFrame({ camera = null, viewportHeight = 900, time = 0, budget = 1, reducedMotion = false } = {}) {
    if (this.disposed) return;
    if (camera) this.surface.updateLod({
      camera,
      viewportHeight,
      focused: Boolean(this.surface.focusedRegionId),
      budget,
    });
    if (this.coinDetails) {
      if (time - this.coinStateAt > .5) {
        this.coinState = readTumboCoinState();
        this.coinStateAt = time;
        this.mesh.userData.tumboCoinState = this.coinState;
        this.mesh.userData.tumboCoinAccessibility = this.coinState.accessibilityLabel;
      }
      this.coinDetails.update(this.coinState, {
        selected: Boolean(this.surface.focusedRegionId),
      });
      this.coinDetails.animate({ time, reducedMotion });
    }
    this.surface.update(time);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.surface.dispose();
    if (this.coinDetails) {
      this.coinDetails.geometries.forEach((geometry) => geometry.dispose());
      this.coinDetails.materials.forEach((material) => material.dispose());
      this.coinDetails.root.removeFromParent();
    }
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }
}

export class UniversalObjectRenderer {
  constructor({
    atlasSize = 768,
    topologyOptions = {},
    palette = DEFAULT_PALETTE,
    enableDisplacement = true,
  } = {}) {
    this.atlasSize = atlasSize;
    this.topologyOptions = { ...topologyOptions };
    this.palette = { ...palette };
    this.enableDisplacement = enableDisplacement;
    this.objects = new Map();
    this.legacyIds = new Map();
    this.identityRegistry = new ObjectIdentityRegistry();
  }

  createPrepared(prepared) {
    if(!preparedUniversalRecords.has(prepared))throw new Error("UNVERIFIED_GEOMETRY_PREPARATION");
    if(!(prepared.bytes instanceof Uint8Array)||prepared.bytes.byteLength!==prepared.artifact.byteLength
      ||prepared.entity?.geometryFamily!==prepared.family
      ||prepared.entity?.geometryArtifact?.family!==prepared.family)throw new Error("PREPARED_GEOMETRY_BYTES_MISMATCH");
    return this.create(prepared.entity);
  }

  upsertPrepared(prepared) {
    if(!preparedUniversalRecords.has(prepared))throw new Error("UNVERIFIED_GEOMETRY_PREPARATION");
    const entity=prepared.entity,objectId=entity.identity.objectId;
    const existing=this.objects.get(objectId);
    if(!existing)return this.createPrepared(prepared);
    if(existing.update(entity))return existing;
    existing.dispose();this.objects.delete(objectId);
    this.legacyIds.delete(existing.entity.id);
    return this.createPrepared(prepared);
  }

  create(entityInput) {
    const entity = normalizeUniversalEntity(entityInput);
    const objectId = entity.identity.objectId;
    const existing = this.objects.get(objectId);
    if (existing) {
      if (existing.entity.id !== entity.id) throw new Error("OBJECT_ID_COLLISION: " + objectId);
      return existing;
    }
    this.identityRegistry.claim(entity.identity, entity.id);
    const aliasOwner = this.legacyIds.get(entity.id);
    if (aliasOwner && aliasOwner !== objectId) throw new Error("LEGACY_ID_COLLISION: " + entity.id);

    const rendered = new UniversalRenderedEntity({
      entity,
      atlasSize: this.atlasSize,
      topologyOptions: this.topologyOptions,
      palette: this.palette,
      enableDisplacement: this.enableDisplacement,
    });
    this.objects.set(objectId, rendered);
    this.legacyIds.set(entity.id, objectId);
    return rendered;
  }

  upsert(entityInput) {
    const entity = normalizeUniversalEntity(entityInput);
    const objectId = entity.identity.objectId;
    const existing = this.objects.get(objectId);
    if (!existing) return this.create(entity);
    if (existing.update(entity)) return existing;
    existing.dispose();
    // The primary index is always the canonical objectId, never the legacy alias.
    this.objects.delete(objectId);
    this.legacyIds.delete(existing.entity.id);
    return this.create(entity);
  }

  get(id) {
    const key = String(id);
    return this.objects.get(key) ?? this.objects.get(this.legacyIds.get(key)) ?? null;
  }

  remove(id) {
    const key = String(id);
    const objectId = this.objects.has(key) ? key : this.legacyIds.get(key);
    const rendered = objectId ? this.objects.get(objectId) : null;
    if (!rendered) return false;
    rendered.dispose();
    this.objects.delete(objectId);
    this.legacyIds.delete(rendered.entity.id);
    return true;
  }

  tick({ camera = null, viewportHeight = 900, time = 0, budget = 1, reducedMotion = false } = {}) {
    for (const rendered of this.objects.values()) {
      rendered.updateFrame({ camera, viewportHeight, time, budget, reducedMotion });
    }
  }

  dispose() {
    for (const rendered of this.objects.values()) rendered.dispose();
    this.objects.clear();
    this.legacyIds.clear();
    this.identityRegistry = new ObjectIdentityRegistry();
  }
}

export function createUniversalObjectRenderer(options = {}) {
  return new UniversalObjectRenderer(options);
}
