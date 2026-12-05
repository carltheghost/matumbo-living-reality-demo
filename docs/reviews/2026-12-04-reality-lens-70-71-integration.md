# Reality Lens PR #70 / #71 integration checkpoint

## Scope and exact sources

Integration base: `9d568192`. PR #70 head: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`. PR #71 head: `975021c6d70cfbf05656b7e22a01c16e02892d1e`, stacked on earlier #70 base `e54d52dd2a2b0d2cfac079349daadfc027384e05`.

This checkpoint ports #71's source Studio and GLB inspector into the current NFT Atelier owner and a bounded set of #70 voice capabilities into the current Assembly. It does not represent all of #70 as finished. The accompanying JSON inventories every changed path against the recorded PR bases, including blob IDs and its integration disposition. Historical evidence is preserved by those exact source commits; it is not relabeled as current browser verification.

## Integrated behavior

- **NFT Atelier → Sources & assets** opens source import, literal text reading, cited keyword search, source access controls, production plans with five role tasks and explicit user-reported completion. Closing disposes private views; reopening reloads the separate browser storage. Current NFT, relic, ledger and renderer owners remain in place.
- **GLB inspection** reads only an explicitly selected file, bounded to 25 MiB. It validates its supported binary glTF profile, computes SHA-256 and provides a structure-only receipt. It never installs geometry, claims ownership or authorizes a reward. Closing the host invalidates pending inspection results.
- The strict descriptor and provenance functions are extracted to `creator-design.js`. This supplies #71's inert lineage validation without importing #70's alternate economic runtime. The current simulated NFT is not presented as a Creator design; no lineage is invented for it.
- **Voice** is attached to the existing Assembly header, with Alt + Shift + V as a keyboard shortcut. Recognition stays explicit, transcript review precedes insertion, ordinary field validation remains active, and Search is a separate explicit submission of the visible existing search form. A hidden search retains the words and reports how to continue.
- **Voice messages** opens the local audio notebook, with reviewed capture, default encryption, separate unlock codes, import/export, storage-conflict recovery and explicit playback. Its storage is separate from canonical Rooms membership. **AI tools** opens the existing Web + AI owner; it does not claim that historical My GPT has been integrated.
- The independent bootstrap fallback retains dictation/copying when the 3D boot fails. A successful later boot transfers reviewed words only, with a fresh destination.
- Shared voice lifecycle, strict audio-envelope APIs, the local Room archive domain and the portable browser voice kit are retained with tests. The half-duplex voice controller is available as a tested library; no current provider owner invokes it.

New controls meet a 44-pixel minimum. Studio scrolling respects reduced motion. New tools reuse existing feature owners and do not replace the Three.js renderer, root, object layout, current token engine or right-side dock.

## Validation

- Full `npm test`: **2,616 tests passed**, 104 suites, zero failures, skips or cancellations.
- Focused imported domain/UI suite: **130 passed**, including actual encrypted envelope operations, malformed GLB byte validation, source-access revocation, local room persistence and speech lifecycle races.
- New mounted composition regressions: **5 passed**, covering current navigator/search reuse, source/project save and close/reopen, private-view cleanup, owner changes and an in-flight GLB inspection canceled by host closure.
- `python -m unittest tests.test_voice_kit -v`: **3 passed**. The built ZIP is reproducible, all payload hashes match, the extracted package runs independently, and existing output cannot be overwritten.

The local browser environment remains unavailable for a real device run. These Node browser doubles establish handler/domain behavior, not microphone quality, layout geometry or phone performance. The existing GitHub browser workflows remain required before publication. Full logs are held in the session evidence directory `evidence/reality-lens-70-71/` for the integration owner.

## #70 work that remains unique and unfinished

The large historical change is not rejected merely because it is large. No equivalence to current main has been established for these additions, and they must not be closed as superseded on this checkpoint:

| Area | Historical unique source | Required next integration |
| --- | --- | --- |
| Economic operation registry and persistence | `economic-kernel.js`, `economic-runtime.js`, `economic-world-projection.js`, `economic-finance.js`, `compute-jobs.js` | Bind to current canonical ledger, receipt/idempotency and reservations; test the union before exposing its current-owner UI. No proven API incompatibility is asserted solely from path overlap. |
| Creator economy and design sharing | `creator-economy.js`, `ourplace-economy.js`, `ourplace-finance.js` | Descriptor/provenance validation is ported; registration, usage, licensed derivatives and funded reward flows still require current authority integration. |
| Room conversation UI | `room-conversations.js` plus historical `room-spaces.js` changes | Local archive domain and audio envelopes are tested here; wire the conversation UI through current membership/projection owner without replacing it. |
| My GPT and provider tools | `my-gpt.js` in domain/render, `api-connections.js/css`, `network-tools.js`, `provider-navigation.js`, `gpt_bridge.py`, `provider_bridge.py` | Review actual endpoints, consent, lifecycle, current owner and provider configuration; no provider calls are activated by this checkpoint. |
| Eyes, hands and tracking | `eye-gaze.js`, `tracking-interaction.js`, detector workers, `hands-eyes-controls.js/css`, `reality-tracking-input.js`, vision models/WASM | Reconcile with current camera/input owners and verify device/resource cleanup plus asset provenance and runtime loading. |
| Surface/document stack and alternate home | `reality-surface-*`, `reality-home-surfaces.js`, `reality-lens-chrome.js`, `orbit-navigation.js` | Preserve current Assembly root and object surfaces. Review useful mechanisms as additions; do not replace the evolved renderer with the historical owner. |
| Other persistence/plugins | `contract-atelier-persistence.js`, `lens-bot-plugins.js` and existing-owner diffs | Compare with current contract persistence, provider authority and lifecycle before porting. |
| Support scripts, asset files and historical test fixtures | See complete JSON inventory | Reconcile after their owning runtime migration; historical screenshots are not fresh evidence. |

#71's unique source modules, domain tests and functional UI are retained by this checkpoint. Its historical `ourplace-economy.js` mounting seam is replaced by the tested current NFT host composition. #70 remains partially integrated; continue from the exact inventory rather than reimporting its older main/renderer wholesale.
