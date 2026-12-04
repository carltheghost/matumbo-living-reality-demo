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

The only runtime allowed to mutate observer/camera state is Eli's `src/render/world-movement.js` / ViewContext v1 integration on the existing Three.js renderer. Direct inspection of PR #205 head `d23b52f147c9ec5c24ffbcd20f4207e10b879caa` confirms it already exposes `enterInterior` / `exitInterior`, pinned-object checks, transition state, collision rejection and exterior-pose restoration. It also owns the canonical movement modes and ViewContext publication.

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
- PR #208 contributes local-space bounds, clearance, designated occluder handling, exact restore and edge-case tests. Extract only those safety guarantees into #205's existing `enterInterior` / `exitInterior` path; do not ship a second controller. PR #205 already has its own interior transition and collision path, so equivalence must be demonstrated before replacing anything.
- PR #209 contributes canonical content manifests, four Seal regions, nested-object traversal and content-aware snapshots. Adapt these to ObjectSpace v1 and Elisa's authenticated inspect contract. Its `object-interior-navigation.js` state machine is not another runtime owner; consume its content/hierarchy outputs through the Stage 1 adapter.
- PR #211 remains authority and Seal record owner; its region IDs and source-path contracts are authoritative for the Seal.
- PR #212 contributes the home-anchor verifier and information projection. Permanent correction must be owner-authorized CAS; verifier alone does not move objects.
- PR #210 is deprecated but not yet retired. Its `inside-navigation.js` and Reality Assembly controller are not copied. Preserve its restoration/bounds test requirements and port equivalent assertions to the #205 runtime before deleting/deprecating its duplicate controller.
- PR #213 remains closed as superseded. Direct comparison found its `reality-assembly.js` integration is based on an older assembly surface (906 lines on its branch versus 868 lines on the approved baseline) and adds a second `createInsideNavigation` camera controller; do not cherry-pick it. Its `OBJECT_SPACE_V1.md` documentation and FL-007 ledger finding are ported here. Its old camera wiring is replaced by `object-space-interior-adapter.js`, which delegates to #205. The old inside-navigation tests are not copied verbatim; their restoration/bounds assertions remain explicit equivalence gates.
- Elias's new PR #214 carries Stage 0 interface map, failure-ledger reconciliation and only the compatible integration deltas. It must not create a second navigation controller.

## Stage 1 implementation delivered on this branch\n\n- `src/domains/object-space-placement.js`: separate versioned parent-relative placement record, scale-aware 0.05 × parent reference scale envelope, owner-only permanent relocation and placementRevision compare-and-swap. This avoids silently changing main's ObjectSpace v1 semantics.\n- `src/render/object-space-interior-adapter.js`: validates canonical ObjectSpace identity/content and delegates all camera transitions to an injected canonical movement runtime. Empty content fails before movement is called.\n- Tests cover the placement envelope, owner/CAS rejection, and adapter delegation/empty-content rejection.\n- `docs/OBJECT_SPACE_V1.md` and `docs/ENGINEERING_FAILURE_LEDGER.md` carry forward the compatible #213 documentation and FL-007. FL-009 records the risk that #205's renderer restore callback must not be mistaken for owner-authorized permanent relocation.\n\n## Required equivalence gates before retiring #210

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

This PR delivers the Stage 0 interface map and Stage 1 ObjectSpace-to-runtime placement/content adapters. It does not claim that PR #205/#208/#209/#211/#212 have merged, that their CI is green, that a physical Seal coin mesh is connected, or that a deployed nested experience works. #205 remains the runtime owner; its direct integration with this adapter and the #208/#209 safety/content modules remains a coordinated follow-up. All seal CI must be completed green before merge; queued runs are not green.
