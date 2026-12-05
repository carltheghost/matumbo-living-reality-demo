# PR 70 owner ports: Rooms, My GPT and Connections

Source: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`. Integration base: `7f772039a7914e782d3dc66af71e34045ef5193f`. This follows the bounded #70/#71 checkpoint, preserving current main's renderer, token authority, Council missions, compute UI, NFT owner and existing feature routes.

## Retained behavior and current owners

| Historical area | Current integration | Evidence |
| --- | --- | --- |
| Room archive and conversation UI | The existing Room portal owner uses the previously ported `room-workspace` domain and one `room-conversations` view. Create/select/enter/leave/save/reload/import/export remain local; observer roles and revoked canonical membership cannot write. Real audio envelopes keep separate unlock codes. | `room-workspace`, `room-spaces` and `room-conversations` tests; actual Three.js portal reconciliation and native DOM reparenting are covered. |
| My GPT local profiles and selected history | Domain is retained; one MY GPT tab is added after the current WEB/AI HELP/COMPUTE tabs. The default remains WEB. Import excludes tools/system/analysis and follows only the selected branch. | Fifteen domain tests and 48 UI/owner tests cover bounds, conflicts, imports, provider gates and late-result cancellation. |
| My GPT provider/voice UI | Reuses current Web + AI DOM and shared voice coordinator. Explicit account/model/provider actions and opt-in voice dialogue remain. Owner contexts contain only destination identity; changing owner stops capture. | Same-owner reparent test, close/minimize lifecycle, account consent, wrong-service/public-origin rejection and bounded request deadlines. |
| Network tools and connection controls | Mounted inside AI HELP, with no new root object or floating app. Public checks and reference conversion remain bounded and provenance-bearing. Provider/Bot Plaza handoffs select the original owner. | `api-connections`, `network-tools` and embedded-owner tests. |
| Provider-navigation policy | Explicit allowlist replaces the prior blacklist: only `provider-refresh` and `explicit-live-route` may refresh on a selection. Unknown handoff methods stay local. | Behavior regression for Connections, voice, new plugins, restored routes and existing feature cards; main source still uses that guard. |
| GPT and NVIDIA loopback bridge | Optional separate process; no provider execution at import/startup. Host/origin, route, payload, identity, scope, model, resource and output checks are preserved. Current standalone receiver and Field Lab entrypoints are added to its static allowlist. | 75 Python tests, including real loopback HTTP and RSA-signed identity fixtures. No live upstream request. |
| Older surface-document/atlas assumptions | Replaced by the existing renderer's native DOM reparenting. No old semantic painter, alternate assembly root or extra WebGL renderer is introduced. | Original controls retain object identity and handlers through reparent and teardown/remount. |
| Historical network browser verifier | `scripts/verify-network-tools.cjs` now runs the current-owner proof, not the old surface atlas/Text view UI. | New `tests/browser-conversation-owners.mjs` and narrow `Conversation owner proof` workflow. Local browser execution remains pending. |
| Historical guides and screenshots | Current MY_GPT/API_CONNECTIONS/VOICE guides describe the actual owner integration. Earlier screenshots/acceptance documents remain historical evidence at the source commit. They are not relabeled as current proof. | Source-blob inventory plus current tests/review; the new workflow records its own device evidence. |

## Concrete repairs

1. The historical backend always requested `chatgpt.tokens.use.direct` even when the visible plan checkbox was clear. A new regression failed on that source. Identity/session scopes are now the default; the explicit checkbox adds plan scopes and consent. Granted scopes still gate actual requests.
2. Closing/destroying the Room extension used to remove borrowed canonical toolbar/evidence nodes. Teardown now restores them, removes listeners, releases media resources and permits a single clean remount with saved history.
3. The projection-only Room renderer initially reached directly into browser storage. Content-store resolution now belongs to the dedicated conversation owner. The existing release-boundary gate is unchanged and passes.
4. Web + AI teardown now aborts owned requests, cancels media, removes listeners and disposes the optional views. Main supplies stable Room/My GPT destination identities to generic dictation.
5. Accepted HTTP bodies now have a total deadline, including trickled input. Rejected bodies retain their prior bounded drain. NVIDIA credential redaction precedes output truncation, preventing a partial echoed key at the boundary.
6. New tabs/controls retain keyboard tab navigation and 44-pixel targets. The embedded Network layout remains in its owner; its panel uses region semantics.

## Validation at this checkpoint

- Complete Node suite: **2,756 / 2,756 passed**, 104 suites, zero failures/skips/cancellations.
- Focused Network/My GPT/route owner suite: **98 / 98 passed**.
- Python bridge suite: **75 / 75 passed**, using fixture keys/providers and actual local HTTP. Installed test versions: PyJWT 2.13.0, cryptography 50.0.0. `requirements-gpt.txt` includes these supported versions.
- Node syntax, Python compilation and `git diff --check` passed.
- Current bootstrap's referenced static assets are admitted by the bridge allowlist; backend source/credentials are not.

Logs: session `evidence/reality-lens-70-owners/`, including `full-node-final.log`, `network-owner-focused.log`, `python-bridge-final.log`, and the failing-before `plan-consent-before.log`.

The local Chromium binary is unavailable, and the earlier supported download was rejected. No current browser pass is claimed. The new workflow covers desktop and touch/reduced-motion creation/save/leave/re-entry/reload, keyboard tab selection, same-owner Connections handoff, original COMPUTE section, viewport overflow and the existing renderer. Provider requests in that proof are fixtures or blocked. Actual account sign-in, live provider availability, physical microphone quality and Windows-native DPAPI remain configuration/device checks, not inferred from mocks.

## Integration dependency and remaining ownership

`network-tools.js` imports `LENS_BOT_FACTORIES` from the separately reviewed legacy agent's `lens-bot-plugins.js`. That file is deliberately excluded from this owner commit to avoid a second plugin authority. Merge the legacy factory/registry candidate with this change before testing the combined tree. The legacy agent owns economic/runtime/creator/persistence changes; this change reserves its `economicRuntime` Web + AI seam and leaves current economic operations intact.

The new workflow is a pending publication gate. Existing ObjectSpace CI has a separate interior-entry timeout under root investigation; these owner changes do not alter that runtime or its smoke script. Continue remaining #70 surface/tracking/economics/support inventories from their assigned current owners.

Protocol reference inspected: https://developers.openai.com/siwc/token-sharing-open-source and https://developers.openai.com/siwc/token-sharing-open-source/sign-in. The integration uses only official fixed OAuth/Responses endpoints, requests no existing ChatGPT history and exposes no remote tools.
