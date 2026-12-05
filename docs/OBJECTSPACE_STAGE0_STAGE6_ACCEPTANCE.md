# ObjectSpace Stage 0–6 Acceptance

Date: 2026-12-04. Canonical runtime: #219 on #205. Acceptance owner: Eliana.

## Architecture
- One public ObjectSpace interface.
- One camera/movement authority.
- Hierarchy adapter owns no camera or second ViewContext.
- Home anchors are parent-relative and revisioned.
- Seal authority is exact #211; Gate authorization is #217.

## Anchor acceptance
- `Dmax = 0.05 × max(abs(localScale))` radial Euclidean bound.
- Canonical authored/owner-approved anchors only.
- Observed renderer poses remain temporary diagnostics.
- Missing anchors stay unanchored until owner registration.
- Owner relocation is authenticated CAS and records a deed.
- System recovery is explicit, lease-bound and does not change permanent anchor data.
- Remote SQLite persistence is shared across phone/receiver; localStorage is cache only.

## Information acceptance
- Generic object identity, six evidence lenses, history, provenance, nested objects and operations.
- Original Seal four regions, six inner evidence lenses, deeds, genesis, integrity and settlement commitments.
- Missing records explicitly unavailable; no fabricated evidence.
- Content binds object ID, object revision, region ID, world version and session.

## Navigation acceptance
- Enter → inspect → nested enter → parent return → world exit.
- Continuous single-camera movement.
- Cycle detection, device depth budgets, artifact budgets and LRU manifest eviction.
- Collision/clearance and designated occluder-only visibility.
- Exact camera quaternion, projection and OrbitControls restoration.
- Cancellation and destruction restore prior observer state and dispose staged resources.

## Presentation acceptance
- Same ViewContext and canonical content across endpoints.
- Per-endpoint session/receiver binding.
- Exact content parity; endpoint substitution fails closed.
- Independent endpoint failure is reported per endpoint.

## Required evidence
- Full `npm test` and `npm run check`.
- Focused home-anchor, movement, hierarchy, Object-One, Seal, Gate and endpoint tests.
- Browser smoke: desktop and mobile, normal boot, Reality Assembly, OrbitControls, interior entry/content/exit, reduced motion and touch.
- XR browser/device acceptance and real phone/headset/TV/projector tests remain separate physical acceptance gates.
- Performance measurements require same device, build, scene, DPR and quality tier; no fabricated speedup.

## Release meaning
Deployed means Tumbo-approved merge, green CI on main, GitHub Pages publish, live build identity verification and physical-device acceptance. A branch or queued workflow is not deployed.
