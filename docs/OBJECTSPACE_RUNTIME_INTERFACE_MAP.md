# ObjectSpace Stage 0 — Unified Interface Map and Integration Strategy

Baseline: `main` at `be6a6405976203d52354e5af1e162db0bf1d822c` (Tumbo-approved ObjectSpace baseline).

## Public ownership map

| Concern | Canonical owner | Public interface | Must not own |
|---|---|---|---|
| Object identity, anchor and content record | `src/domains/object-space.js` on main | `buildObjectSpaceRecord`, `validateObjectConnection`, `validateObjectSpaceContent` | Camera state or renderer |
| Movement and camera runtime | PR #205 / Eli | `world-movement.js`, ViewContext v1 | Object ownership or evidence authority |
| Interior local-space safety | PR #208 safety extraction | bounded enter/move/exit primitive integrated under runtime | Second camera authority |
| Interior hierarchy and content projection | PR #209 / Elia | object information manifest and region/child traversal | Canonical record mutation |
| Original Seal ownership and inspect authorization | PR #211 / Elisa | Original Seal extension + SessionContract `view.inspect` | Renderer/camera authority |
| Information/placement verification | PR #212 / Eli | home-anchor verifier and content projection | Autonomous permanent relocation |
| Consolidation and regression | PR #214 / Elias | this interface map and equivalence gates | Duplicate runtime |

## ObjectSpace main-baseline contract audit

Directly inspected at the baseline:
- `src/domains/object-space.js` exports `OBJECT_SPACE_SCHEMA`, `OBJECT_SPACE_CONTENT_SCHEMA`, `validateObjectConnection`, `isWithinAllowedDrift`, `canMoveObject`, `validateObjectSpaceContent`, and `buildObjectSpaceRecord`.
- Connection fields: `anchorId`, `anchorPosition`, `position`, per-axis `allowedDrift`, explicit `movePolicy`, `returnDestination`, and `coordinateFrame`.
- Content kinds: `evidence` with `sourceId`, `history` with `eventId/occurredAt`, and `object` with `objectRef`.
- Content objectId must match the record objectId; empty arrays and duplicate item IDs fail.
- `isWithinAllowedDrift` validates a per-axis envelope around anchorPosition.
- `canMoveObject` returns policy permission for fixed/owner/system/delegated modes.

## Required contract amendments for unified implementation

1. Tolerance is 0.05 × parent reference scale, measured in parent-local coordinates. Store the actual drift envelope in the connection record; do not bury the tolerance as a renderer constant.
2. Permanent relocation is owner-only and compare-and-swap against `placementRevision`. Temporary navigation/movement permission is distinct from permanent relocation authority.
3. Child anchors are parent-relative; parent movement transforms descendants without changing their local canonical anchor.
4. Add `parentObjectId`, `placementRevision`, and a stable anchor transform (position, rotation, scale) through a versioned schema extension, not by silently changing v1 semantics.
5. Interior content remains source-addressed and canonical. Renderer-generated spatial artifacts are projections, never new evidence.
6. Missing values are explicit unavailable records; empty/unknown-only interiors are not enterable.
7. ViewContext owns observer/camera state; ObjectSpace owns object identity, placement and content. Neither can authorize the other's mutations.

## One-runtime interface

The only runtime allowed to mutate observer/camera state is Eli's `world-movement.js` / ViewContext v1 integration on the existing Three.js renderer.

The interior navigator is a subordinate strategy consumed by that runtime:
- `enter(objectId, regionId)`
- `move(localPosition)`
- `enterChild(childObjectId)`
- `exit()`
- `getSnapshot()`
- `getBreadcrumbs()`

The strategy returns validated local-space poses and restoration data to the runtime. It does not instantiate a camera, OrbitControls, renderer, scene, animation loop or independent ViewContext authority.

Content projection consumes canonical ObjectSpace / Object-One / Original Seal records and returns typed region manifests. It never invents evidence/history.

## Integration branch strategy

- PR #205 remains the runtime owner. Do not copy its camera or movement implementation into another branch.
- PR #208 contributes local-space bounds, clearance, occluder handling, exact restore and edge-case tests. Extract these into the #205 runtime's subordinate interior strategy.
- PR #209 contributes canonical content manifests, four Seal regions, nested-object traversal and content-aware snapshots. Adapt these to ObjectSpace v1 and Elisa's authenticated inspect contract.
- PR #211 remains authority and Seal record owner; its region IDs and source-path contracts are authoritative for the Seal.
- PR #212 contributes the home-anchor verifier and information projection. Permanent correction must be owner-authorized CAS; verifier alone does not move objects.
- PR #210 is deprecated. Keep its restoration/bounds tests as regression fixtures; remove its duplicate controller only after equivalent tests pass against the consolidated implementation.
- PR #213 remains closed as superseded. Its remaining Reality Assembly wiring, docs and FL-007 work are compared against this baseline and selectively ported here; no reopening.
- Elias's new PR #214 carries Stage 0 interface map, failure-ledger reconciliation and only the compatible integration deltas. It must not create a second navigation controller.

## Required equivalence gates before retiring #210

- Same enter/move/exit API behavior.
- Local bounds and clearance validation.
- Non-finite and tiny-interior rejection.
- Designated occluder-only visibility changes.
- Exact restoration of camera pose, orientation, target, near/far, zoom and control limits.
- Nested parent return and pagehide/XR-end cleanup.
- Canonical content required before entry.
- ViewContext revision/authority rules preserved.
- Full focused suites pass and CI completes green.

## Current evidence boundary

This PR freezes the public interface and integration strategy only. It does not claim that PR #205/#208/#209/#211/#212 have merged, that a physical Seal coin mesh is connected, or that a deployed nested experience works. All seal CI must be completed green before merge; queued runs are not green.
