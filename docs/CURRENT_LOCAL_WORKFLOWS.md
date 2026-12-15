# Current local workflows

This guide accompanies the reviewed December 4, 2026 integration. The commit-specific reports in `docs/reviews/` distinguish passing tests, browser/Android evidence, and hardware or provider checks that still require an actual device or account. Earlier packet documents remain historical context.

## Open the existing app

The existing public project is [maTumbo Living Reality](https://carltheghost.github.io/matumbo-living-reality-demo/). A pull-request build becomes public only after the current Pages build, deployment, and live checks succeed. `build.txt` records its source commit.

With Node 22 or newer installed, run `npm run dev` from the checkout and open `http://127.0.0.1:8081/`. This uses the existing read-only static preview and live source revision updates. It binds to loopback. The page uses the vendored Three.js renderer and its import map; a bundler or remote script is not needed to start the world.

On Windows, `run_local.bat` retains the original static launcher and its optional memory API. The original launcher defaults to static port 4173 and API port 4174; `-NoMemoryApi` disables the optional rehearsal service. Its matching stop command remains `scripts/stop-demo.ps1`. These local rehearsals are separate from authenticated hosted services.

## Sports predictions

Open **Contract Atelier** with `?feature=contract-atelier` and choose **Open prediction board**. On the Vivo phone route at `services/vivo/web/phone/index.html`, enter local Vivo, expand the world controls and choose **Predictions**. The same board appears above the simulated market form. Both controls open a separate tab so that unsaved entries stay in place.

To install or refresh a snapshot, run this from the maTumbo root with a checkout of TumboAgent that includes the Diamond Pulse exporter.

```sh
node /path/to/TumboAgent/server/board-export.js forecast-board.html
```

The exporter reads public sports feeds. The saved HTML is self-contained and shows the capture time. The app checks for it only when you click the board button. It stays outside Git and the default public builds. A standalone Vivo web server can place the same file at its own web root. If the file is missing, the panel explains how to proceed. **Live Diamond Pulse** opens `http://127.0.0.1:3000/?embed=1` and requires the live service on the browsing device. On a phone this address refers to the phone itself.

The board shows uncertain model estimates. It has no access to draft approval or simulation controls. **Scan games & review drafts** opens the existing review queue. **Scan upcoming games** requests public observations and prepares drafts. Larger queues display 12 pending drafts per page. Only explicit approval opens a draft. The simulation share price, balance and outcome controls remain independent of the board.

## Optional local provider bridge

The new verified provider launch is an explicit separate command:

```powershell
.\run_local.bat provider
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify-provider-demo-launch.ps1
.\run_local.bat stop-provider
```

It requires Python 3.10 or newer and uses `http://127.0.0.1:8082/` by default. To choose a port, invoke `scripts/launch-provider-demo.ps1 -StaticPort 8085 -OpenBrowser` and the matching verifier/stopper with `-StaticPort 8085`. On macOS or Linux, run `python3 scripts/provider_bridge.py --port 8082` in the foreground and stop that process with Ctrl+C.

The launcher checks the actual checkout fingerprint and service before reporting success. Reusing an existing verified listener does not take ownership of it. Stopping requires matching the recorded process creation time, command line, service instance, and checkout. Another listener is left alone.

Opening the app or verifying launcher status does not authenticate an account or request a model answer. Web + AI contains the existing Council and compute tools, the My GPT conversation controls, and Connections. Provider state, selected context, explicit consent, and Send remain part of those native controls. Credentials belong to the local server; a static public site cannot host this server or keep a server credential secret. A configured provider is not evidence of a successful cloud reply.

## Use the native objects

Find a feature through the current directory or select its named object. Its own native controls open in the same scene and return to their original owner on close. Neighboring and pinned objects retain their current state. View exposes the existing camera controls and optional viewpoint dial. Keyboard and touch controls remain available; reduced motion uses the same renderer.

NFT Atelier contains the reviewed Creator/Ourplace controls. A reviewed descriptor can change supported local object forms, layout, and appearance; resetting preserves later manual edits. Uninstalled feature IDs are reported, and descriptor steps never execute themselves. Creator publishing, licensing, compute budgets, consent rewards, credit, orders, and receipts are local simulations using the current canonical accounting owner.

Rooms contains the local conversation archive. Web + AI owns personal provider conversations. Their message contents remain with those owners; the shared world receives bounded readiness summaries, not personal messages or credentials.

Hands & eyes opens the existing shared source controller. Start camera or choose local test video explicitly. Hand and eye workers share that one source; Stop, closing/teardown, permission loss, and source loss release it. Eye navigation requires calibration and accuracy checks. The pinned model runtime has automatic metrics transport disabled and verified by provenance tests. Automated source-lifecycle evidence uses clearly labeled synthetic video; it does not certify a physical camera, human gaze accuracy, XR headset, or phone performance.

## Portable package

```sh
python3 scripts/build_pages.py /path/to/fresh-static-output
python3 scripts/package_demo.py /path/to/fresh-package-output
```

On Windows, `scripts/package-portable-demo.ps1` wraps the new package command. The original package command is retained for its prior workflow.

The portable package includes current runtime/phone routes, the phone service worker, vendored geometry and vision assets, `build.txt`, a per-file SHA-256 manifest, and a ZIP checksum. It contains no local Python server. The build excludes hidden files, symbolic links, arbitrary root JavaScript/configuration, and server scripts, and runs the current credential scanner before succeeding. Package outputs must be fresh and separate from runtime sources.

Browser storage is scoped to its origin. Different hostnames or ports have different saved layouts, conversations, and simulations. A downloaded package does not migrate browser state or publish a site.

## Verification commands

Run `npm test` for the full current Node suite. Run the focused Python tests for package reproducibility and bridge contracts through `python -m unittest discover -s tests -p test_package_demo.py -v`, `test_provider_bridge.py`, and `test_gpt_bridge.py`. The Windows CI lane executes real launch/reuse/guarded-stop and read-only status tests. Current browser workflows exercise the exact composed scene, Creator flow, Rooms/My GPT, shared tracking workers, contracts, and the published bundle. Review a workflow's result for the exact commit; an older pass does not verify a new build.

### Prediction Exchange

Open **Prediction Exchange** in Contract Atelier or in the Vivo phone's
Predictions panel. The same view is available at
`src/render/exchange/index.html` under the app root. The Foundry scene uses
local fonts, illustrations and the existing Three.js build. With WebGL unavailable,
a still image replaces the object. No camera permission is needed. The header
and collection point to the demo's existing features. TriBrain opens the selected
fixture's saved analysis and does not invoke an inference service.

**Open markets** reads a local `forecast-board.html` at the app root. If it is
absent, use **Snapshot** to select the export on your device. The file is read
in memory as a compressed data block. No HTML from the file is executed or
uploaded. The date is the export time in UTC. The question count includes one
winner question per fixture plus its related questions. All rows remain
searchable, including dates that have passed since export. The table pages 12
fixtures at a time. No balances, orders, sign-in tokens or contract changes are
used by this view. **Inside** returns to the local Contract Atelier workflow.

From a checkout with a loopback static server on port 8123 and Playwright
installed, run `node tests/browser-prediction-exchange.mjs` for interaction,
responsive layout, offline file import and isolation checks. The browser test
supplies an in-memory test file and blocks outbound requests.
