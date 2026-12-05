# PR #70: remaining UI and chess integration

Reviewed source: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`.
Base: composed `01afc3cf` (existing owner, creator, economics and tracking ports).
Worktree: `review/reality-lens-70-ui-2026-12-05`.

This pass covers the 22 paths in `2026-12-04-reality-lens-70-ui-disposition.json`. That inventory records the exact source/base blobs and candidate content hashes, the behavior retained or ported, and a concrete current-owner equivalent for omitted historical mechanisms. It is a bounded continuation of the full 517-path inventory, not a claim that one UI commit covers unrelated backend/economics work.

## Functional changes

| Owner | Result |
| --- | --- |
| Classic chess rules and AI | Rebuild the complete legal line rather than only FEN, preserving threefold repetition. Terminal positions cannot be played through; draw reason, immutable board/moves and undo restore captures, castling and promotion. Legacy snapshots without `initialFen` reconstruct from their first move. Divergent history is rejected. |
| Current Chess Arena | Keep the existing renderer and classic/2D/4D session ownership. Add takebacks, transparent glyph hit testing, higher spherical orbit, and animation generations so a reset, undo or appearance rebuild cannot be mutated by an old glide/capture callback. Retain the independent 4D state and its undo/redo and contract controls. |
| Reduced-motion chess | Complete piece moves immediately and paint selection, destination, undo, reset and appearance changes explicitly. The old idle-loop-only painting left state changes invisible when that loop was correctly disabled. No decorative animation is started for these reduced-motion operations. |
| Person Studio | Every catalog outfit has its real garment target. Show a local portrait preview and describe the actual procedural Agent Smith/standard-chess behavior. Retain approvals, editor, joints, persistence and the existing renderer. Compact Explore and other controls remain at least 44px high. |
| Photo mascot | Newer look selections win over late responses; invalidated textures are disposed. Bulk preload cannot hold the selected mascot closed. Closed-owner look choices survive, Escape/scene close update the toggle, and teardown fences pending work. Retain the current glass-cube toggle. |
| YouTube | Bound both connection and JSON body, cancel explicitly, ignore stale responses, deduplicate and bound metadata/results, retain the chosen media through close/reopen, expose a selected-video fallback link, and keep one full controller per mounted owner. Reopen does not request autoplay. |
| Feature navigator | Replay appears only for existing replay owners. The action awaits an explicit completion/rejection; the current void host callback receives the truthful `REPLAY REQUESTED` label. Updated room/MyGPT/persistence descriptions retain current Original Seal and 40T policy entries. |
| Current command deck | Observe real runtime readiness and current selection instead of polling or unconditionally declaring ready. Teardown removes the observer. Branch and timeline actions forward to the actual Assembly controls. Preserve the existing mobile dock selectors and structure. |
| City and Block World | A `space` route stays with its canonical navigation owner. Newly registered features remain reachable before a curated rail category is assigned. Current transform, quaternion, shell-relative lid/peek and scalar-adapter fixes remain intact. |
| Optional chibi rig | Keep the current shared avatar-motion functions, which already provide the exports missing from the old branch. Add finite input/seed handling and exact gesture endpoints. The optional builder does not replace Person Studio or standard chess. |

## Current-owner equivalents

The historical command-deck replacement, including `reality-lens-chrome.js`, duplicates the current Assembly's six groups, searchable directory, canonical feature activation, keyboard close and focus restoration. The current static index already provides runtime failure details, feature descriptions and reload/white-paper routes without WebGL. The root integrator was sent the one remaining search-equivalence gap: include `kicker` and `description` in Assembly's current search haystack. The root-owned Assembly file is not edited here.

The old `matumbo:surface-capture` repaint handlers in Agent, Market Constellation, Reality .25 and chess belonged to a snapshot atlas. There is no dispatcher in the composed current tree. Current Assembly mounts live DOM owners; their existing draw/update/visibility paths remain. The old offscreen chess fallback dimensions are likewise unnecessary for the visible native owner. This pass adds no renderer or capture layer.

Reality .25's historical escaped backticks are a concrete regression: `node --check` on the exact source70 module fails at line 318. The current valid template literals are retained. The current hand-intent stream also retains its broader `hand/select` support; the historical version would remove that accepted input.

The historical Person CSS hid all TabEngine/pinned tools globally. That conflicts with the current retained neighboring/pinned owner behavior, so the touch/preview improvements are composed without that blanket hiding. `photo-mascot-set.js` is byte-identical between the source and base.

## Validation

- Full exact working-tree Node suite: **3,197 passed / 3,198**, 113 suites, zero skips or cancellations. The sole failure is the inherited `tests/universal-reality-bridge.test.mjs:142` hardcoded obsolete main cache URL assertion, already repaired in the root's v4 branch. No UI/owner/rules failure remains.
- Initial focused historical/retained tests: **110/110**.
- New mounted owner transitions: **8/8**. These run real event handlers, real chess domain/4D session and real Three geometry/camera/raycast. Only the GPU renderer and DOM are adapted. They cover classic move/takeback through 4D, stale glide cancellation, painted reduced-motion destinations, YouTube cancellation/late results/remount, replay rejection and truthful status, and command-deck canonical dispatch/teardown.
- All changed/new JavaScript parses; `git diff --check` passes.
- No public search provider, sign-in, paid inference or microphone was invoked. Public Piped availability is not claimed; historical health comments were removed and the current provider order retained.
- No local Chromium/GPU browser run was available. Native GitHub browser/Android CI and the final published-page check remain the root integrator's release gates.

Evidence under the shared `evidence/` directory: `ui70-focused-first.log`, `ui70-owner-final.log`, `ui70-full-node-final.log`, and the exact historical `ui70-original-reality25.mjs` syntax reproduction.

## Composition notes

No edits to `src/main.js`, `index.html`, package/workflow/build scripts, the canonical renderer, frozen server or ledger authority. Preserve the economics follow-up's separate `ready: owner.ready` return member in `person-studio.js`. Refresh the changed module import revisions in the root's bootstrap as appropriate. Merge the already-reviewed v4 cache assertion repair before interpreting the final all-suite result. The next assigned investigation is the v4 Android retained-world WebView callback timeout; it is separate from this UI checkpoint.
