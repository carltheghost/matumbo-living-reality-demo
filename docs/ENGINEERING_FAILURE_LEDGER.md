# Engineering Failure Ledger

Append-only engineering findings for ObjectSpace, movement, interiors and connected presentation.

## FL-001 — Unified inside-navigation contract absent
- Resolution: #219 is the integration spine; #208 safety and #209 hierarchy/content are subordinate modules.

## FL-002 — XR production call-site finding was inaccurate
- Evidence: main.js import, construction, AR/VR events and pagehide cleanup were verified in the M0 source map.
- Status: source finding corrected; physical headset acceptance remains unverified.

## FL-003 — Reality Assembly DOM/layout work is a performance candidate
- Evidence: active update path performs repeated DOM measurements and selected-surface work.
- Status: no profiler baseline; no speedup claim.

## FL-004 — createSideReality() may be dead code
- Evidence: static search found definition without a static call site.
- Status: deletion candidate only; no deletion pending dynamic-reference and side-effect audit.

## FL-005 — Transport does not equal rendered physical TV experience
- Status: open until canonical Lens Stage and real TV/projector acceptance.

## FL-006 — Lyra license boundaries
- Code, weights and dataset require separate provenance/license checks.
- Status: guidance recorded; no Lyra artifact imported.

## FL-007 — Empty interiors
- Required behavior: entry exposes actual source-backed content; missing information stays missing; no fabricated evidence/history.
- Status: ObjectSpace v1 rejects empty content; #219 runtime/content projection is the integration owner.

## FL-008 — Competing camera authorities
- Symptom: #208, #209 and #210 contained overlapping navigation state/controllers.
- Required behavior: #219 `world-movement.js` is the sole camera/ViewContext authority; #219 `object-space-runtime.js` is the sole public ObjectSpace navigation facade; #208 safety and #209 hierarchy/content remain subordinate modules.
- Status: #218 retires its duplicate adapter/controller. #210 equivalence tests exist on #219 branch but are not yet CI-green; retirement remains unverified until the combined integration acceptance passes.

## FL-009 — Automatic anchor restoration must not bypass owner CAS
- Risk: renderer restoration can be mistaken for owner-authorized permanent relocation.
- Required behavior: separate temporary renderer pose reconciliation from canonical permanent relocation. Permanent relocation requires canonical owner identity and expected placement-revision compare-and-swap through #219 `src/domains/home-anchor.js`.
- Status: #218 removes its duplicate placement implementation; #219 is the canonical implementation. Browser-local persistence is not cross-device canonical persistence; durable authenticated storage remains open.
