# PR 70 — remaining domain and surface bindings

Review date: 2026-12-04. Original PR head: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`.

This candidate completes the assigned portal-session, Web + AI boundary, projection-session, and Gesture Lens binding audit. It is based on current combined source `963ff62f366627e163c45b88fe7fd49801a0f868`, including the current My GPT/Rooms owner port `6b0184bc` and shared tracking owner `960e4da7`.

## Verified result

The final code passed **3,185/3,185 tests**, with zero failures or skips. The focused domain, gesture, projection, My GPT and API-connection tests passed **166/166**. Syntax and whitespace checks passed. Six selected behavioral regressions all fail when run against the original `01afc3cf` modules and pass with this candidate.

The existing desktop/phone tracking workflow now covers the production Gesture Lens handoff and mounted-owner wiring. That browser extension still requires exact-head CI: this workspace has no usable Chromium binary. Its capture fixture uses synthetic canvas video and real production workers; it makes no physical-camera, hand-detection or gaze-accuracy claim.

## Portal handles and existing sessions

The current opaque handle registry accepted only issued objects for portal entry, but `createSession` still accepted frozen copies. More seriously, `revoke` created a revoked copy without revoking the original immutable object. A session holding the original continued to report healthy, and portal entry and return still accepted it.

The private registry now maps every issued view to one shared revocation record. The original object remains frozen; revocation becomes observable through `isHandleRevoked`, the existing session health view, and both portal entry/return operations. Diagnostic session lifecycle remains available so a revoked session can report its actual state.

`isAuthenticHandle` remains the canonical public membership check. It provides the historical `isIssuedHandle` behavior without replacing the current API. Imports remain unversioned throughout the issuer/session/entry/health graph, so query-specific module instances cannot accidentally become separate authorities. A deliberately foreign issuer and an exact frozen clone are rejected. A separately instantiated session module cannot impersonate the canonical health-view symbol.

Finite expiry validation also rejects `issuedAt + ttlMs` overflow. The health test now observes the real `closing` transition; it no longer manufactures an `offline` status in a copied result.

| Probe | Original `01afc3cf` | Candidate |
|---|---|---|
| Frozen copy accepted by session creation | Yes | No |
| Original handle accepted for portal entry after revoke | Yes | No |
| Existing portal session can return after revoke | Yes | No |
| Existing session health after revoke | Healthy | Revoked |
| Overflowing expiry accepted | Yes | No |
| Shared observation tolerates absent optional owners | No | Yes |
| Fallback `activeFeature.surfaceOpen` type | Object | Boolean |

## Projection-session ownership and privacy

A stray positional argument made `surfaceOpen` receive a snapshot object instead of the navigator boolean for routes without a dedicated facet. The call now matches its signature. When an actual mounted owner exists, that owner's open state determines visibility; an absent optional owner preserves the dedicated-facet/navigator fallback. An absent migration preview is now treated as empty metadata rather than crashing the entire shared observation.

The richer existing Neural Mesh facet from PR 140 is retained, including selected type, record count, trace count, advisory status and execution restrictions. Main now supplies its actual Neural Mesh getter; the Agent route observes its actual Bot Plaza owner instead of aliasing Neural Mesh. The Agent facet publishes only selected bot ID and count, with no bot names or records.

The mounted map now observes the existing Block World, Contracts, Asset Token preview, Agent/Bot Plaza, Chess, White Paper, Gesture Lens, YouTube, Social Mirror and Web + AI owners. Asset Token visibility follows its real route/hidden classes. Reality Lens observes the current Reality Assembly owner. Person reuses the existing presentation getter, preserving approved Studio behavior and the canonical Person deep-link fallback.

My GPT contributes only a bounded readiness record: known provider, connected/pending booleans, known connection state and declared local-browser persistence mode. Connection state does not claim that a provider response has been verified. Persistence mode does not claim that a particular write succeeded. Account IDs, credentials, workspace messages, assistant notes and room messages remain with their owners and are excluded from the shared projection. Regression tests check that private fixture content never appears in the composed JSON.

## Web + AI wording

The earlier claim that no local provider bridge exists is obsolete after the current My GPT integration. The boundary and copied prompt now distinguish ordinary provider link-outs from the separate, explicitly authorized local ChatGPT/OpenAI API connection. The copy describes both Send and an explicitly started voice conversation, keeps provider credentials on the local server, and identifies compute credits as local simulation. Imported chats and notes stay local until they are sent.

## Gesture Lens and the single camera owner

The existing Gesture Lens button now opens the already mounted Hands & eyes controller through the current main entry point. Opening those controls does not start capture. An unavailable controller reports unavailable and does not fall back to a second camera request. Pointer/touch rehearsal and gesture buttons remain usable.

The reusable standalone preview still works when no tracking opener is supplied. Its permission and playback lifecycle now invalidates pending requests on close/stop, shares an outstanding permission request, disposes a late stream, and prevents a late video-start resolution from reviving a stopped preview. Track cleanup continues even if one track fails to stop. Regression tests cover those asynchronous boundaries.

The existing browser gate additionally selects Gesture Lens through the production navigator, activates its real button by keyboard, checks the same shared camera owner, verifies no extra capture request, and checks mounted owner indexing and the corrected Neural Mesh binding. The earlier worker, explicit start/stop, telemetry, phone layout, keyboard and reduced-motion checks remain in place.

## Integration and evidence

The candidate rebased cleanly onto `963ff62f`. Main edits are limited to the explicit Gesture Lens opener, the read-only owner getters/map, and cache revisions for the three changed renderer imports. Portal issuer imports deliberately stay canonical and unversioned. The timeline and Three.js scene/renderer implementation retain their current owners. Root remains the remote and hosted integrator.

The first full run on the older base was 3,178/3,180. One obsolete Person source assertion expected an unconditional object literal; it was updated for the actual optional Assembly owner. The other was the frozen universal-bridge cache-query assertion already repaired in the root's prior Contract integration. Rebasing to the current combined source retained that existing repair, and the final full run is green.

Machine-readable provenance, code hashes and before/after probes are in `2026-12-04-domain-bindings70.json`. Detailed logs are retained under `evidence/missions/domain-bindings70/`: `before-regressions.log`, `before-after.json`, `focused-tests.log`, and `final-full-tests.log`.

Next gate: root integrates this candidate and runs the existing exact-head desktop/phone browser workflow before treating the new handoff as browser-verified. This report covers the assigned bindings, not the disposition of every other feature in PR 70.
