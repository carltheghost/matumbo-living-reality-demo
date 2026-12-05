# Object-One Stage 1 — identity and data contract

Schema: `matumbo.living-object/3.1`

Canonical schema:
`schemas/matumbo.living-object-3.1.schema.json`

Semantic validator:
`scripts/object-one-validator.mjs`

## Identity

- New objects use 128-bit cryptographically random UUIDv7-form IDs.
- Every new canonical objectId and lineageId is generated from 128 cryptographically random bits in UUIDv7 form.
- Migration aliases are namespaced lookup keys only; they are never hashed or encoded into the new ID.
- The first migration claim generates a random UUIDv7-form ID. An in-process alias map preserves that assignment for repeated reads in the current session.
- The durable migration owner must persist the alias-to-objectId mapping alongside the normalized snapshot. Cross-restart migration stability is not claimed until that durable mapping exists.
- The exact published public 9×9 Block World loads the authored `public-block-world-fixture.js` receipt. Its opaque object and lineage IDs were randomly minted once, then stored with immutable fixture slots and their original layout/type. Fresh pages and independent receivers load those same records; loading is not a mint operation. Generator/layout drift fails until the authored receipt and public dataset revision are deliberately updated.
- Other worlds, custom dimensions, new blocks, and unknown migration aliases retain random UUIDv7-form minting. No public fixture ID is assigned through the generic migration alias registry.
- Legacy coordinate IDs receive random UUIDv7-form IDs; the old coordinate string remains only as a `legacyId` alias.
- Every renderer registry rejects a canonical-ID collision or conflicting legacy alias.
- Existing canonical `obj_<32 hex>` IDs are preserved.

No deterministic hash or coordinate value is used to generate canonical identity. Collision checks stop ingestion if two records claim one ID. Integrity hashes use SHA-256.

## Transform and Block World

Every normalized Block World block carries:
- canonical `identity.objectId` and `identity.lineageId`;
- one `transform` with named XYZ position, normalized identity quaternion, positive named XYZ scale, and revision;
- legacy `x/y/z/coordinate` projections for existing grid and renderer APIs.

Movement preserves object ID, lineage ID, nested content IDs and ownerBlockId. It advances transform revision. Open/close and content edits do not replace identity.

Block snapshots now serialize canonical IDs, legacy aliases, nested content IDs and transform revision. Older snapshots without canonical IDs receive random UUIDv7-form IDs once during normalization; the normalized snapshot carries those IDs on subsequent exports/imports. No coordinate or coordinate-sorted index is used as the ID input.

Normalization and local interactions preserve a supplied canonical lineage. The public receipt also restores the known public lineage when older snapshots omit it, and rejects a conflicting lineage for a published public ID. General custom snapshot lineage is not yet serialized; its durable owner must persist that lineage before claiming cross-restart custom-world parity.

The composed public demo now supplies `world.worldVersion` as `living-reality-public/1/block-world/1`, identifying the authored dataset and block identity receipt separately from the structural schema. Sender and receiver still enforce the same world version, exact canonical records, and presentation digest. This does not publish private worlds or turn the renderer into an identity authority.

## Renderer identity

`UniversalObjectRenderer` indexes one `UniversalRenderedEntity` and one authoritative mesh by canonical objectId. Legacy IDs are lookup aliases only. The mesh and topology surface carry the canonical objectId. The existing no-child-card mesh behavior remains intact.

## Transformation validation

`transferSemanticRegion(parent, child, regionId, informationHash, createdAt)` builds the paired parent/child update. It preserves the exact regionId, changes ownerObjectId to the child, records the parent historical reference, increments the affected revisions, and marks the result for one atomic compare-and-swap commit. The caller must supply the SHA-256 information digest from the canonical integrity service.\n\n`validateObjectSet(records)` checks:
- parent/child lineage identity;
- same regionId on source historical reference and child active region;
- ownerObjectId transfer to the child;
- no duplicate active region owner;
- matching information hash.

The renderer's geometry remapping remains a later integration stage. This PR does not claim the 0.16R / 25-degree candidate is production-certified or that shape-change remapping is deployed.

## Verification

The 19-test validator suite is `tests/object-one-validator.test.mjs`.
Block World and universal renderer regressions run in the Stage 1 workflow.
No Pages deployment is performed by this PR.
