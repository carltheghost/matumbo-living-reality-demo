# PR70 remaining owner integrations

Historical head: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`.
This followup is built on `81a1f23b`, which combines the economic extraction
`a63b8146` and native Creator application `2404fdeb`. The machine-readable
capability and evidence mapping is in `2026-12-04-pr70-legacy-owner-seams.json`.

## Retained user paths

Academy now retains the complete bounded answer session independently of its
24 visible trace rows. Replay rebuilds the same answers, progress and XP, and
the next-lesson control selects the next unfinished lesson. Arena replay keeps
the complete bounded action record. Orbital Duel has nine turns, making its
published charge/charge/pulse objective reachable; completion distinguishes
winning from exhausting the available turns.

Bot Plaza applies expiry before updates and approvals, even without a preceding
read. Its view uses the queue's clock, avoids duplicate rows during reentrant
expiry notifications, identifies shipped versus session-only plugins, and shows
held startup declarations. Current clock injection remains a fallback. Luna
uses the existing voice-session owner; closing, hiding or destroying the owner
stops spoken output and fences delayed voice callbacks.

NFT Atelier preserves local designs, attributes, burned records and deterministic
identities across reloads and JSON backups. Rendering details no longer records
an inspection on every repaint. Wardrobe preserves authored outfits, selection
and equipment; imports stage and validate every row before replacing the live
collection. Starter mappings remain immutable. A restored saved outfit waits
for the existing Person owner to finish restoring before applying its mapping;
a fresh default does not overwrite the Person's appearance. These collections
report storage failure honestly and keep exportable in-memory work. Corrupt or
newer saved data is not silently overwritten.

The manual Contract Atelier now persists by replaying the **current** engine,
writing a complete candidate before adopting it. Its native controls expose
optional single-house/pool accounting with exact hundredth-credit declarations
and contributions. Every register/join operation carries the current required
`operationId`; `capitalUnits`/`amountUnits` remain exact integers. Backups retain
these identities. Manual reset leaves an injected shared outcome desk, award
history and token ledger unchanged. Invalid backup/import, storage failure and
stale-tab errors leave the accepted state intact.

Asset Token now contains an explicit **Local balances, transfers & vault**
section. It mounts the existing ticker, transfer and vault controls inside that
native owner. Opening the section does not issue demo grants, create a second
ledger or start chip renderers. Funding is a separate explicit TUMBO simulation
action; sMIMAS is obtained through the existing exchange. Transfer replay uses
the last successful request snapshot, including its original key, even after
the form is edited. Vault positions display the current `amountFluff` and
receipt keys. Existing vault atomic updates before observer notification remain
in place. UI subscriptions and animation resources are released on teardown.

## Repairs to shared ownership and receipts

The current browser facade is checked before returning a cached base. Matching
vault/transfer layers remain installed, conflicting or partial owners fail
closed, and an explicit forced installation affects only its requested target.
This is a narrow facade-selection repair; it does not replace balances, supply,
the quote engine or the current economic custody guards.

The stronger current snapshot format and full issued-quote registry are retained.
Historical reversal tests exposed seven missing semantic checks in restoration:
a rehashed journal could name an inconsistent original, substitute balanced
legs, or evade the permitted window. Restore now checks the exact prior original
ID/key, deterministic reversal key, allowed action and inclusive final tick,
then derives the exact compensating legs. A positive Void tithe is compensated
by the market maker, as the live engine requires. Economic operations still
require their own domain's refund/cancellation transition. These checks run on
the candidate before it becomes the current owner.

The ticker uses the same inclusive boundary and does not offer generic reversal
for economic, genesis or lifecycle journals. Trade labels now agree with their
actual TUMBO→sMIMAS buy and sMIMAS→TUMBO sell directions. Lifecycle surface
capture uses its existing scene. The accepted **40,000,000,000,000 TUMBO intended
maximum** remains exact policy metadata; current issued simulation balances and
reservations keep their existing owners.

## Deliberate reconciliation of competing historical implementations

The old manual-contract rewrite cannot be merged over the current #124 engine.
It removes exact house-pool subunits and operation replay identities, overloads
the same register/join methods with a different funding model, and adds
floating-point LMSR positions, redemptions and investor-payout claims. Current
house accounting explicitly records unbacked local declarations and says that
investor payouts are unavailable. The integration retains those accepted
constraints and provides persistent, reachable UI access to them. It does not
create another competing ledger or assert that rational limit orders are
identical to LMSR pricing. The separate current finance simulation already
preserves funded order matching and prediction payout/refund workflows.

Likewise, the historical token store is not substituted for the current one:
doing so would lose full issued-quote validation. Only the missing reversal
semantics are brought forward. The current outcome/relic workspace is stronger
than the historical source: it retains atomic shared history, receipt-verification
reads, credential-material rejection and sanitized diagnostics. The historical
vault domain would move auxiliary state updates after observer notification;
the current reentrant-safe ordering is preserved.

## Verification and remaining publication work

The full Node suite passes **2,999/2,999**, with **zero skipped tests**. Added
coverage includes canonical facade identity, BotPay challenge/payment/fulfillment,
reversal restoration, exact-unit manual persistence and mounted manual reset,
NFT persistence, wardrobe restore and Person readiness, lesson/game replay,
proposal expiry and voice teardown. The prior coexistence test continues to
prove that finance use/reload preserves the current house reserve and 40T
metadata. Python browser files compile with warnings treated as errors.

`tests/browser_local_owner_tools.py` adds an actual mounted desktop/phone gate:
native Asset Token open, explicit faucet, keyboard/touch transfer and replay
after editing the form, vault deposit and exact reload, no token-tool WebGL
context, then native manual house creation/contribution, exact-unit backup
reload, rejected malformed replacement and shared-outcome preservation on reset.
It runs as the `local-owners` job of Creator Economics Acceptance and saves
screenshots and JSON evidence. **Hosted execution is still pending.** This
environment has no working local Chromium, so no browser pass or live deployment
is claimed here.

The root integrator owns the final combined tree, supported phone dependency
staging, cache manifest union, fresh hosted checks, main integration and live
verification. New runtime module paths to include in that staging/cache review:
`src/domains/contract-atelier-persistence.js`,
`src/render/manual-contract-tools.js`, and `src/render/token-owner-tools.js`.
