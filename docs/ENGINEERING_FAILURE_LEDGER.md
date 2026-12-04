# Engineering Failure Ledger

Append-only engineering findings for ObjectSpace, movement, interiors and connected presentation.

## FL-001 — Unified interior navigation absent
- Finding: prior baseline had no shared interior navigation contract.
- Resolution: #205 is sole runtime; #208 contributes local-space safety; #209 contributes hierarchy/content.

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
- Symptom: camera navigation could expose geometry without canonical information.
- Required behavior: empty/missing content rejects entry; no fabricated evidence/history.
- Integration: main ObjectSpace v1 rejects empty content; #209 supplies information manifests; #205 owns runtime consumption.
- Status: integration contract documented; production runtime wiring remains to be verified.

## FL-008 — Competing camera authorities
- Symptom: #208, #209 and #210 contain overlapping navigation state/controllers.
- Required behavior: #205 owns camera/movement/ViewContext. #208 safety and #209 hierarchy/content are subordinate. #210 controller retires only after equivalent tests pass.
- Status: Stage 0 interface map committed; Stage 1 integration pending.

## FL-009 — Automatic anchor restoration must not bypass owner CAS
- Evidence: #205 home-anchor proposal describes renderer restoration through a host callback; its helper reports drift and offers a restore callback but does not authenticate the owner or compare placement revisions.
- Risk: renderer snapping may be mistaken for owner-authorized permanent relocation.
- Required behavior: separate temporary renderer pose reconciliation from canonical permanent relocation. Permanent relocation requires owner identity + expected placementRevision compare-and-swap.
- Status: placement CAS contract added on Elias Stage 1 branch; integration into #205 is pending.