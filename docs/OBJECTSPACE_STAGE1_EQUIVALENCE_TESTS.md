# ObjectSpace Stage 1 — #210 Equivalence and Runtime Conformance Matrix

This is a test ownership map, not a claim that tests on an unmerged branch have passed.

## #210 restoration/bounds requirements mapped to #219

| #210 invariant | Canonical #219 test | Status on #219 branch |
|---|---|---|
| Reject malformed, zero-volume or clearance-collapsed bounds | `tests/interior-navigation-safety.test.mjs` — tiny/clearance-collapsed interiors | Test exists; CI not green |
| Clamp local movement inside safe bounds | `tests/interior-navigation-safety.test.mjs` — bounded translation | Test exists; CI not green |
| Hide only designated occluders and restore visibility | `tests/interior-navigation-safety.test.mjs` — designated occluders | Test exists; CI not green |
| Restore camera position, quaternion, target, enabled state and distance limits | `tests/interior-navigation-safety.test.mjs` — exact restoration | Test exists; CI not green |
| Repeated enter/exit and destroy cleanup | `tests/interior-navigation-safety.test.mjs` — idempotent lifecycle | Test exists; CI not green |
| Reject non-finite movement | `tests/interior-navigation-safety.test.mjs` — invalid movement | Test exists; CI not green |
| Block shell/ring collision and reject blocked exit | `tests/world-movement.test.mjs` — collision, aperture, blocked exit | Test exists; CI not green |
| Nested dive and parent return preserve camera | `tests/world-movement.test.mjs` — nested interior dive/return | Test exists; CI not green |
| Pinned object/world validation | `tests/world-movement.test.mjs` — canonical object belongs to pinned world version | Test exists; CI not green |
| Destroy removes listeners | `tests/world-movement.test.mjs` — destroy cleanup | Test exists; CI not green |

## Required additional integration test before #210 retirement

#219 still needs one combined integration test that exercises a single canonical ObjectSpace runtime end-to-end:

1. Create a pinned world index with world ID/version and parent + child object records.
2. Reject an object whose world/version does not match the pinned index before mounting geometry or changing camera state.
3. Enter the parent interior; assert ViewContext selectedObjectId and viewRevision are bound to the pinned session.
4. Inspect an actual source-addressed evidence item; assert source path and source revision are preserved.
5. Enter a canonical nested child; assert breadcrumb path and movement interior depth increase.
6. Return to parent; assert parent geometry/content is remounted and parent camera/target/controls pose is restored.
7. Exit root; subscribe to the movement completion event before requesting exit, then await completion before clearing active state. A synchronous/reduced-motion completion must not be missed.
8. Assert exact exterior camera pose, target, near/far, controls and visibility restoration.
9. Assert all mounted geometry/artifacts are disposed exactly once.
10. Assert canonical object records and placement revisions are unchanged by observer movement.

Negative subcases:
- movement rejects root entry;
- geometry mount throws;
- hierarchy selection throws after staged mount;
- nested movement rejects;
- exit transition is rejected and active context remains intact;
- exit completes synchronously (including reduced-motion path) and the completion event is not missed;
- event never arrives and timeout cleanup occurs; timeout is cleared on success and listener is removed on every outcome;
- destroy/pagehide/XR-end during root or nested transition;
- child disappears or changes revision while inside;
- cyclic child/gate reference;
- expired/revoked inspect session;
- stale ViewContext revision or mismatched world/session.

## Ownership

Eli adds and runs the combined integration test in #219 because `object-space-runtime.js` and `world-movement.js` own the behavior. Elias's #218 retires the duplicate placement/adapter implementations and records the conformance requirement; it does not add a competing runtime just to host the test.

#210 must not be retired as a verified equivalent until this combined test and the focused #219 suites complete green on the exact integration candidate.
