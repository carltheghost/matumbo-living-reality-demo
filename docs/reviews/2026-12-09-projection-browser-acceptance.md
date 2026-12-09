# Projection crew browser acceptance

## Current result

**Browser acceptance is blocked and has not passed.** The focused script was syntax checked with Node; that checks JavaScript parsing only. No page was loaded by either browser acceptance suite in this environment.

The first attempt used the existing `tests/browser-objectspace-receiver.mjs` against the local candidate. `/usr/bin/chromium` was a wrapper with no installed executable at `/usr/lib/chromium/chromium`, so Chromium exited 127 before opening a page. The one authorized recovery used the installed official Playwright CLI to install Chromium's headless shell in a task-local cache. Its official download returned HTTP 403, with a response saying “Site Unavailable” and “Unable to access this site.” The CLI retried the same URL internally; no alternate download or browser workaround was attempted. No browser binary was installed.

Logs in the verification scratch directory:

- `browser-receiver.log`: failed original receiver test launch.
- `browser-install.log`: official Playwright installation denial.

## Focused script

`tests/browser-projection-crew.mjs` is integrated and currently unexecuted in the local environment. It uses the actual phone and canonical controller pages, production renderer, host, publisher, sender adapter, hands panel, Reality Assembly, and TabEngine. It uses an explicit `PresentationRequest` connection and matching applied-ACK fixture. Those fixtures do not certify a physical receiver or actual remote object interaction.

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

- Both browser suites actually executing and passing against the integrated candidate.
- Browser layout and tap target behavior, especially the display controls inside the existing Hands & eyes panel and its single trigger in the existing toolbar.
- Physical phone connection and remote object interaction on an authenticated TV receiver.
- Actual camera hand inference, Android native display capability, and XR hardware verification.

The source review found the HUD inherited `pointer-events:none`, and free-standing controls there could overlap Assembly chrome. The integrated placement hosts the display actions inside the existing Hands & eyes panel and relocates its one trigger into the existing immersive toolbar. The focused browser script now expects that integration. It remains unexecuted; native hit-testing is still a required gate.

The existing Universal Reality browser proof workflow now runs the focused projection script against its built bundle and uploads its structured evidence. A configured CI step is not a passing receipt; inspect the exact candidate run before closing this gate.
