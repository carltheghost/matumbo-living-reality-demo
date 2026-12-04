# Converged ObjectSpace build — December 4, 2026

## Baseline and ownership
- Base: main `be6a6405976203d52354e5af1e162db0bf1d822c`.
- `src/domains/object-space.js` remains the public ObjectSpace domain contract.
- `src/render/world-movement.js` from PR #205 is the sole camera and movement authority.
- `src/render/object-space-runtime.js` exposes enterInside, moveInside, selectRegion, openContent, enterNested, enterGate, exitInside and getInsideSnapshot.
- #209 hierarchy is adapted in `src/render/object-interior-hierarchy.js`.
- #208 bounded local-space safety is extracted to `src/render/interior-navigation-safety.js`.
- #211 Original Seal authority and schema are retained without fabricating a live Seal instance.
- #210 is not imported as a competing runtime; retire after equivalence.
- #212's placement/content correction is reconciled through the canonical home-anchor and content projection modules.
- #213 remains closed.

## Placement contract
- Schema: `matumbo.home-anchor/v1`.
- Parent-relative local transforms.
- Default tolerance fraction: 0.05.
- Maximum positional drift: `Dmax = 0.05 × max(abs(localScale.x), abs(localScale.y), abs(localScale.z))`.
- Rotation and scale are independently checked.
- Home anchors persist in browser local storage, keyed by stable world ID and schema version.
- Only the canonical owner may commit a permanent relocation.
- Relocation uses an expected revision and compare-and-swap.
- System recovery restores drift but cannot change the anchor revision or owner.
- Missing renderer objects are reported; no objects or records are fabricated.

## Infinite Dive
- Nested entry and return use the same camera and movement controller.
- Nested camera transitions preserve the exterior camera snapshot and push parent interior observer state.
- Breadcrumbs follow the nested object path.
- Interior Gates are derived only from canonical relationship/deed/portal references.
- Content regions and entries are rendered as selectable spatial artifacts, not a fixed overlay.
- Interior geometry is mounted on entry and disposed on exit; artifact count is bounded per region.
- Content remains read-only and source-addressed.

## Verification boundary
- CI must run after PR creation. Queued is not green.
- No physical phone, headset, TV or projector acceptance is claimed by source changes.
- Merge remains Tumbo's decision.
- Deployment requires green CI, Tumbo-approved merge, GitHub Pages publication, live verification and physical-device acceptance.
