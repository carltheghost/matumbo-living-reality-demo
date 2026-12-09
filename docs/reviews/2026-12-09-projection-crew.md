# Vivo projection repair — integration checkpoint

Date: December 9, 2026 (Eastern). Repository baseline: `7dc65d699f902db17b5ea8a494febb665c22795b`. Candidate branch: `codex/projection-crew-20261209`.

This candidate continues the existing phone, ObjectSpace, receiver, tracking, Assembly and XR implementations. It does not replace the renderer or create a second canonical world. The full phone-to-TV acceptance gate remains open. No merge, deployment, physical device pass or seven external ChatGPT sessions is claimed.

## What changed

The recovered phone connection repair is integrated into the full checkout. Failed and canceled requests reset their state, late connections are terminated, Stop closes the actual connection where supported, and an unconfirmed stop stays visible. Android's settings handoff is labeled as settings; it is not treated as a verified display connection. Camera background privacy remains intact.

`createPresentationApiSenderAdapter` now opens discovery only through explicit user activation, waits for an actual connection, binds the canonical snapshot to that connection's session and receiver, and waits for an exact application receipt. A successful send is insufficient. The receiver sends a positive receipt only after its existing child world renderer reports the matching view revision and content digest. Stale connections, mismatched receipts, timeouts, disposal and queued reconnect cancellation are fenced. Cold receiver loading has a separate 45-second deadline; the 8-second application clock starts once authenticated readiness permits delivery. The sender allows 60 seconds for the combined phases. QR exposes only its connection Boolean to the publisher. Generic Cast/QR cancellation retains its activation until late cleanup finishes, and a failed Stop blocks new actions until an explicit retry succeeds. The host coalesces changing camera views so a slow display receives the latest accepted pose rather than a backlog, and Back publishes the exterior view.

PhoneWorld and canonical ObjectSpace have different identities and schemas. The phone's **Open display controller** action therefore hands off to the existing canonical route, preserving the known deployment prefix. Unknown route aliases require explicit same-origin configuration. It does not fabricate receiver snapshots from PhoneWorld records.

The new canonical hand surface reuses the existing camera, hand session, arbiter, scene, movement controller and ObjectSpace host. It supports point/hover, pinch selection and opening, canonical content/region inspection, nested entry, one-level Back and bounded camera orbit/zoom. It validates the real canvas coordinates and rejects obscured or stale contact. Unaccepted nested selection cannot corrupt the accepted parent ID. Canonical records and pinned neighbors are retained.

Assembly can pause reversibly while canonical display control is active. Its live mounts, unfinished panel contents, workspace/timeline, inside state, selection and pinned neighbors remain owned by the same objects. Plain reopen restores its view; an explicit feature request still follows the existing selection owner. Paused inspector calls cannot overwrite the retained view. Camera projection and OrbitControls momentum are restored deliberately.

Display actions live inside the existing **Hands & eyes** panel. The original trigger remains reachable in the existing immersive toolbar while Assembly is paused. Controls keep their DOM identity across startup ordering and relocation. Opening the panel never starts a camera. The existing XR owner activates a selection once on the completed action, not twice on both start and completion.

The phone shell advances to v47 and caches the new handoff module. Staged-byte verification rejects an omitted module. The service-worker browser test retains its historical phases and adds a pinned v46-to-v47 upgrade with an offline helper import; the real hosted browser gate passed on the first PR revision, while the local browser remains unavailable.

## Executed software checks

| Check | Result | Boundary |
| --- | --- | --- |
| Recovered repair archive and manifest | Integrity verified; recovered 28-test suite passed | Earlier repair, not hardware proof |
| Full root Node suite after receiver and drawer fixes | 3,658 passed; 0 failed | Real modules plus labeled in-process fixtures |
| Phone suite excluding its Chromium case | 558 passed; 0 failed | The known unavailable browser case was explicitly excluded by name |
| `npm run test:projection` after receiver and drawer fixes | 352 passed; 0 failed | Overlaps the broad suites; not an additional unique-test total |
| Final JavaScript/Python parsing and diff checks | Recorded by integration owner before commit | Syntax and patch hygiene only |
| Local browser acceptance | Blocked before page load | Missing Chromium executable; one official recovery download returned HTTP 403 |
| First PR revision hosted browser checks | Canonical ObjectSpace, desktop/phone Reality Lens and v46-to-v47 upgrade passed | Receiver exit assertion failed; new controls gate was skipped; follow-up CI required |
| First PR revision Android build | Dependency resolution blocked by Maven HTTP 429 | Compilation and tests did not complete |
| Physical Vivo, TV and XR acceptance | Not completed | Vivo was offline; no connected receiver/headset acceptance receipt |

The first full run exposed a timing-sensitive test and two suites missing the same pre-existing `fake-indexeddb` dependency. The test now waits for the real host publication. The pinned `fake-indexeddb@6.2.4` used by existing CI was installed without scripts, and the final full suite passed. Earlier failed attempts remain in the evidence; they are not relabeled as passes.

The original phone run also exposed the untracked-module packaging boundary and the unavailable Chromium launcher. New files were staged before repeating the packaging checks. The locally excluded Chromium case subsequently passed in the first PR revision's hosted phone workflow (559 Node tests plus 108 Station Python tests). This does not establish physical device acceptance.

## First PR revision hosted evidence and follow-up

Draft [PR #249](https://github.com/carltheghost/matumbo-living-reality-demo/pull/249) first published commit `ad27e021a89792a45d7fc7d9c8681e6753dbc0f2`, with source tree `21ffc945ea9a95a84c233e09ec1b0e17995e4477`. Its CI merge checkout `006608408137eee7f6071a56e251694a33664699` had the identical tree; it was not merged into main.

- [ObjectSpace integration](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249600196): 333 focused tests passed on that first revision.
- [Converged ObjectSpace](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249600107): 3,639 root tests passed on that first revision.
- [ObjectSpace browser smoke](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249600337): real desktop and reduced-motion phone Chromium entry/exit passed without page errors.
- [Vivo phone workflow](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249599998): real service-worker upgrades including v46-to-v47, mounted economy, authority adapter and static Pages browser jobs passed. The Android job stopped at existing dependency resolution with Maven HTTP 429 responses, before compilation.
- [XR production bootstrap](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249600354): 18 tests passed; no headset was tested.
- [Universal browser proof](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249599976): desktop/phone Reality Lens passed. The receiver exit check failed because its expectation contradicted the deliberate retention of the previous acknowledged view during a new revision. The exact revision, digest and clear-state evidence was correct. This follow-up corrects only that visibility expectation, preserves the initial-application assertion, and lets the independent projection-controls step run when the staged server is ready even if another browser step fails. Failure still fails the overall job.

The receiver browser receipt measured 10,828 ms for combined cold boot and application. That exposed the old shared 8-second receiver deadline and 10-second sender deadline as insufficient. Six deterministic timer regressions cover the new bounded phases, duplicate readiness, disposal and exact session/digest receipts. Eight additional regressions reproduce and repair QR publisher activation and late Cast/QR cancellation. A joined frame/child regression also prevents duplicate readiness from resending an already applying revision. These 15 receiver/transport tests and the four drawer lifecycle regressions are included in the 3,658 root and 352 focused results above; the suites overlap.

This document records executed checks before publishing the follow-up revision. Its subsequent CI results belong to that exact commit's workflow receipts, not to the first revision's green checks. The focused projection browser gate and full receiver suite still need a successful hosted run of the follow-up build.

## Second PR revision: rendered receiver proof and interface correction

Published revision `75aa06017ac1f2a433fbe30e23a3946fe484cc4a`, source tree `52d25fd118bb7457876a4232a73cfce61ef80da4`, passed 3,654 root tests and 348 focused tests in hosted CI. The phone workflow passed all six jobs, including 559 Node tests, 108 Station Python tests, the historical/v47 offline upgrades, and Android unit tests plus debug APK assembly. The earlier Maven dependency blocker cleared without a manual rerun. XR and canonical ObjectSpace browser smoke also passed.

The [Universal browser run](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48252393589) passed desktop/phone Reality Lens, all four real receiver cases (desktop/phone × Cast/Presentation), and Contract handoff. The receiver used the production WebGL renderer/camera and separate storage contexts, accepted exact snapshot and clear receipts, preserved canonical records, and passed trusted canvas mouse/touch plus Enter/Escape interaction without page errors. Transport was explicitly fixtured; this is not physical casting or actual camera inference. Measured cold boot plus application ranged from 5.288 to 12.342 seconds.

The dedicated projection-controls case verified route/focus, cancellation, late termination, preserved Assembly mounts/drafts/pinned state/camera, and zero media acquisition. It then failed a real hit-test: a managed floating-panel close control covered the Hands drawer's Close button. The exact other panel ID was not retained, so this document does not invent it. Source confirmed that controller-owned Hands was excluded from generic panel chrome, but its normal layer was below managed panels.

The next correction uses a feature-detected native manual popover for that same existing drawer. It retains the nodes, camera owner, explicit open/close/Escape lifecycle and ordinary fallback on engines without the API. It resets browser popover geometry to the existing responsive placement, keeps the backdrop transparent and non-interactive, and gives Close a 44px target. Manual popovers do not automatically dismiss neighboring popovers; see the [HTML Standard](https://html.spec.whatwg.org/multipage/popover.html). Four lifecycle regressions cover same-node open/close, calibration, teardown and the older-engine fallback. The browser gate retains native hit testing and records a screenshot plus owner/ancestor geometry on failure. Native rendering of this correction still requires its own CI receipt.

The [Windows portable job](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48252393619) also caught 13 fixture failures before production lifecycle execution: its source extraction assumed LF checkout text. External CRLF reproduction failed all 13 and normalization passed all 13. The correction normalizes only that test's input string; production code and assertions are unchanged. Its real Windows rerun must pass on the next revision.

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
| Interface | Existing panel, reachable single trigger, keyboard focus, 44px display controls, route recovery | Focused rendered controls/Assembly gate, scrolling and physical device performance |
| Verification | Broad/focused tests, staged dependency checks and initial hosted browser receipts | Follow-up receiver/controls browser run, physical journey and explicitly authorized release |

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
