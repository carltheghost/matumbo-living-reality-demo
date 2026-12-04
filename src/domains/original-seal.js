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
} = {}) {
  if (!cryptoProvider?.getRandomValues || !cryptoProvider?.subtle?.digest) {
    throw new Error("Secure Web Crypto is required; Original Seal creation fails closed");
  }
  await assertCanonicalUniversalEntity(objectRecord);
  const boundObjectId = objectId(objectRecord.identity.objectId);
  const sealId = createObjectId({ cryptoProvider });
  const lineageId = createLineageId("matumbo.original-seal", sealId);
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

  const snapshot = () => freeze({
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
    interiorRegions: REGIONS,
    events,
    simulation: true,
    boundary: ORIGINAL_SEAL_BOUNDARY,
  });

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
  });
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
    const snapshot = freeze({
      objectId: (await seal.getSnapshot()).objectId,
      regionId: region.regionId,
      parentRegionId: region.parentRegionId,
      depth: region.depth,
      navigationTarget: region.navigationTarget,
      cameraAuthority: "local-viewer",
      cameraMode: "independent-interior",
      viewRevision,
      selectedObjectId: region.regionId,
      canonicalMutation: false,
    });
    if (typeof viewContext?.applyInteriorSnapshot === "function") viewContext.applyInteriorSnapshot(snapshot);
    return snapshot;
  }

  function exit() { currentRegionId = null; return freeze({ exited: true, currentRegionId }); }
  function getSnapshot() { return freeze({ currentRegionId, viewRevision, regions: seal.getInteriorRegions() }); }
  return Object.freeze({ enter, exit, getSnapshot });
}
