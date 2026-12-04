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


## Revision round — December 4, 2026

### Durable home anchors
- The authority is the authenticated SQLite ObjectSpace API, not browser storage.
- GET permits explicit objectspace:read, owner or recovery scope; PUT remains owner-only.
- Writes use BEGIN IMMEDIATE, expected revision (If-Match), a conditional update and an append-only movement deed.
- Local storage is write-through cache only. Registry startup never loads it as authority.
- The server returns epoch-second lease expiry; the client validates the same unit.
- A new registry/device reloads the durable record from the server. Python API tests cover restart, read-only receiver scope and concurrent CAS.

### Anchor provenance and recovery
- Provenance is authored-canonical, owner-approved, temporary-observed-fallback, or missing-anchor.
- seed() accepts only authored/owner-approved anchors. Renderer observations are diagnostics only.
- recoveryPolicy is independent from movePolicy. It defaults to manual; an owner must explicitly register system-recovery to permit automatic recovery.
- Permanent relocation remains owner-only CAS and produces a server movement deed.
- Temporary recovery obtains a revision-bound, short-lived server lease, applies the renderer correction, then completes an audit deed. It never changes the permanent anchor revision or transform.
- A stale report is rejected before renderer mutation. If lease completion fails, the observed renderer transform is restored when possible.

### Transactional ObjectSpace entry and exit
1. Resolve the canonical object and pinned world/session.
2. Build and validate canonical content manifest (generic #215 projection, Object-One #217 contract, exact #211 Seal snapshot).
3. Resolve geometry and collision/occluder data.
4. Stage geometry and inspectable artifacts without mounting them.
5. Start the existing #205 movement transition.
6. Commit staged resources and the navigation stack only after movement completion.
7. Publish the revision/session-bound snapshot.

Any failed pre-commit step disposes staged resources and rolls the observer back. Exit waits for movement completion before changing the hierarchy. Interrupted transitions are cancelled and restore the prior observer state.

### Gates, content and device resource limits
- #209's independent navigator was removed; the hierarchy module is a pure content/path adapter.
- Interior Gates use #217's canonical relationship resolver and destination view.inspect authorization. Relationships are revalidated after the asynchronous authorization boundary.
- Content requests bind object revision, region, world version and session. Stale responses fail closed.
- Manifest cache uses bounded LRU. Mounted artifacts are capped by device capability; inactive ancestors can be evicted and remounted on return.
- Ancestor-pointing links return through the existing stack; cycles and excessive depth are rejected.
- The exact #211 Original Seal source is retained. All four authenticated regions are validated and mounted as spatial content artifacts.

### Browser and XR acceptance automation
- tests/browser-objectspace-smoke.mjs exercises real static app boot on desktop and touch/mobile emulation, Reality Assembly, OrbitControls, TransformControls availability, reduced motion, interior entry/content/exit and page teardown.
- tests/immersive-session.test.mjs exercises XR start/end and restoration on the existing renderer.
- tests/world-movement.test.mjs carries exact camera/projection/OrbitControls/occluder restoration, collision/clearance, nested return, cancellation and destroy assertions.
- Browser automation is not a physical headset/phone acceptance claim. The final physical-device matrix remains a release gate.


### Cross-device presentation identity
- ObjectSpace worldVersion is derived from the canonical worldVersion/revision, falling back to schema version; it is not derived from a per-device projection timestamp.
- The runtime constructs a validated ViewContext v1 from the single movement snapshot and authenticated session context when no host-supplied ViewContext provider is installed.
- Endpoint snapshots are checked for exact objectSpace and interior content parity. Updates retain each endpoint's original session/receiver binding. Returning to the exterior publishes an explicit clear-interior update.
- Object selection changes advance ViewContext revision even when publication is deferred until the ObjectSpace transaction commits.
