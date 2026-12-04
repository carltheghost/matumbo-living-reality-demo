# PR #214 — consolidated acceptance revision

Base: `22480b6b07e2da117855ae0b2b81e14207373341`  
Owner: Eliana  
Scope: canonical placement acceptance, durable owner/CAS mutation, regression gates and migration boundary.

## Canonical placement policy

The only accepted drift rule is:

`Dmax = 0.05 × S`

- `S` is the largest positive component of the canonical anchor's recorded local scale.
- Drift is Euclidean distance in the declared parent-relative coordinate frame.
- The measurement API accepts the canonical placement record and observed local pose; it does not accept an independent caller-provided scale.
- Parent identity must match.
- Position, quaternion rotation and anisotropic scale are compared.
- One `placementRevision` is used for optimistic concurrency.

Legacy per-axis ObjectSpace v1 `allowedDrift` is not used by the canonical policy. It can only enter through `adaptLegacyAllowedDrift()`, which rejects an envelope whose Euclidean diagonal exceeds the canonical Dmax. The old ObjectSpace v1 validation API remains for backwards compatibility with existing consumers until a separate versioned schema migration is approved; new placement decisions must use `object-space-placement.js`.

## Durable relocation

`authorizeAnchorRelocation()` now requires an authoritative repository with:
- `get(objectId)` to retrieve the canonical record and authenticated owner ID;
- atomic `compareAndSwap({ objectId, ownerId, expectedPlacementRevision, nextPlacement })` to persist the new transform and increment the single revision.

The caller cannot supply the authoritative owner ID or scale. The function derives both from the stored canonical placement. Non-owners and stale revisions fail before any write. A concurrent CAS conflict is rejected by the repository. A successful result is accepted only if the repository returns the committed object, owner and incremented placement revision.

This is an injected durable authority boundary. It is not browser localStorage and must be backed by the same durable canonical owner repository used by #219/#217 before production wiring.

## Test coverage in this PR

`tests/object-space-placement.test.mjs` covers:
1. Scalar, vector and canonical-record scale input.
2. Threshold bound to stored home scale, not caller scale.
3. Euclidean diagonal boundary.
4. Parent-frame mismatch.
5. Rotation and anisotropic-scale drift.
6. Parent-relative coordinates under changed parent world transforms.
7. Negative coordinates.
8. Durable owner-authorized relocation and persisted revision increment.
9. Unauthorized relocation leaves canonical record byte-for-byte unchanged.
10. Concurrent stale writes: exactly one succeeds.
11. Reload from the durable repository returns the committed transform/revision.
12. Legacy per-axis compatibility adapter rejects envelopes outside canonical Dmax.

The repository fixture is an atomic in-memory durable-repository contract test double. It verifies the required repository semantics; it is not evidence that the production persistence adapter is deployed.

## #208 safety and #215 artifact test migration

The exact Three.js safety tests from #208 and content artifact mounting/disposal tests from #215 depend on production modules that are not present on the current main base `22480b6`. They are present on the unmerged #219 and #215 branches.

Copying those implementations into this acceptance PR would duplicate runtime/presentation source and violate the one-runtime decision. Therefore this PR records the migration target, but does not falsely claim those renderer tests are migrated or runnable on this base.

Required migration immediately after the canonical runtime/presentation modules are integrated:
- #208: camera position/quaternion/target/OrbitControls restoration; clipping/solid-path rejection; tiny/collapsed interior rejection; repeated destroy and resource disposal.
- #215: actual canonical content artifact mounting; source IDs and missing-value retention; scene/target registration; unmount and geometry/material disposal; mount failure rollback.
- Integrated negative test: rejected owner/CAS relocation leaves the canonical record and renderer transform unchanged.

These tests must land in the canonical runtime/presentation suites, not a second camera controller or duplicated content implementation.

## Complete regression gate

The PR workflow runs:
1. `node --test tests/object-space-placement.test.mjs tests/object-space.test.mjs`
2. `npm run check`
3. `npm test` (complete repository suite).

No CI result is green until the run finishes successfully. No local execution is claimed.

## Release acceptance still required

- Cross-device durable anchor adapter wired to canonical repository.
- Owner identity from authenticated principal/session, not a caller string.
- Renderer rollback on rejected/failed CAS.
- #208 and #215 tests migrated after their modules are present.
- Full suite green on the integrated merge candidate.
- Physical phone, desktop, TV, projector and supported headset tests.
- Before/after performance traces on identical hardware and scene.
- Tumbo-approved merges, GitHub Pages publication, live build identity verification and complete Original Seal journey.

No merge or deployment is performed by this PR.
