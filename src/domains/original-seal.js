/**
 * Original Seal — Object-One-bound collectible title and interior regions.
 *
 * The Object-One identity remains canonical. This extension binds an
 * immutable one-original title and addressable interior region records to
 * that objectId. It is a local simulation: no wallet, chain, sale, custody,
 * legal title, or real-world ownership is created.
 */
import { createObjectId, createLineageId } from "./living-object-identity.js";
import { assertCanonicalUniversalEntity } from "../universal/universal-entity.js";
import { hasInspectableSource } from "./object-interior-content-contract.js";

export const ORIGINAL_SEAL_SCHEMA = "matumbo.object-seal";
export const ORIGINAL_SEAL_VERSION = 1;
export const ORIGINAL_SEAL_BOUNDARY =
  "One-original collectible title rehearsal bound to a canonical Object-One identity. First-holder and transfer events are local simulated records, not legal title, a wallet, chain ownership, custody, sale, or real-world value.";

export function createOriginalSealRegistry() {
  let originalSealId = null;
  let objectId = null;
  return Object.freeze({
    claim(candidateObjectId, candidateSealId) {
      if (originalSealId !== null) throw new Error("ORIGINAL_SEAL_ALREADY_REGISTERED");
      objectId = candidateObjectId;
      originalSealId = candidateSealId;
      return true;
    },
    getSnapshot() {
      return freeze({ originalSealId, objectId, editionCount: originalSealId === null ? 0 : 1 });
    },
  });
}

const defaultOriginalSealRegistry = createOriginalSealRegistry();

const REGIONS = Object.freeze([
  Object.freeze({
    regionId: "seal:ring:outer",
    label: "Outer Ring",
    kind: "ring",
    parentRegionId: null,
    depth: 1,
    navigationTarget: "surface:outer-ring",
    description: "The outer title band and its engraved identity boundary.",
  }),
  Object.freeze({
    regionId: "seal:ring:inner",
    label: "Inner Ring",
    kind: "ring",
    parentRegionId: "seal:ring:outer",
    depth: 2,
    navigationTarget: "surface:inner-ring",
    description: "The inner annular record surrounding the chamber.",
  }),
  Object.freeze({
    regionId: "seal:chamber",
    label: "Seal Chamber",
    kind: "chamber",
    parentRegionId: "seal:ring:inner",
    depth: 3,
    navigationTarget: "volume:seal-chamber",
    description: "The addressable chamber containing the original title record.",
  }),
  Object.freeze({
    regionId: "seal:core",
    label: "Original Core",
    kind: "core",
    parentRegionId: "seal:chamber",
    depth: 4,
    navigationTarget: "volume:original-core",
    description: "The immutable one-original identity and genesis commitment.",
  }),
]);

const freeze = value => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  }
  return value;
};
const text = (value, label, max = 128) => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(label + " must be a non-empty string of at most " + max + " characters");
  }
  return value.trim();
};
const objectId = value => {
  if (typeof value !== "string" || !/^obj_[0-9a-f]{32}$/.test(value)) throw new TypeError("canonical Object-One objectId required");
  return value;
};
const timestamp = value => {
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("valid event timestamp required");
  return date.toISOString();
};
const digest = async value => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
};

export async function createOriginalSeal({
  objectRecord,
  title = "The Original Seal",
  creator = "maTumbo",
  createdAt = new Date().toISOString(),
  cryptoProvider = globalThis.crypto,
  registry = defaultOriginalSealRegistry,
  identity = null,
} = {}) {
  if (!cryptoProvider?.getRandomValues || !cryptoProvider?.subtle?.digest) {
    throw new Error("Secure Web Crypto is required; Original Seal creation fails closed");
  }
  await assertCanonicalUniversalEntity(objectRecord);
  const boundObjectId = objectId(objectRecord.identity.objectId);
  const sealId = identity?.sealId === undefined ? createObjectId({ cryptoProvider }) : objectId(identity.sealId);
  const lineageId = identity?.lineageId ?? createLineageId("matumbo.original-seal", sealId);
  if(typeof lineageId!=="string"||!/^lin_[0-9a-f]{32}$/.test(lineageId))throw new TypeError("Canonical Seal lineageId required");
  const genesisAt = timestamp(createdAt);
  const collectibleTitle = text(title, "title", 96);
  const originator = text(creator, "creator", 128);
  if (!registry || typeof registry.claim !== "function") throw new TypeError("Original Seal uniqueness registry required");
  registry.claim(boundObjectId, sealId);
  const events = [];
  let holder = null;
  let lifecycle = "sealed";
  let revision = 0;
  let genesisHash = null;

  const genesis = freeze({
    schema: ORIGINAL_SEAL_SCHEMA,
    version: ORIGINAL_SEAL_VERSION,
    sealId,
    lineageId,
    objectId: boundObjectId,
    title: collectibleTitle,
    edition: "one-original",
    editionCount: 1,
    creator: originator,
    createdAt: genesisAt,
    interiorRegionIds: REGIONS.map(region => region.regionId),
  });

  const append = (kind, actor, detail, at) => {
    const event = freeze({
      sequence: events.length + 1,
      eventId: createObjectId({ cryptoProvider }),
      kind,
      actor,
      detail,
      at: timestamp(at),
      previousEventHash: events.at(-1)?.eventHash ?? genesisHash,
    });
    return digest(event).then(eventHash => {
      events.push(freeze({ ...event, eventHash }));
      revision += 1;
      return snapshot();
    });
  };

  const snapshot = () => {
    const state = {
      schema: ORIGINAL_SEAL_SCHEMA,
      version: ORIGINAL_SEAL_VERSION,
      sealId,
      lineageId,
      objectId: boundObjectId,
      title: collectibleTitle,
      edition: "one-original",
      editionCount: 1,
      creator: originator,
      createdAt: genesisAt,
      genesisHash,
      status: holder === null ? "awaiting-first-holder" : lifecycle,
      holder,
      firstHolder: events.find(event => event.kind === "first-holder-claimed")?.actor ?? null,
      revision,
      events,
      simulation: true,
      boundary: ORIGINAL_SEAL_BOUNDARY,
    };
    return freeze({
      ...state,
      interiorRegions: buildOriginalSealInteriorContent({ objectRecord, sealSnapshot: state }),
    });
  };

  const ready = digest(genesis).then(hash => { genesisHash = hash; });
  const ensureReady = () => ready;

  return Object.freeze({
    async getSnapshot() { await ensureReady(); return snapshot(); },
    async claimFirstHolder({ actor, at = new Date().toISOString() } = {}) {
      await ensureReady();
      const claimant = text(actor, "first holder", 128);
      if (holder !== null) throw new Error("ORIGINAL_ALREADY_HAS_FIRST_HOLDER");
      holder = claimant;
      lifecycle = "sealed";
      return append("first-holder-claimed", claimant, "First holder accepted the one-original collectible title.", at);
    },
    async seal({ actor, at = new Date().toISOString() } = {}) {
      await ensureReady();
      const signer = text(actor, "actor", 128);
      if (holder === null || signer !== holder) throw new Error("ONLY_CURRENT_HOLDER_CAN_SEAL");
      if (lifecycle === "sealed") throw new Error("ALREADY_SEALED");
      lifecycle = "sealed";
      return append("sealed", signer, "Holder sealed the Original Seal.", at);
    },
    async unseal({ actor, at = new Date().toISOString() } = {}) {
      await ensureReady();
      const signer = text(actor, "actor", 128);
      if (holder === null || signer !== holder) throw new Error("ONLY_CURRENT_HOLDER_CAN_UNSEAL");
      if (lifecycle === "unsealed") throw new Error("ALREADY_UNSEALED");
      lifecycle = "unsealed";
      return append("unsealed", signer, "Holder opened the Original Seal for inspection.", at);
    },
    async transfer({ actor, toHolder, at = new Date().toISOString() } = {}) {
      await ensureReady();
      const from = text(actor, "actor", 128);
      const to = text(toHolder, "toHolder", 128);
      if (holder === null || from !== holder) throw new Error("ONLY_CURRENT_HOLDER_CAN_TRANSFER");
      if (lifecycle !== "sealed") throw new Error("SEAL_MUST_BE_CLOSED_BEFORE_TRANSFER");
      if (to === holder) throw new Error("TRANSFER_TARGET_IS_CURRENT_HOLDER");
      const previous = holder;
      holder = to;
      return append("transferred", from, "Collectible title rehearsal transferred from " + previous + " to " + to + ".", at).then(result => freeze({ ...result, transfer: { from: previous, to } }));
    },
    async verify() {
      await ensureReady();
      const recomputed = await digest(genesis);
      const chain = [];
      let previous = recomputed;
      for (const event of events) {
        if (event.previousEventHash !== previous) return freeze({ ok: false, reason: "event-chain-break", revision });
        const { eventHash, ...unsigned } = event;
        const actual = await digest(unsigned);
        if (actual !== eventHash) return freeze({ ok: false, reason: "event-hash-mismatch", revision });
        previous = eventHash;
        chain.push(eventHash);
      }
      return freeze({ ok: recomputed === genesisHash, genesisHash, recomputed, eventCount: events.length, chain });
    },
    getInteriorRegions() { return REGIONS; },
    getRegion(regionId) { return REGIONS.find(region => region.regionId === regionId) ?? null; },
    getCanonicalRecord() { return objectRecord; },
    async getInteriorContent() {
      await ensureReady();
      return snapshot().interiorRegions;
    },
  });
}

const SIX_LENS_REGIONS = Object.freeze([
  ["lens:writers", "writers"],
  ["lens:h2h", "h2h"],
  ["lens:form", "form"],
  ["lens:transitive", "transitive"],
  ["lens:own-read", "ownRead"],
  ["lens:possession", "possession"],
]);

function contentItem(id, kind, label, value, sourcePath, objectId) {
  const present = hasInspectableSource(value, kind);
  return freeze({
    contentId: id,
    kind,
    label,
    value: present ? value : null,
    sourcePath,
    ownerObjectId: objectId,
    present,
  });
}

/**
 * Materialize non-empty, source-addressed content for the four physical
 * interior regions. Values are projections of canonical Object-One fields
 * and the seal's append-only deed/event history, not duplicated authority.
 */
export function buildOriginalSealInteriorContent({ objectRecord, sealSnapshot } = {}) {
  const boundId = assertObjectOneShape(objectRecord);
  if (!sealSnapshot || sealSnapshot.objectId !== boundId) {
    throw new Error("SEAL_INTERIOR_OBJECT_BINDING_MISMATCH");
  }
  const information = objectRecord.information ?? {};
  const six = information.evidence?.sixLenses ?? {};
  const deeds = [
    ...(Array.isArray(information.provenance) ? information.provenance : []),
    ...(Array.isArray(information.transformations) ? information.transformations : []),
    ...sealSnapshot.events,
  ];
  const nested = (Array.isArray(information.content) ? information.content : [])
    .flatMap((item, index) => item && typeof item === "object" ? [contentItem(
      String(item.id ?? item.objectId ?? "nested:" + index),
      item.objectId ? "nested-object-reference" : "embedded-content",
      String(item.label ?? item.title ?? item.kind ?? "Nested content"),
      item,
      "information.content[" + index + "]",
      boundId,
    )] : []);
  const lensContent = SIX_LENS_REGIONS.map(([regionId, key]) => {
    const evidence = six[key];
    const regionIndex = objectRecord.semanticSurface.regions.findIndex(region => region.regionId === regionId);
    const canonicalRegion = objectRecord.semanticSurface.regions[regionIndex];
    const value = evidence ?? canonicalRegion?.value ?? null;
    const sourcePath = evidence != null || regionIndex < 0 ? "information.evidence.sixLenses." + key
      : "semanticSurface.regions[" + regionIndex + "].value";
    return contentItem(regionId, "evidence", canonicalRegion?.label ?? regionId, value, sourcePath, boundId);
  });
  const regionContent = {
    "seal:ring:outer": [
      contentItem("seal:title", "collectible-title", sealSnapshot.title, {
        title: sealSnapshot.title, edition: sealSnapshot.edition, editionCount: sealSnapshot.editionCount,
        creator: sealSnapshot.creator, createdAt: sealSnapshot.createdAt,
      }, "OriginalSeal.genesis", boundId),
      contentItem("seal:identity", "canonical-identity", "Object-One identity", objectRecord.identity, "identity", boundId),
      contentItem("seal:deeds", "deed-index", "Deeds and provenance", deeds, "information.provenance+transformations+OriginalSeal.events", boundId),
      contentItem("seal:live-state", "lifecycle", "Current seal state", {
        status: sealSnapshot.status, holder: sealSnapshot.holder, firstHolder: sealSnapshot.firstHolder,
      }, "OriginalSeal.lifecycle", boundId),
    ],
    "seal:ring:inner": lensContent,
    "seal:chamber": [
      contentItem("seal:ownership-history", "ownership-history", "Ownership and transfer history", sealSnapshot.events, "OriginalSeal.events", boundId),
      contentItem("seal:nested-objects", "nested-object-index", "Nested objects and embedded information", nested, "information.content", boundId),
      contentItem("seal:transformations", "transformation-deeds", "Object transformations", information.transformations ?? [], "information.transformations", boundId),
      contentItem("seal:provenance", "provenance-deeds", "Evidence provenance", information.provenance ?? [], "information.provenance", boundId),
    ],
    "seal:core": [
      contentItem("seal:genesis", "immutable-genesis", "Original genesis record", {
        sealId: sealSnapshot.sealId, lineageId: sealSnapshot.lineageId, objectId: boundId,
        title: sealSnapshot.title, edition: sealSnapshot.edition, editionCount: sealSnapshot.editionCount,
        creator: sealSnapshot.creator, createdAt: sealSnapshot.createdAt, genesisHash: sealSnapshot.genesisHash,
      }, "OriginalSeal.genesis", boundId),
      contentItem("seal:integrity", "integrity-commitment", "Object integrity commitment", objectRecord.integrity, "integrity", boundId),
      contentItem("seal:settlement", "deed-commitments", "Canonical deed and entitlement commitments", objectRecord.settlementCapsule, "settlementCapsule", boundId),
      contentItem("seal:regions", "interior-index", "Interior region directory", REGIONS, "OriginalSeal.interiorRegions", boundId),
    ],
  };
  return freeze(REGIONS.map(region => ({
    ...region,
    ownerObjectId: boundId,
    content: regionContent[region.regionId],
    contentCount: regionContent[region.regionId].length,
    empty: false,
  })));
}

function assertObjectOneShape(record) {
  if (!record || record.schema !== "matumbo.living-object" || record.version !== "3.1"
      || !record.identity || !record.semanticSurface
      || record.semanticSurface.ownerObjectId !== record.identity.objectId) {
    throw new TypeError("A canonical Object-One 3.1 record is required");
  }
  return objectId(record.identity.objectId);
}

export function createObjectInteriorNavigation({ seal, sessionContract, sessionId, viewContext = null } = {}) {
  if (!seal || typeof seal.getInteriorRegions !== "function") throw new TypeError("Original Seal region registry required");
  if (!sessionContract || typeof sessionContract.authorizeCommand !== "function") throw new TypeError("SessionContract receiver authorization required");
  let currentRegionId = null;
  let viewRevision = 0;

  async function enter({ command, regionId } = {}) {
    const region = seal.getRegion(regionId);
    if (!region) throw new Error("INTERIOR_REGION_NOT_FOUND");
    if (command?.sessionId !== sessionId || command?.action !== "view.inspect"
        || command?.payload?.objectId !== (await seal.getSnapshot()).objectId
        || command?.payload?.regionId !== regionId) {
      throw new Error("INTERIOR_INSPECTION_COMMAND_REQUIRED");
    }
    const authorization = await sessionContract.authorizeCommand(command);
    if (!authorization.authorized || authorization.permission !== "inspect") throw new Error("INTERIOR_INSPECTION_DENIED");
    currentRegionId = region.regionId;
    viewRevision += 1;
    const sealState = await seal.getSnapshot();
    const interior = await seal.getInteriorContent();
    const regionContent = interior.find(item => item.regionId === region.regionId);
    if (!regionContent || regionContent.empty || regionContent.contentCount < 1) {
      throw new Error("INTERIOR_CONTENT_MISSING");
    }
    const snapshot = freeze({
      objectId: sealState.objectId,
      regionId: region.regionId,
      parentRegionId: region.parentRegionId,
      depth: region.depth,
      navigationTarget: region.navigationTarget,
      cameraAuthority: "local-viewer",
      cameraMode: "independent-interior",
      viewRevision,
      selectedObjectId: region.regionId,
      content: regionContent.content,
      contentCount: regionContent.contentCount,
      canonicalMutation: false,
    });
    if (typeof viewContext?.applyInteriorSnapshot === "function") viewContext.applyInteriorSnapshot(snapshot);
    return snapshot;
  }

  function exit() { currentRegionId = null; return freeze({ exited: true, currentRegionId }); }
  function getSnapshot() { return freeze({ currentRegionId, viewRevision, regions: seal.getInteriorRegions() }); }
  return Object.freeze({ enter, exit, getSnapshot });
}
