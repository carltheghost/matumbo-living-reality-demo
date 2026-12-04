# Engineering Failure Ledger

Append-only findings for ObjectSpace, movement, interiors and connected presentation.

## FL-001 — Unified interior navigation absent
Resolution: #205 world-movement is the sole camera owner; hierarchy is a subordinate adapter.

## FL-002 — XR production call-site finding was inaccurate
Source-level call sites are mapped; physical headset acceptance remains unverified.

## FL-003 — Reality Assembly DOM/layout work is a performance candidate
No profiler baseline or speedup claim is accepted without comparable device traces.

## FL-004 — createSideReality() may be dead code
Deletion requires dynamic-reference and side-effect audit.

## FL-005 — Transport does not equal rendered physical TV experience
Open until a real receiver renders the canonical Lens view and phone control is verified.

## FL-006 — Lyra license boundaries
Code, weights and dataset require separate provenance/license checks.

## FL-007 — Prior ObjectSpace schema drift
Resolution: keep main's ObjectSpace v1 contract and add versioned placement/presentation extensions instead of silently changing incompatible fields.

## FL-008 — Competing camera authorities
Failure: #208/#209/#210 and earlier integrations can each hold navigation/camera state.
Resolution: #205 world-movement is the only runtime owner. #209 becomes a pure hierarchy adapter; #208 contributes safety primitives; #210 is retired only after equivalent restoration/bounds tests. CI must reject duplicate camera controllers.

## FL-009 — Renderer restoration bypasses owner CAS
Failure: automatic return can be confused with permanent relocation and overwrite a newer owner-approved home.
Resolution: every correction carries the canonical anchor revision. System recovery requires a separate policy and a short-lived SQLite lease; owner CAS is blocked while the lease is active. Completion records a recovery deed without changing the permanent anchor. Expired/stale leases fail closed and the client re-reads the latest anchor.
