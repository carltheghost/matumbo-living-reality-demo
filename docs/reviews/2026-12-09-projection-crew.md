# Vivo projection repair — integration checkpoint

Date: December 9, 2026 (Eastern). Repository baseline: `7dc65d699f902db17b5ea8a494febb665c22795b`. Candidate branch: `codex/projection-crew-20261209`.

This candidate continues the existing phone, ObjectSpace, receiver, tracking, Assembly and XR implementations. It does not replace the renderer or create a second canonical world. The full phone-to-TV acceptance gate remains open. No merge, deployment, physical device pass or seven external ChatGPT sessions is claimed.

## What changed

The recovered phone connection repair is integrated into the full checkout. Failed and canceled requests reset their state, late connections are terminated, Stop closes the actual connection where supported, and an unconfirmed stop stays visible. Android's settings handoff is labeled as settings; it is not treated as a verified display connection. Camera background privacy remains intact.

`createPresentationApiSenderAdapter` now opens discovery only through explicit user activation, waits for an actual connection, binds the canonical snapshot to that connection's session and receiver, and waits for an exact application receipt. A successful send is insufficient. The receiver sends a positive receipt only after its existing child world renderer reports the matching view revision and content digest. Stale connections, mismatched receipts, timeouts, disposal and queued reconnect cancellation are fenced. The host coalesces changing camera views so a slow display receives the latest accepted pose rather than a backlog, and Back publishes the exterior view.

PhoneWorld and canonical ObjectSpace have different identities and schemas. The phone's **Open display controller** action therefore hands off to the existing canonical route, preserving the known deployment prefix. Unknown route aliases require explicit same-origin configuration. It does not fabricate receiver snapshots from PhoneWorld records.

The new canonical hand surface reuses the existing camera, hand session, arbiter, scene, movement controller and ObjectSpace host. It supports point/hover, pinch selection and opening, canonical content/region inspection, nested entry, one-level Back and bounded camera orbit/zoom. It validates the real canvas coordinates and rejects obscured or stale contact. Unaccepted nested selection cannot corrupt the accepted parent ID. Canonical records and pinned neighbors are retained.

Assembly can pause reversibly while canonical display control is active. Its live mounts, unfinished panel contents, workspace/timeline, inside state, selection and pinned neighbors remain owned by the same objects. Plain reopen restores its view; an explicit feature request still follows the existing selection owner. Paused inspector calls cannot overwrite the retained view. Camera projection and OrbitControls momentum are restored deliberately.

Display actions live inside the existing **Hands & eyes** panel. The original trigger remains reachable in the existing immersive toolbar while Assembly is paused. Controls keep their DOM identity across startup ordering and relocation. Opening the panel never starts a camera. The existing XR owner activates a selection once on the completed action, not twice on both start and completion.

The phone shell advances to v47 and caches the new handoff module. Staged-byte verification rejects an omitted module. The service-worker browser test retains its historical phases and adds a pinned v46-to-v47 upgrade with an offline helper import; that browser test has not run locally.

## Executed software checks

| Check | Result | Boundary |
| --- | --- | --- |
| Recovered repair archive and manifest | Integrity verified; recovered 28-test suite passed | Earlier repair, not hardware proof |
| Full root Node suite | 3,639 passed; 0 failed | Real modules plus labeled in-process fixtures |
| Phone suite excluding its Chromium case | 558 passed; 0 failed | The known unavailable browser case was explicitly excluded by name |
| `npm run test:projection` | 333 passed; 0 failed | Overlaps the broad suites; not an additional unique-test total |
| Final JavaScript/Python parsing and diff checks | Recorded by integration owner before commit | Syntax and patch hygiene only |
| Browser acceptance | Blocked before page load | Missing Chromium executable; one official recovery download returned HTTP 403 |
| Physical Vivo, TV and XR acceptance | Not completed | Vivo was offline; no connected receiver/headset acceptance receipt |

The first full run exposed a timing-sensitive test and two suites missing the same pre-existing `fake-indexeddb` dependency. The test now waits for the real host publication. The pinned `fake-indexeddb@6.2.4` used by existing CI was installed without scripts, and the final full suite passed. Earlier failed attempts remain in the evidence; they are not relabeled as passes.

The original phone run also exposed the untracked-module packaging boundary and the unavailable Chromium launcher. New files were staged before repeating the packaging checks. The excluded browser case remains an open gate.

## Reproduce

```sh
npm install --ignore-scripts --no-save --package-lock=false fake-indexeddb@6.2.4
npm test
npm run test:projection
node --test --test-skip-pattern='^real Chromium integrated route:' services/vivo/web/phone/tests/*.test.mjs
python3 scripts/build_static_site.py --output dist
python3 scripts/security/scan_public_bundle.py dist
python3 services/vivo/web/phone/tests/verify_static_route.py dist/services/vivo/web
```

New source modules must be tracked because the public builder uses `git ls-files`. Build from the exact candidate commit; retain its `build.txt` and manifest. A built artifact is not a live release.

The existing ObjectSpace integration workflow runs the focused test command. The existing Universal Reality browser proof workflow also runs `tests/browser-projection-crew.mjs` against its exact public build and preserves its results. A configured or queued workflow is not a passing result. See [browser acceptance instructions](2026-12-09-projection-browser-acceptance.md).

## Seven workstreams and next gates

| Workstream | Candidate progress | Remaining gate |
| --- | --- | --- |
| Connection | Explicit discovery, actual-state status, cancellation, late cleanup, Stop and reconnect fencing | Real discovery, connection loss and recovery on supported phone/display hardware |
| Hand interaction | Canonical point/pinch/open/nested/Back and camera orbit/zoom; preserved Assembly and neighbors | Actual hand inference and remote action; authoritative object translation/rotation/scaling |
| TV receiver | Existing authenticated session binding and exact renderer-application receipt | Physical receiver applies the expected object, contents, revision and pose |
| Android | Settings/consent distinguished from connected casting; foreground camera privacy retained | Working native casting provider/registration and real connected-state evidence |
| XR | Existing renderer/session owner; duplicate selection fixed | Physical VR checks; AR remains unsupported by the current production owner |
| Interface | Existing panel, reachable single trigger, keyboard focus, 44px display controls, route recovery | Rendered phone hit-testing, wrapping, scrolling, reduced motion and device performance |
| Verification | Broad/focused tests, staged dependency checks and runnable browser gates | Browser execution, physical journey and explicitly authorized release |

One integration editor owns source changes. Three independent specialists reviewed nonoverlapping repository/architecture, transport/evidence/interface and device/XR/negative-test areas. They rotated through the seven workstreams. Seven external independent ChatGPT sessions were not launched: the supplied Muse tab reference was stale, and the browser host blocked the ChatGPT navigation attempt. No quota or browser restriction was bypassed.

## Physical acceptance journey

1. Use the exact approved candidate in a supported browser with a real authenticated display receiver. From the phone's Advanced controls, open the display controller.
2. Select **Present world** and choose the display. Confirm that connection alone does not claim world synchronization. Exercise cancellation and retry.
3. Select **Control display with hands**, explicitly start the existing camera, then close the panel using **Use controls in the world**. Check the indicator and foreground privacy behavior.
4. Point and pinch a real canonical object; verify its own contents and exact identity/revision on the actual receiver. Enter a nested object and return one level at a time. Check preserved neighboring and pinned objects.
5. Hold/move or use two hands to rotate/zoom the camera view. This is not object transformation. Record those outcomes separately.
6. Stop the display, test unexpected disconnect and reconnect, and confirm both sides' state. Stop tracking and verify camera shutdown. Reopen Assembly and verify retained content.

Completion requires those actual remote interactions. Object transforms additionally require a real canonical mutation owner and serialized receiver support; the current presentation contract is read-only. Do not invent a writable provider, relabel camera motion as object rotation, or infer native casting from a settings screen.

Continue from the exact tested commit and receipts. If a gate is blocked, record the concrete missing access/capability, try only a supported authorized recovery, and move to another distinct runnable lane. Do not repeat the denied browser download or old repair archive. No new spending, merge or deployment is authorized by this checkpoint.
