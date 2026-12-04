# Original Seal — interior-content contract v1

## Rule

An interior is an information address, not an empty navigable volume. Every region in the Original Seal snapshot MUST carry at least one source-addressed content item. Navigation returns that content with the region snapshot. Empty regions are invalid.

The extension is bound to one fully validated `matumbo.living-object/3.1` record by `objectId`. It does not modify the closed Object-One 3.1 schema or create a second world authority. Evidence, provenance, transformations, nested content, integrity and settlement commitments remain sourced from the canonical Object-One record. The Original Seal extension adds title/holder/deed lifecycle and region-to-content addressing.

## Content item shape

Each region content item has:

- `contentId`: stable identifier within the region;
- `kind` and `label`: typed presentation metadata;
- `value`: the actual canonical value or a structured reference;
- `sourcePath`: path into Object-One or Original Seal extension;
- `ownerObjectId`: canonical parent object identity;
- `present`: whether the source value exists.

The public schema requires each region to contain at least one item and fixes `empty=false`.

## Original Seal region map

| Region | Canonical content |
|---|---|
| Outer Ring | Collectible title/edition/creator/genesis date; Object-One identity; deed/provenance index; current lifecycle and holder state |
| Inner Ring | Six canonical evidence regions: `lens:writers`, `lens:h2h`, `lens:form`, `lens:transitive`, `lens:own-read`, `lens:possession`. Each value comes from `information.evidence.sixLenses` with semanticSurface region fallback |
| Seal Chamber | Append-only ownership and transfer history; nested object/content references from `information.content`; transformation deeds; provenance deeds |
| Original Core | Immutable Original Seal genesis; Object-One integrity commitment; settlement/deed commitments from `settlementCapsule`; interior directory |

If a canonical source is genuinely absent, its item remains present as a typed missing-value record with `present=false` and `value=null`. This is an explicit data gap, not a silently empty room. It must never be replaced by fabricated evidence.

## Navigation and permissions

Interior entry requires an authenticated SessionContract `view.inspect` command scoped to the exact session, canonical object ID and region ID. The returned ViewContext snapshot includes the selected region's actual `content` and `contentCount`. It is a presentation projection; it cannot mutate canonical world state.

The existing `inspect` permission is sufficient. SessionContract continues to decide who may inspect; ViewContext describes the region and content currently presented. No new authority or permission bit is introduced.

## Verification

Focused tests assert:
- all four regions are present and non-empty;
- all six evidence IDs are represented in canonical order;
- evidence values are sourced from Object-One;
- outer ring contains title, identity and deeds;
- chamber contains ownership events and nested object references;
- core contains genesis, integrity and settlement commitments;
- content is embedded in the seal snapshot and returned on authorized interior entry;
- object/session/region mismatches fail closed.

This is a domain/data contract. It does not by itself implement the renderer's camera clipping, geometric traversal or visible 3D nested-object mounting.

## CI repair checkpoint — 2026-12-04, PR #211

Starting head: `b610c7c4b630a0af44fb5fdb914771b139421171`.
Both reported failures stopped while loading the test module, before any of
the 13 Seal cases executed:

- [Pull request run 47306431133, job 144950511770](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47306431133/job/144950511770).
- [Push run 47306421710, job 144950480972](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47306421710/job/144950480972).

The reproducible error was `ERR_MODULE_NOT_FOUND` for
`src/contracts/session-contract.js`, imported by `tests/original-seal.test.mjs`.
The dependency was absent from this branch. The repair includes the exact
canonical SessionContract source and schema from PR #206 at
`781e06eea170a74c870f313435ce01128ac402a4`, using their original paths.
The [upstream contract documentation](https://github.com/carltheghost/matumbo-living-reality-demo/blob/781e06eea170a74c870f313435ce01128ac402a4/docs/SESSION_CONTRACT_V1.md)
remains the dependency's specification.

| Artifact | Git blob |
|---|---|
| Original Seal implementation, unchanged | `b5382e994185eddb1b44f803a893215cd8a079af` |
| Original Seal schema, unchanged | `4956fe42c47e0e6b93608c26dcb7e461bb1b0f77` |
| Canonical SessionContract implementation | `0b382690a40ac630d3e8ddd56fee72e323855b81` |
| Canonical SessionContract schema | `697d4d30063cfcc554aa2f218bcee578cefca062` |

Restoring that dependency alone makes the original, unmodified 13 Seal tests
pass. Four additional integration test groups now exercise actual Web Crypto
authentication across every Seal region: Cast and QR bindings, signature and
destination tampering, world/version/receiver binding, replay, exact expiry,
authenticated revocation and denied inspection. The invariant is that a
rejected inspection cannot change the selected region, view revision or
applied view; failed tampering must not consume a later legitimate command.

The full suite also exposed an independent clean-checkout setup failure:
`geometry-artifact-indexeddb.test.mjs` and `universal-reality-bridge.test.mjs`
require `fake-indexeddb`. The Seal workflow now installs version `6.2.4`,
matching the existing Object-One and SSF workflows, with lifecycle scripts
disabled. The full regression gate and every original Seal assertion remain.

Local verification on Node `v24.22.3`:

```sh
npm install --ignore-scripts --no-save --package-lock=false fake-indexeddb@6.2.4
node --test tests/original-seal.test.mjs  # 35 passed, 0 failed, 0 skipped
npm test                               # 2144 passed, 0 failed, 0 skipped
```

Source syntax, the one-original schema constraints and `git diff --check`
also pass. A separate reviewer reproduced the 35 focused passes and verified
the canonical blob identities. These are contract tests, not physical device
or renderer acceptance.

Next gate: the pushed head must complete the hosted Node 22 workflow. Local
passes and queued runs do not establish hosted CI success. Integration
consumers must include this canonical SessionContract dependency alongside
the Seal implementation and its authoritative test suite. Tumbo retains
merge authority.

## Main-world registration and coin viewer

The main Reality Assembly exposes one feature, \`original-seal\`, backed by one registered canonical Object-One record. The stable object identity is \`obj_6d6174756d626f2d6f726967696e616c\`; the runtime Original Seal instance has its own genesis ID and hash. The world registry is read-only after registration and rejects a second object.

The viewer is a new implementation in \`src/render/original-seal-viewer.js\`. It does not reuse the interior TorusGeometry/CylinderGeometry decorations as a coin. It asks the existing geometry generator registry for the exact generator ID, version, and parameters carried by \`objectRecord.geometry\`, verifies the generated topology hash against the canonical record, and uses that generated mesh as the coin. The declared source is \`matumbo.geometry.universal.token-coin@1\`; its existing generator is the 48-segment cylinder token-coin family with 0.38-unit thickness. The viewer-only parent transform changes presentation orientation/scale; the canonical mesh transform remains on the mesh.

The viewer mounts its region panel through the existing \`RealityAssembly.mountFeatureSurface\` adapter. The coin mesh carries the existing assembly feature identity in \`userData.assemblyId\` and is added to the existing raycast target array, so it remains selectable through the existing Reality Assembly interaction path. The four regions are entered in parent order: Outer Ring → Inner Ring → Chamber → Core.

The main-world bootstrap hashes the current SIMFABRIC projection and binds the local inspection session's world version to that hash. Owner and viewer endpoints complete an HMAC-SHA-256 challenge/proof/acknowledgment handshake. Each \`view.inspect\` command is signed, sequence-checked, permission-checked, and scoped to the canonical object and region. The receiver signs the resulting region snapshot; the owner verifies the snapshot proof before the viewer displays it. Pairing material is generated at runtime and held in memory only; it is not written to the repository or browser storage.

This is a local authenticated demo session, not a remote identity provider or cross-device trust service. The record is a simulated maTumbo object, not legal title, a wallet balance, a chain asset, a custody claim, a sale, or real-world value. The viewer does not claim remote persistence or cross-device registration.
