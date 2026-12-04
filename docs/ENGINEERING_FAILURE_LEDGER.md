# Engineering Failure Ledger

Entries remain immutable in meaning. A correction links to the prior finding; "not reproduced" is not "fixed".

## FL-001 — Reusable interior navigation contract missing
- Date: 2026-12-04; source: main baseline `553163f62f09c1750b24da94bb35526958cf4712`.
- Symptom: Reality Assembly could orbit/focus objects but lacked a generic interior entry/exit API.
- Fix: `src/render/inside-navigation.js`; PR #210 foundation, continued in PR #211.
- State: API foundation implemented; Seal-specific UI/geometry and hardware tests remain open.

## FL-002 — XR production call-site finding was reported incorrectly
- Evidence: `src/main.js:8, 9001–9011, 6573–6576, 9239, 9302–9312`.
- Correction: controller is instantiated and has AR/VR event paths. Physical headset acceptance remains unverified.
- State: source finding corrected.

## FL-003 — Reality Assembly per-frame DOM/layout work
- Evidence: `src/render/reality-assembly.js:update()` reads computed styles and element bounds and recomputes selected-surface placement.
- State: performance hotspot candidate; no measured profiler baseline yet.

## FL-004 — `createSideReality()` possible dead code
- Evidence: repository search found definition but no call site.
- State: deletion candidate only; not deleted pending dynamic-reference and side-effect audit.

## FL-005 — Transport handshake is not a rendered TV world
- State: open until shared Lens Stage is mounted and physical TV/projector acceptance passes.

## FL-006 — Lyra code, weights and dataset license boundaries differ
- State: provenance guidance recorded; each imported artifact requires independent license verification.

## FL-007 — Empty geometric interiors
- Date: 2026-12-04.
- Component: ObjectSpace / Reality Assembly.
- Symptom: camera navigation could enter an interior without any canonical evidence, history or nested-object records.
- Impact: user reaches an empty room instead of finding the information belonging to the object. This violates the object-native information rule.
- Root cause: confirmed contract gap: geometry/navigation was modeled independently from canonical interior content.
- Fix: `src/domains/object-space.js` binds anchor/place, allowed drift, movement authority, return destination and typed canonical content. Inside navigation rejects missing/empty content.
- Tests: `tests/object-space.test.mjs`; inside-navigation empty-content regression.
- State: implemented on Elias feature branch; CI and full production data migration not yet verified.
- Remaining risk: feature records without real sources or child records will fail closed. Do not fabricate evidence to populate them.
