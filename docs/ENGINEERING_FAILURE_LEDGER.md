# Engineering Failure Ledger

This ledger records verified defects, failed assumptions, test failures and unverified risks. Entries are never rewritten as successes; a correction links to the original entry and records its evidence. "Not reproduced" is not the same as "fixed".

## Entry format

- ID and date
- Component / commit
- Symptom and impact
- Reproduction and evidence
- Root cause (confirmed / suspected / unknown)
- Fix and commit / PR
- Regression test
- Verification state: open, mitigated, fixed-and-tested, not-reproduced, or unverified
- Remaining risk

## Ledger

### FL-001 — Reality Lens interior navigation did not exist as a reusable entry/exit contract
- Date: 2026-12-04
- Component: `src/render/reality-assembly.js` and canonical camera controls
- Symptom: the audited baseline exposes camera orbit, feature selection and object manipulation, but no generic public API for entering an object's bounded interior and restoring the outside camera.
- Impact: user can inspect an object's exterior; inside navigation cannot be assumed from orbit/zoom.
- Evidence: direct source at main `553163f62f09c1750b24da94bb35526958cf4712`; `reality-assembly.js:744–763` saves/restores the assembly camera; no reusable inside navigation interface was found in the inspected source.
- Root cause: confirmed architectural gap in the inspected assembly API; not proof that no other hosted implementation exists.
- Proposed fix: new `src/render/inside-navigation.js` bounds-based camera planner and restore controller; Reality Assembly exposes `enterInside`, `exitInside`, and `getInsideSnapshot`.
- Regression: `tests/inside-navigation.test.mjs`.
- State: implemented on Elias branch; not run in full repo CI; no end-to-end UI or coin-specific bounds test yet.
- Remaining risk: no Seal coin feature ID/bounds mapping or visible Enter/Exit control has been verified. This is an API foundation, not yet a complete user-facing coin walkthrough.

### FL-002 — Production XR was incorrectly described as having no production call site
- Date: 2026-12-04
- Component: `src/main.js` / `src/render/immersive-session.js`
- Symptom: earlier audit statement said XR controller was only imported or used in tests.
- Impact: risk of duplicate initialization or unnecessary rewrite.
- Evidence: `main.js:8` import; `:9001–9011` instantiation; `:6573–6576` AR request; `:9239` VR event; `:9302–9312` pagehide cleanup at base `553163f62f09c1750b24da94bb35526958cf4712`.
- Root cause: earlier source inspection was incomplete.
- Fix: authoritative M0 map corrected; do not add a second XR controller.
- Regression: source/call-graph audit in `docs/CAST_XR_M0_SOURCE_MAP.md`.
- State: source finding corrected; physical headset acceptance still unverified.

### FL-003 — Reality Assembly per-frame DOM/layout work is a performance risk
- Date: 2026-12-04
- Component: `src/render/reality-assembly.js:update()`
- Symptom: each active frame recomputes occupied DOM rectangles and styles; selected-surface sizing/projection and CSS3D surface materialization are also called in the update path.
- Evidence: baseline `reality-assembly.js:781–806` and `:809+` (line positions at audited baseline). In particular, `getComputedStyle`, `getBoundingClientRect`, spread/array construction and `materializeSurfaceObjects` appear in the frame update path.
- Root cause: confirmed repeated work in source; its measured frame-time cost is unknown.
- Proposed fix: cache static UI occupancy until ResizeObserver/MutationObserver/visibility changes; update selected-surface geometry only when camera/object/viewport revision changes; bound CSS3D materialization to dirty surfaces.
- State: open; no performance numbers claimed.
- Remaining risk: optimization must preserve focus pinning, mobile layout and dynamic panels.

### FL-004 — `createSideReality` appears unreferenced in the audited Reality Assembly module
- Date: 2026-12-04
- Component: `src/render/reality-assembly.js`
- Symptom: repository code search for `createSideReality(` returned only its definition.
- Evidence: function definition around line 470 at baseline; no other search result/call site found in the repository search.
- Root cause: unknown; it may be intended for a future path, invoked through a reference not matched by the search, or stale code.
- Proposed action: do not delete yet. Trace its inner helpers, DOM/data side effects, dynamic references and tests. Remove only in a separate PR after dead-code proof and regression coverage.
- State: deletion candidate only; not deleted.

### FL-005 — Cast and QR transport claims exceed hardware evidence if treated as shipped
- Date: 2026-12-04
- Component: parallel transport branches / presentation adapters
- Symptom: sender/receiver transport code and QR client do not by themselves prove canonical Lens Stage rendering on a physical TV.
- Evidence: PR #203 has Cast/QR client work; PR #204 describes relay Worker, E2E codec and dual-path orchestration but explicitly says Worker deployment, owner-auth binding, route hookup and physical acceptance remain outstanding. Main baseline does not include unmerged PR code.
- Root cause: distinction between transport handshake and actual rendered presentation.
- Fix: M3 acceptance must mount one canonical Lens Stage adapter and test on a physical TV; PR descriptions must distinguish client code, backend code, deployment and device acceptance.
- State: open until M3 physical acceptance.

### FL-006 — Lyra license boundaries must not be collapsed
- Date: 2026-12-04
- Component: TriBrain model/data sourcing
- Symptom: risk of treating public model code, weights and custom dataset as one license.
- Evidence: Lyra's public descriptions report Apache-2.0 code, CC-BY-NC-4.0 released weights and CC0 custom identity dataset.
- Root cause: distinct artifacts have distinct licensing provenance.
- Fix: maintain separate code/model/weights/dataset license manifests; exclude non-commercial weights from commercial distribution unless separately licensed.
- State: guidance recorded; legal provenance for any future imported artifact must be checked individually.
