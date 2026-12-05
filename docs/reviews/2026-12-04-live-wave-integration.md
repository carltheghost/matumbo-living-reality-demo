# Current-wave PR integration review — 2026-12-04

## Candidate and ownership

The isolated candidate branch is `review/live-wave-union-2026-12-04`, based on verified main `a894f330b974a6eb29ae4ff6a42bc2d37ed757f1`. Control Tower remains the sole publisher. This review did not merge, close, comment on, or otherwise write to remote PRs. PRs #199 and #207 were reviewed here and then merged separately by Control Tower before this union.

All original PR heads, check runs, workflow/job outcomes, changed-file patches and syntax results were captured in the review evidence. CI results in the table are the original head observations, not a claim about the final candidate or live deployment. A green original check was insufficient: #203 still contained invalid JavaScript that its workflow did not parse.

## Original-head disposition

| PR | Exact inspected head | Original check runs | Review and integration disposition |
| --- | --- | --- | --- |
| [#199](https://github.com/carltheghost/matumbo-living-reality-demo/pull/199) | `29bb0fe74c99fb009fd35c2b580d2673096c89f3` | 10 success | Reviewed receipt authority, tamper/replay gates and claims; 49 focused tests passed. Merged separately by Control Tower before this candidate. |
| [#202](https://github.com/carltheghost/matumbo-living-reality-demo/pull/202) | `99af50a4f39dc8225053d5987620b1b473fda7c9` | No check runs at inspection | Preserved source-map and preparation documents. |
| [#203](https://github.com/carltheghost/matumbo-living-reality-demo/pull/203) | `32880cbba37f6895dd8773cfe2efd6a7fd323d9f` | 24 success | Preserved render Cast/QR transport and receiver; repaired literal escaped newlines in source/tests, undefined crypto fixture, and exposed syntax coverage gap despite green original checks. |
| [#204](https://github.com/carltheghost/matumbo-living-reality-demo/pull/204) | `13f6e59caca4efff9b7daf8959dd88752ac8c7d5` | 1 failure, 9 success | Preserved independent Cast and hosted-relay implementation; repaired reentrant owner-proof/acknowledgment race and malformed base64url regex. Cast and SessionContract regression pair passes 23/23. |
| [#205](https://github.com/carltheghost/matumbo-living-reality-demo/pull/205) | `d23b52f147c9ec5c24ffbcd20f4207e10b879caa` | 9 failure, 3 success | Preserved canonical movement/ViewContext contract, isolated local sessions, camera restoration and collision boundaries. Corrected invalid fixtures without weakening production validation. |
| [#206](https://github.com/carltheghost/matumbo-living-reality-demo/pull/206) | `781e06eea170a74c870f313435ce01128ac402a4` | 2 failure, 9 success | Preserved full endpoint SessionContract, replay fences, binding metadata, revocation and expiry. Fixed incorrect sync/async and one-use challenge test assumptions. |
| [#207](https://github.com/carltheghost/matumbo-living-reality-demo/pull/207) | `8ac93526a92153634acf5831a36453e177d490de` | 13 success | Reviewed shared renderer, VR-first production policy and late-session cancellation. Merged separately by Control Tower; retained these changes when composing #222 XR presentation. |
| [#208](https://github.com/carltheghost/matumbo-living-reality-demo/pull/208) | `e07923d159b856c80fb5946bd5199b1f06b7dc09` | 11 success | Retained concrete Three.js camera navigation as object-interior-camera.js and reexported its public API alongside #209. |
| [#209](https://github.com/carltheghost/matumbo-living-reality-demo/pull/209) | `c901d488087389d9ce9e7771b4effe5575d3441a` | 10 success | Retained manifest navigator, generic/relic content and manifest Seal viewer APIs. Explicit dispatch/reexports preserve both variants instead of overwriting either. |
| [#210](https://github.com/carltheghost/matumbo-living-reality-demo/pull/210) | `6738d934d498fbcc9aa7bb1a1705c944bf6a96d6` | 10 success | Retained inside-navigation math and Reality Assembly entry/exit restoration. |
| [#211](https://github.com/carltheghost/matumbo-living-reality-demo/pull/211) | `ab84ae924955e0bc64079b437674d610e1f9700a` | 11 success | Retained Original Seal domain and source-bound regions. Added explicit canonical identity injection for stable world reconstruction while default new IDs remain secure/random. |
| [#212](https://github.com/carltheghost/matumbo-living-reality-demo/pull/212) | `157a6b6aa19a31ccd02dd2fe73819bb6f9f3743a` | 11 success | Retained canonical six-lens projection/home-anchor verification as canonical-object-interior-content.js with original public exports. |
| [#215](https://github.com/carltheghost/matumbo-living-reality-demo/pull/215) | `efb69cb7931558f2ed8631c23cb6872cbdaa240d` | 11 failure, 2 success | Absorbed typed information, artifacts, host and authenticated presentation work into the #224 union; repaired malformed parentheses and missing imports. |
| [#217](https://github.com/carltheghost/matumbo-living-reality-demo/pull/217) | `08ff81480dedfa71960e641d89533fdad803a341` | 3 failure, 8 success | Retained gate permissions, relationship revision checks, history and home-anchor revision work; reconciled with #222 transaction ownership. |
| [#218](https://github.com/carltheghost/matumbo-living-reality-demo/pull/218) | `6b5948d3c0ebc9206ac7888d6a50b03b2558b5c1` | No check runs at inspection | Retained ObjectSpace placement/runtime adapter contract; canonical connections are validated before movement. Added the missing runtime resolver option. |
| [#219](https://github.com/carltheghost/matumbo-living-reality-demo/pull/219) | `eb0ab09ec6bf8b128fcbbf57dfbd5f3edb0373aa` | 6 failure, 17 success | Used converged runtime as common foundation, preserving one camera owner. Kept frozen server/app.py byte-identical; moved authenticated anchor API into a maintained extension. |
| [#220](https://github.com/carltheghost/matumbo-living-reality-demo/pull/220) | `5e4ece73c8a078082964fbc7d8e0b92a6635e56f` | 2 failure, 9 success | Retained anchored-scale Dmax implementation; tested caller/observed scale cannot inflate canonical tolerance, replacing an impossible expectation that ignored JS arguments throw. |
| [#221](https://github.com/carltheghost/matumbo-living-reality-demo/pull/221) | `a40667d058109ee74bd572c639a17f6ab43d0b72` | 6 failure, 17 success | Absorbed fixes relative to #219 and reconciled test intent with #222 transaction contracts. |
| [#222](https://github.com/carltheghost/matumbo-living-reality-demo/pull/222) | `aff3c66fc39c6fe27de829956c923ec9e15d836c` | 15 failure, 8 success | Primary union merge parent. Repaired handler syntax, transactional rollback and fixture defects; preserved gate history-after-resource-commit ordering, shared XR observer and cancellation. |
| [#223](https://github.com/carltheghost/matumbo-living-reality-demo/pull/223) | `de4acacd849b5c2bbbf715713e246d7a673cc88e` | 4 failure, 10 success | Retained stable canonical Original Seal world registration and concrete viewer; separated its narrow local session protocol from the general endpoint contract; fixed cache-without-lockfile workflow and registry/routes. |
| [#224](https://github.com/carltheghost/matumbo-living-reality-demo/pull/224) | `b7444dcc10bb63f10f0f13555eb352557056d84c` | 11 failure, 3 success | Retained full-world TV/browser receiver, typed resource projection and SHA-256 content envelopes. Repaired asynchronous host ordering, session/provider/bootstrap wiring, and combined v2 digest protocol with #222 XR/clear lifecycle. |

## Composition decisions

- Keep the existing Three.js renderer, Reality Assembly landing, shared camera/OrbitControls and TransformControls. VR entry remains gesture-driven; pending/destroyed requests cannot attach late sessions. No second renderer replaces the accepted root.
- Preserve both navigation APIs and both content APIs under explicit modules/reexports. The concrete Original Seal viewer and manifest viewer coexist through the public viewer dispatch. The narrow local Seal session contract has its own path/schema, preserving the full cross-endpoint SessionContract.
- Canonical ObjectSpace runtime owns prepare/authorization, camera movement, staged resources, history commit and rollback. The presentation host awaits asynchronous runtime completion and delegates gates to this transaction; it cannot commit gate history independently. Same-object region gate travel without a camera adapter fails before a history commit.
- Presentation v2 binds the complete source-addressed content to a SHA-256 digest, canonical world/index, selected object, view revision and authenticated endpoint. Endpoint substitution, stale/replayed revisions, content tampering and session rebinding fail closed. Interior exit sends an authenticated empty snapshot, including queued XR observers; starting VR later cannot replay an already-cleared interior.
- Production bootstrap preserves identity-based parent/child references, live canonical record lookups and existing session/publisher/XR providers. Original Seal world registration uses explicit public canonical identity, so reconstruction does not mint a new Seal identity from the current clock. New local movement instances receive isolated session IDs.
- Authenticated durable anchor routes live in `services/vivo/server/objectspace_routes.py` and attach through `local_application.py`. Frozen `services/vivo/server/app.py` remains byte-identical to main, SHA-256 `cad6faa7f980bb2b9c8e87771ba8b34802ae6e7a23bbfb8730faa4befa08f124`. Existing PC-only credential/binding rules remain in force. No credentials or live backend were provisioned.
- Workflow fixes install the existing test-only IndexedDB shim where full suites require it, and remove npm caching where no lockfile exists. Source/tests now parse the formerly missed modules. An all-source syntax pass additionally found and repaired four escaped template literals in existing `reality-25-bridge.js`.

## Verification

The final union passed **2,441 Node tests in 104 suites**, with zero failures, cancellations, skips or todos. The focused Cast/SessionContract pair passed 23/23. The authenticated durable anchor suite passed 7/7. Full VIVO Python discovery passed **104/104** using the repository's required import roots. All **606** JavaScript/MJS files under source, tests and incoming receiver/relay trees passed syntax checks after repairing the existing Reality 25 error. Staged `git diff --check` is clean.

Commands:

```sh
npm test
node --test tests/cast-session.test.mjs tests/session-contract.test.mjs
node --test tests/object-space-presentation.test.mjs tests/object-space-bootstrap.test.mjs
python -m unittest services.vivo.tests.test_objectspace_home_anchor_api
PYTHONPATH="$PWD/services/vivo:$PWD" python -m unittest discover -s services/vivo/tests
```

The browser smoke script remains available and accepts an optional `MATUMBO_CHROMIUM_EXECUTABLE` for environments with a preinstalled browser. Local execution could not launch: bundled Playwright Chromium was absent, the system Chromium launcher had no underlying binary, and the supported Playwright browser download received the environment's HTTP 403. **No desktop/mobile browser pass, physical Cast/TV pass, headset pass or live deployment is claimed here.** The existing GitHub browser smoke workflow and Control Tower's combined-build/live verification remain required before publication is called complete.

Evidence captured outside the source tree includes API/check snapshots, failed-job details, original and final syntax results, successive test logs, the final 2,441-test log, the 104-test VIVO log, and browser launch/download failures. Control Tower will preserve these with its final integration checkpoint.

## Integration with the other reviewed waves

This branch intentionally does not duplicate the legacy and mission changes being integrated by Control Tower. Main UI overlaps with those candidates are `index.html`, `src/main.js`, `src/render/feature-navigator.js` and `src/render/reality-assembly.js`. Keep both the incoming feature/content/navigation bootstrap and the reviewed naming, route and legacy fixes when resolving overlap. Preserve the existing production renderer and frozen service boundaries. Re-run checks on the exact combined commit; the isolated candidate's results cannot substitute for the combined-head checks.
