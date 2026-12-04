# ObjectSpace Stage 0/1 — Canonical Interface Map and Integration Review

Baseline: `main` at `22480b6b07e2da117855ae0b2b81e14207373341`, following Tumbo's approved ObjectSpace v1 baseline `be6a6405976203d52354e5af1e162db0bf1d822c`.

## Canonical ownership — actual #219 module names

| Responsibility | Canonical owner/module | Contract |
|---|---|---|
| Public object identity and information references | `src/domains/object-space.js` (main) | ObjectSpace v1; source-addressed evidence/history/nested-object refs |
| Sole camera, movement and observer authority | #219 `src/render/world-movement.js` + `src/domains/view-context.js` | Existing Three.js camera/controls; pinned world/session; one ViewContext |
| Public ObjectSpace runtime facade | #219 `src/render/object-space-runtime.js` | `enterInside`, `moveInside`, `selectRegion`, `openContent`, `enterNested`, `enterGate`, `exitInside`, `getInsideSnapshot` |
| Interior geometry and collision | #219 `src/render/object-interior.js`, `src/domains/object-interior.js` | Descriptors, path validation and renderer-owned geometry |
| Extracted #208 safety | #219 `src/render/interior-navigation-safety.js` | Local bounds, clearance, designated occluders, camera/control restoration |
| Content projection | #219 `src/render/object-interior-content.js` | Source-backed information manifest |
| Nested hierarchy and gates | #219 `src/render/object-interior-hierarchy.js` | Child traversal and canonical relationship gates |
| Home-anchor persistence and CAS | #219 `src/domains/home-anchor.js` | `matumbo.home-anchor/v1`, parent-local transform, owner and revision |
| Seal authority | #219/#211 `src/domains/original-seal.js` | One Original Seal authority and stable region IDs |
| Seal/gate additions | #217 contributions, to be reconciled into the above owners | No second Seal registry or anchor registry |
| Acceptance | #214 / Eliana | Full regression, performance and physical-device evidence |
| Stage 0/1 reconciliation | #218 / Elias | Interface map, contract review, regression handoff and FL-008/FL-009 |

## ObjectSpace v1 public contract on main

`src/domains/object-space.js` remains the only public ObjectSpace identity/content schema. It validates:
- connection anchor ID, anchor/current position, allowed drift, move policy, return destination and coordinate frame;
- source-addressed evidence, event-addressed history and nested object references;
- matching canonical object IDs, unique content IDs and non-empty navigable content.

This v1 schema is not replaced by a second placement schema in #218.

## Canonical placement contract — #219 home-anchor.js

The canonical placement implementation is `src/domains/home-anchor.js`, not an Elias-owned parallel schema/module.

Required semantics:
- `matumbo.home-anchor/v1`;
- parent-relative local transforms;
- `Dmax = 0.05 × S`, with S the largest positive local scale component;
- Euclidean positional drift in the declared parent-local frame;
- rotation and scale drift checked separately;
- canonical owner identity for permanent relocation;
- expected placement revision compare-and-swap;
- temporary renderer restoration must not mutate canonical placement revision or ownership;
- missing anchors are reported, never silently seeded from a possibly misplaced renderer pose as canonical truth.

Anchor persistence in #219 is currently browser-local storage. It is a local cache, not proven cross-device canonical persistence. A durable authenticated persistence adapter remains a release blocker.

## Runtime integration

Only #219 `world-movement.js` may mutate camera/observer state. `object-space-runtime.js` is the public facade over it. No other module may create a camera, OrbitControls instance, scene, renderer, animation loop or competing navigation stack.

The #208 implementation is not retained as a second controller. Its safety properties are represented by #219 `interior-navigation-safety.js` and tests:
- designated occluder-only visibility;
- bounded local-space movement and clearance;
- tiny/clearance-collapsed interior rejection;
- exact camera position/orientation/target and control restoration;
- idempotent exit and destroy cleanup;
- non-finite movement rejection.

The #209 hierarchy is represented by #219 `object-interior-hierarchy.js`; its content projection is represented by `object-interior-content.js`. The #215 presentation layer remains a separate read-only projection/endpoint concern and must delegate all movement to #219.

## #210 equivalence status

The #210 implementation is not part of the runtime and is not being copied. Its prior bounds/restoration requirements are covered in #219 branch tests:
- `tests/interior-navigation-safety.test.mjs`: bounds, clearance, designated occluders, exact camera/control restoration, idempotent exit/destroy and invalid movement;
- `tests/world-movement.test.mjs`: interior transition, collision rejection, blocked exit, nested dive/return and exterior snapshot preservation;
- `tests/object-interior.test.mjs`: bounds/path collision, clipping clearance, transition completion and reduced motion.

These tests exist on #219 head `a6424f3460da0ff070aa00244e08deea25fff745`; they are not yet merged or green. Therefore #210 retirement is not yet authorized as a verified release action. The remaining combined acceptance test must exercise one continuous path: enter root → inspect source-backed content → enter child → return to parent → exit root, while asserting the pinned world/version, exact restored camera pose, disposed resources and unchanged canonical object state.

## Stage 0/1 reconciliation delivered by #218

- This branch is rebased on the requested main checkpoint `22480b6b07e2da117855ae0b2b81e14207373341`.
- The accidental parallel `object-space-placement.js` schema/module is retired in favor of #219 `home-anchor.js`.
- The independent `object-space-interior-adapter.js` is retired in favor of #219 `object-space-runtime.js`; it is not retained as another public API.
- The temporary placement and adapter test files are retired with those duplicate modules. Their behavioral acceptance is assigned to #219's canonical tests, with the missing combined integration test explicitly required in `docs/OBJECTSPACE_STAGE1_EQUIVALENCE_TESTS.md`.
- `docs/OBJECT_SPACE_V1.md` documents the public contract and #219 placement extension.
- `docs/OBJECTSPACE_STAGE1_EQUIVALENCE_TESTS.md` maps #210's bounds/restoration invariants to #219's existing tests and specifies the missing complete journey test.
- `docs/ENGINEERING_FAILURE_LEDGER.md` retains FL-008 and FL-009.

## Required fixes before integration is complete

1. #219 must bind resolved records to pinned `worldId` and `worldVersion` before content projection or movement entry.
2. #219 must make enter/exit transactional: failed geometry mount, hierarchy selection, event timeout, destroy, pagehide or XR-end must dispose staged resources and restore the exact prior observer state.
3. #219 must clear timeout/listener resources on every completion path and handle transition rejection without prematurely popping the stack.
4. #219 must add the combined enter → inspect → nested enter → parent return → root exit integration test.
5. #219 anchor persistence must gain an authenticated cross-device source; browser localStorage alone is not canonical persistence.
6. #215 endpoint adapters must remain read-only and bind identical world/version/object/region/source revision per endpoint session.
7. #217 gate and Seal behavior must be absorbed into #219's single Seal/home-anchor owners; no duplicate registries.
8. CI must finish green on the exact candidate SHA. Queued is not green.

## Release evidence boundary

No #218 merge, Pages publish, live verification or physical-device acceptance is claimed. #219 tests are branch evidence only until their workflows complete and the code is merged. Tumbo retains merge authority.
