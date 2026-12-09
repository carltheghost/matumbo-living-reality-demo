# Composed browser proof preflight

Reviewed source: `8655261272cfb14542a33c1ea28fdaaeb2f631fb`.

This review compares each new browser proof with the production DOM, route
mounting and domain owner APIs. It does not claim a Chromium execution; the
local executable is unavailable and the first native GitHub browser run is
still required.

| Proof | Production contract checked | Result |
| --- | --- | --- |
| Tracking desktop and phone | Explicit source Start, one preview and capture stream, hand and eye worker states, Stop cleanup, header keyboard controls, Gesture Lens handoff, projection-session surface registry | Selectors and snapshots match the current shared tracking owner. The fixture substitutes only camera pixels; it does not establish physical hand or gaze accuracy. |
| Creator economics desktop and phone | Lazy disclosure mounting inside NFT Atelier, reviewed preview/apply/publish, visitor adoption, funded settlement, local compute reservation/reconciliation/claim, 40T policy, canonical receipts and reload, native design reset | Selectors and API shapes match the composed Creator and economic owners. The same ledger/account seam is retained; there is no Creator renderer. |
| Conversation desktop and phone | Local room create/message/leave/reenter/reload, four Web + AI tabs, keyboard End, embedded API handoff, signed-out My GPT, original Compute owner | Selector and routing contracts match. Fixed the proof weaknesses described below. |
| Token and manual contract desktop and phone | Lazy native token tools, existing engine identity, explicit demo funding, last successful transfer replay, vault deposit/reload, manual house declarations, backup rejection and bounded reset | Selectors and API shapes match. The existing script explicitly supplies pool outcomes and preserves shared outcome and token history. |

## Proof changes

The conversation proof previously asserted a disabled Send button while its
composer was empty. An empty composer is disabled even for an authorized
provider, so that assertion could not distinguish the authorization gate from
the empty-message gate. It now types a nonempty draft before asserting that
Send stays disabled while signed out. It continues to reject every attempted
provider request other than a GET.

The proof now waits for the existing runtime's `ready` state and a connected
renderer on both initial load and reload, then explicitly asserts that the
same connected renderer survives the owner handoff. Comparing two absent
renderer values can no longer satisfy the identity assertion.

Required screenshots in the conversation, Creator and local owner scripts use
the same explicit 60-second capture budget already used by the current
universal/contract browser proofs. Capture errors still fail acceptance. No
navigation, click, provider, tracking or Android budget was enlarged.

No production source, workflow gate, provider credentials or Android source
was changed. No confirmed production selector or owner API mismatch remained
after this static preflight.

## Verification

- `node --check` passed for both JavaScript browser scripts.
- Python compilation with `-Werror` passed for both Python browser scripts.
- Thirteen focused existing My GPT owner, provider, callback, navigation and
  lifecycle tests passed, with zero failures, cancellations or skips.
- `git diff --check` passed.

Next evidence: execute all four existing browser workflows on the exact
composed candidate, retaining desktop and touch/reduced-motion artifacts.
