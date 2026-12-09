# Projection crew browser acceptance

## Current result

**Local browser execution remains blocked. Hosted acceptance is partially verified and the follow-up revision still requires its own receipts.** The first PR revision passed real desktop/phone Reality Lens, canonical ObjectSpace and service-worker upgrade checks. Its receiver suite reached a stale visibility assertion and failed; the focused projection-controls step was skipped. Those outcomes do not count as passing the full projection gate.

The first attempt used the existing `tests/browser-objectspace-receiver.mjs` against the local candidate. `/usr/bin/chromium` was a wrapper with no installed executable at `/usr/lib/chromium/chromium`, so Chromium exited 127 before opening a page. The one authorized recovery used the installed official Playwright CLI to install Chromium's headless shell in a task-local cache. Its official download returned HTTP 403, with a response saying “Site Unavailable” and “Unable to access this site.” The CLI retried the same URL internally; no alternate download or browser workaround was attempted. No browser binary was installed.

Logs in the verification scratch directory:

- `browser-receiver.log`: failed original receiver test launch.
- `browser-install.log`: official Playwright installation denial.

## Initial hosted result and follow-up

The first revision was `ad27e021a89792a45d7fc7d9c8681e6753dbc0f2` in [draft PR #249](https://github.com/carltheghost/matumbo-living-reality-demo/pull/249). Its [Universal workflow](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249599976) passed desktop/phone Reality Lens and then reached real receiver application and exit. The exit receipt had the correct revision, digest and cleared selection, with no page errors. The test still expected the previously applied world to disappear while the clear revision was applying; production intentionally retains it. The follow-up changes that single subsequent-application visibility expectation and keeps the initial fallback check.

The same receipt measured 10,828 ms for combined cold boot and application, exposing the original timeout budget. The follow-up separates a bounded 45-second world-readiness wait from an 8-second application clock and gives the sender a 60-second ACK deadline. Duplicate readiness cannot restart application time. Six deterministic in-process tests pass; they do not replace a successful browser run.

The [Vivo phone workflow](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249599998) passed its real offline upgrade through v47 and its 559 Node plus 108 Station Python tests. Its Android job was blocked by Maven HTTP 429 responses before compilation. [Canonical ObjectSpace browser smoke](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48249600337) also passed on desktop and reduced-motion phone. These separate browser receipts must not be used to claim that the focused projection script or physical device journey passed.

## Second hosted revision and remaining rendered gate

At `75aa06017ac1f2a433fbe30e23a3946fe484cc4a`, [Universal run 48252393589](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48252393589) passed desktop/phone Reality Lens, all four full-world receiver cases and Contract handoff. Each receiver case used production rendering and independent storage, exact applied and clear revision/digest receipts, trusted canvas/keyboard interaction and unchanged canonical records without page errors. Cold boot plus application took 5.288–12.342 seconds; the separated timeout budget worked.

The newly executed projection-controls case retained every checked Assembly mount, draft, pinned object and camera field without accessing a camera. It failed when a floating-panel close control obscured the Hands Close button; the phone case had not yet run. This was a real usability failure, not a passing browser gate. The artifact recorded the occluder class but no ancestor ID or screenshot, so its exact owner cannot be recovered.

The follow-up uses the native top layer for the same existing Hands drawer through a feature-detected manual popover. Its own focus, close/Escape, calibration, camera and teardown lifecycle remain in control. It does not close neighboring surfaces or make them inert. The responsive right/top geometry is retained, and Close has a 44px target. Engines without the API retain the ordinary-panel fallback; that fallback has lifecycle tests, not a rendered overlap pass. New failure-only screenshots and ancestor/rect/z-index diagnostics preserve enough evidence for another concrete correction if needed. The gate still requires trusted native input, unobstructed controls, no page errors and zero camera calls.

This correction needs a new hosted desktop and phone run. The successful receiver cases at the prior head must not be presented as a passing result for the still-failing controls journey or a later untested build.

## Focused script

`tests/browser-projection-crew.mjs` is integrated and locally unexecuted. It was skipped on the first hosted revision, then exposed the drawer overlap on the second. The workflow permits this independent step whenever the staged server starts successfully. It uses the actual phone and canonical controller pages, production renderer, host, publisher, sender adapter, hands panel, Reality Assembly, and TabEngine. It uses an explicit `PresentationRequest` connection and matching applied-ACK fixture. Those fixtures do not certify a physical receiver or actual remote object interaction.

The script covers desktop 1365×900 with native keyboard activation and phone 390×844 with native touch and reduced motion:

1. Enter local Vivo, open Advanced, and follow the actual Open display controller button. Require the explicit route to open the existing Hands & eyes panel and focus Present inside its display-actions section.
2. Verify the canonical controller query and zero automatic camera calls or attached streams.
3. Cancel the display picker, retry, stop a pending picker, deliver a late connection, and require its termination.
4. Connect explicitly, then verify display connection is not labeled world-synchronized before any ACK.
5. Mount a bounded draft input on an existing Assembly feature and register a pinned neighbor through the existing TabEngine API.
6. Use Control display with hands to pause Assembly and reach the existing hands panel. Verify root, feature root, mounted panel, draft value, pinned tab, object state, inside state, renderer and camera identity remain intact.
7. Seed a public canonical object through the existing host API, then use trusted Back-button input to exit. This is labeled API-seeded selection, not a camera gesture test.
8. Close and reopen the existing panel using its single trigger in the existing immersive toolbar, then resume Assembly without losing the mounted draft or pinned neighbor.
9. Stop and reconnect, then inject a platform close event and require UI and hand-control cleanup.

Each control is checked for viewport placement, `pointer-events`, center-point occlusion, and enabled state before activation. The script does not use force clicks or injected DOM input events. Camera calls reject and increment a counter; any attempted access fails acceptance. All non-loopback network requests are blocked.

## Run in an environment with a working browser

The loopback server can be started as a child of the same Node process, avoiding reliance on an HTTP server from another execution session. Use an unused local port. `MATUMBO_TEST_SERVE_ROOT` points to the exact built candidate; the script never writes to it. The output directory receives structured results even if browser launch fails.

```bash
python3 scripts/build_static_site.py --output dist
MATUMBO_TEST_SERVE_ROOT="$PWD/dist" \
MATUMBO_PREVIEW_URL=http://127.0.0.1:4185/index.html \
MATUMBO_EXPECTED_BUILD="$(git rev-parse HEAD)" \
MATUMBO_PROJECTION_EVIDENCE="$PWD/artifacts/projection-crew-browser" \
npm run test:projection:browser
```

If using an already installed browser rather than Playwright's bundled executable, additionally set `MATUMBO_CHROMIUM_EXECUTABLE` to the actual working binary. Do not point it at the currently broken `/usr/bin/chromium` wrapper. If the working Playwright browser is in a custom cache, set its existing `PLAYWRIGHT_BROWSERS_PATH`; no install is performed by the script.

With Playwright already installed in the repository, omit `MATUMBO_NODE_DEPENDENCIES`. Otherwise point that variable to the package.json of the existing Playwright installation. Set `MATUMBO_PREVIEW_URL` and provide an existing local server, or set `MATUMBO_TEST_SERVE_ROOT` for the child server.

The existing receiver suite must also pass separately with a running server:

```bash
MATUMBO_NODE_DEPENDENCIES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json \
MATUMBO_PREVIEW_URL=http://127.0.0.1:4185/index.html \
MATUMBO_RECEIVER_EVIDENCE=./artifacts/receiver-world \
node tests/browser-objectspace-receiver.mjs
```

That existing suite exercises sender snapshots, the real receiver page and its production Reality Lens child renderer under explicit Cast/Presentation platform fixtures. It remains distinct from physical phone-to-TV acceptance. Do not use a working-tree run as an assertion of a deployed commit; publish and test an exact build separately when authorized.

## Required evidence still outstanding

- Both receiver and projection-controls browser suites executing and passing against the exact follow-up candidate.
- Browser layout and tap target behavior, especially the display controls inside the existing Hands & eyes panel and its single trigger in the existing toolbar.
- Physical phone connection and remote object interaction on an authenticated TV receiver.
- Actual camera hand inference, Android native display capability, and XR hardware verification.

The source review found the HUD inherited `pointer-events:none`, and free-standing controls there could overlap Assembly chrome. The integrated placement hosts the display actions inside the existing Hands & eyes panel and relocates its one trigger into the existing immersive toolbar. The focused browser script now expects that integration. It was skipped on the first hosted revision; native hit-testing in the focused script is still a required gate.

The existing Universal Reality browser proof workflow now runs the focused projection script against its built bundle and uploads its structured evidence. A configured CI step is not a passing receipt; inspect the exact candidate run before closing this gate.
