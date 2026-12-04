# Engineering Failure Ledger

This ledger is append-only in meaning. Each entry records evidence, impact, root-cause confidence, fix and verification state. A queued CI run is not a pass. A source-level candidate is not a measured defect.

## FL-001 — Reusable inside-navigation contract missing
- Date: 2026-12-04.
- Evidence: baseline main before Seal wave had exterior orbit/focus but no unified interior entry/exit contract.
- Fix direction: one interior strategy under #205 movement/ViewContext; #208 safety extracted, #209 hierarchy/content absorbed.
- State: integration in progress; #210 duplicate not yet retired.

## FL-002 — XR production call-site finding was inaccurate
- Evidence: `src/main.js:8, 9001–9011, 6573–6576, 9239, 9302–9312` at audited baseline.
- Correction: production import, construction, AR/VR event paths and cleanup exist. Physical headset acceptance remains unverified.
- State: source finding corrected.

## FL-003 — Reality Assembly per-frame DOM/layout work is a performance candidate
- Evidence: `src/render/reality-assembly.js:update()` reads computed styles and element bounds and recomputes selected-surface placement.
- State: static hotspot only; no profiler baseline or performance claim.

## FL-004 — `createSideReality()` possible dead code
- Evidence: repository search found definition but no static call site.
- State: candidate only; not deleted pending dynamic-reference, side-effect and regression audit.

## FL-005 — Transport code is not physical TV rendering
- State: open until canonical Lens Stage is mounted and physical TV/projector acceptance passes.

## FL-006 — Lyra artifact licenses are distinct
- State: code, weights and dataset provenance must be checked independently before importing/releasing any artifact.

## FL-007 — Empty geometric interiors
- Date: 2026-12-04.
- Symptom: navigation could enter geometry without canonical evidence, history or nested-object records.
- Root cause: geometry/navigation was modeled independently from canonical content.
- Required fix: entry requires a non-empty, source-addressed ObjectSpace/Seal content manifest; missing information remains explicitly unavailable, never fabricated.
- State: main ObjectSpace v1 validates non-empty typed evidence/history/object items; integration into the single #205 runtime is in progress. #209 supplies the information manifest/Seal regions.
- Verification: require regression tests proving empty content fails before camera state changes; CI still pending.
- Remaining risk: actual Seal production object/viewer source and physical coin mesh are not verified.

## FL-008 — Competing interior camera controllers
- Date: 2026-12-04.
- Symptom: #208, #209 and #210 each contain overlapping navigation controllers or state handling.
- Impact: duplicate camera authorities, divergent restoration semantics and inconsistent nested navigation.
- Required fix: #205 owns the only camera/movement/ViewContext runtime; #208 safety and #209 hierarchy/content are subordinate modules; #210 controller is removed only after equivalence tests.
- State: consolidation plan committed in PR #214; runtime integration and equivalence tests pending.
