# SEAL Inside-Navigation — Engineering Audit and Standard

Audit base: `main` at `553163f62f09c1750b24da94bb35526958cf4712`. This report separates direct source observations, static hypotheses and unmeasured performance claims.

## Product requirement

Every eligible object is both an inspectable object and a navigable space. Users must be able to orbit/zoom its exterior, enter its interior, navigate within its own scale, select nested contents, return to its exterior, and restore the exact previous view. The Seal coin is the acceptance reference. No second world, renderer or object identity system is permitted.

## Five-point /goal review

### 1. Performance: evidence and measurement gap

**What is directly established:** `src/render/reality-assembly.js:update()` performs repeated DOM and geometry work while active. At the audited baseline around lines 781–806 it updates spatial objects, matrix worlds, CSS3D surfaces, panel frames, queries UI elements, calls `getComputedStyle` and `getBoundingClientRect`, computes selected surface projections and sizes, and iterates focused labels/occupied regions. This is a credible hotspot candidate.

**What is not established:** no reproducible device benchmark or profiler trace was available in this run. Therefore no 100x speedup, frame-time reduction, memory reduction or bottleneck ranking is claimed.

**Benchmark protocol required before optimization:**
- Same commit, device, browser, viewport, scene seed and object count.
- 30-second warmup then 120-second capture, repeated 5 times.
- Measure p50/p95/p99 frame time, missed-frame ratio, JS heap delta, draw calls, triangles, texture memory and CPU/GPU utilization.
- Separate idle overview, object selected, deep inside-navigation, 100/500/1,000 object scenes, phone low-power and desktop.
- Record build SHA and raw trace; compare medians and confidence ranges.
- Add a regression budget: p95 frame time, allocation rate and interaction latency must not regress.

**Optimization candidates, not yet applied:** cache occupied DOM rectangles behind ResizeObserver/MutationObserver/visibility invalidation; avoid repeated full DOM queries in the animation loop; only re-fit selected panels when camera/object/viewport revision changes; materialize CSS3D surfaces only when dirty. Preserve accessibility focus and panel placement behavior.

### 2. Dead code: evidence-based deletion candidates

Candidate: `createSideReality(featureId)` in `src/render/reality-assembly.js` around line 470. Repository search for `createSideReality(` found only its definition. That is a signal, not sufficient deletion proof. It may have dynamic/reference-driven use or side effects.

Before deletion:
1. Trace every internal helper and state map it touches.
2. Search dynamic references and feature registration.
3. Inspect tests and generated/runtime invocation paths.
4. Add a test proving no observable behavior depends on it.
5. Remove in a separate PR and run all assembly, mobile, keyboard, focus and feature-surface regressions.

No code was deleted in this audit. "Delete half" is not a quality metric; preserving accepted behavior is mandatory.

### 3. Edge-case and logic audit

**Inside navigation**
- Empty, inverted, zero-volume and non-finite bounds.
- Nonuniform scale, rotated objects, nested transforms and stale world matrices.
- Very thin coins/medallions: entry face must be chosen from local/world bounds and interior clearance.
- Camera near/far clipping and min/max OrbitControls distances at tiny and huge scales.
- Object deleted/replaced while inside.
- Parent object moved, scaled or rotated during entry.
- Nested object navigation and breadcrumb/back-stack.
- Escape, browser Back, XR session end, pagehide and assembly close must restore the prior camera.
- Two endpoints must not overwrite each other's camera authority.
- Reduced motion and touch-only operation.
- Avoid moving or mutating canonical object/domain state merely to move the observer.

**Cast / QR / session**
- Receiver substitution, replay, cross-room/session update, duplicate snapshot, stale revision, oversized payload, expiry, revocation, sender disconnect, duplicate sender, relay outage, reconnect race and capability leakage in URL/log/referrer.
- Relay owner-auth and role binding; receiver capability must be single-use.
- Do not treat a QR code as hardware identity.
- Do not treat Cast platform session as independent end-to-end cryptographic authentication.
- No PC listener, custom PC discovery, exposed Docker, TV-to-PC socket or Tailscale route.

### 4. Architecture re-evaluation

Dual-path remains the right product architecture:
- Google Cast is the low-friction accelerated path on supported devices.
- QR + hosted relay is the browser-compatible TV/projector path.
- Both consume one transport-neutral SessionContract and ViewContext.
- Both must mount the same canonical Lens Stage renderer.
- Each endpoint has a separate session and camera authority.
- XR is another presentation adapter, not a second world.

Changes to the technical solution:
- Introduce a dedicated **InsideNavigation** capability separate from OrbitControls, TransformControls and world mutation.
- InsideNavigation uses world-space bounds and a saved observer context; it never modifies object identity or canonical world geometry.
- Add object-space coordinate transforms and a nested navigation stack in the full implementation.
- Require one canonical renderer adapter for Cast, QR and XR.
- Keep transports out of the renderer and keep session authorization out of camera controls.

### 5. Top-tier engineering standard

A change is complete only when:
1. The user's real interaction path is wired, not merely an exported helper.
2. Tests cover positive, negative, boundary, lifecycle and adversarial cases.
3. Tests are run; exact command, commit and results are recorded.
4. CI is completed green; queued is not green.
5. Performance claims include reproducible traces and comparison.
6. Security boundaries are enforced by code and tests.
7. No duplicate scene/world/renderer is introduced.
8. Reduced motion, keyboard, touch, XR exit and pagehide are tested.
9. Failure ledger entry is added for every discovered defect and linked to its fix.
10. PR describes exactly what is implemented, what is not, and what device tests remain.
11. No merge/deploy without Tumbo approval.
