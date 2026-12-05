# PR70 economic and Creator migration

Source: `carltheghost/matumbo-living-reality-demo#70`, exact head `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`.
Integration base: `453aa271`. This is an additive extraction into current owners, not a merge of the historical owner rewrites.

## Preserved behavior

| Historical capability | Current integration |
| --- | --- |
| Exact local payment requests, authorization, provider fulfillment, split settlement, approved refunds | `economic-finance.js`, bounded command coordinator over the current TokenLedger; single balanced journal per value-moving transition |
| Reserved BUY/SELL orders, rational limit matching, partial fills, price improvement, cancellation | Same finance module; separate purpose-held account for each order; no external venue |
| Funded loan offers, exact term/APR arithmetic, independent local oracle fixtures, collateral, repayment, default and in-kind liquidation | Same finance module; named rehearsal roles and evidence; no external pricing or lending claim |
| Binary prediction rehearsals, stakes, two-role exact proposal approvals, challenge window and deterministic full-pool payout/refund | Same finance module; existing current contracts/house-pool owner remains intact |
| Compute reserve → installed local tool → explicit simulated charge → refund or funded incentive | `compute-jobs.js` with upgraded exact `compute-account.js`, `compute-exchange.js` and consent vault; provider billing always unverified |
| Creator preview/apply/undo, catalogue, shared/derivative packets, licenses and complete attribution DAG, observed use, bounded entitlements and funded payout | `creator-economy.js` reuses the already accepted `creator-design.js` validators; shared/imported identity is never treated as verified |
| Local economic events and read-only world projection | Bounded `economic-timeline.js`, `economic-world-projection.js`; no projection action authority |
| Existing Web+AI compute controls | Optional shared runtime injection; same account/exchange/consent/timeline as Creator, with receipt preflight before debit and truthful unpaid-entitlement labels |
| Local guide and plan plugins | `lens-bot-plugins.js` plus trusted factory/version restore in the existing Bot Plaza registry; no granted action powers |
| Canonical transfer adapter | `token-transfer-canonical.js` selected when the existing engine/facade is supplied; isolated legacy transfer fixtures remain compatible |

The mounted UI is a details section inside the existing NFT Atelier. No renderer, canvas, scene owner or root workspace is introduced. Reviewed designs call the current Reality Assembly adapter; null resets only properties that adapter still owns. Workflow steps remain explicit clicks. Studio source plans can capture this same reviewed design and provenance.

## Concrete compatibility repairs

* Historical runtime restoration assigned a new ledger and private quote maps into the active engine. This version validates the saved engine on an isolated candidate, requires its full journal to already exist as an exact prefix of the current owner, and only replays preexisting receipts. Missing, stale or corrupt domain checkpoints cannot create funded replacement history.
* A byte-identical `adoptTokenEngine` now preserves the live ledger object and its existing observers/capabilities. Newer/different validated snapshots keep the established adoption behavior. The coexistence test exercises the existing house-pool owner before and after finance and after reload.
* Purpose escrow debits require an owner-issued capability. Ordinary sends, vault paths, quotes and raw internal-authority requests cannot sweep them. Generic token reversal cannot bypass a finance refund, return filled assets, erase a debt repayment or revoke paid creator/compute incentives. Snapshot validation rejects historical generic reversals of those receipts.
* Kernel metadata is finite, bounded, deeply copied, cycle-safe and rejects accessors/sparse arrays before invoking their reads. Shared synchronous SHA-256 now encodes astral Unicode and malformed surrogates as standard UTF-8; the canonical FNV receipt chain is unchanged.
* Current issued balances and the accepted exact **40,000,000,000,000 TUMBO intended maximum** remain separate, unchanged authorities. The old `publicSupplyDecision: undecided` label is replaced with the current policy metadata.
* Local economic history limits constrain this extension, without freezing unrelated canonical faucet/quote owners. Stale tabs are fenced before kernel and direct compute/creator/consent mutations; a rejected stored checkpoint is retained rather than overwritten on teardown.
* Historical restore tests now explicitly restore the canonical owner first, matching token boot ownership; all receipt/credit/consent/attribution checks remain.

## Verification

`npm test`: **2,876 passed; 0 failed; 0 skipped** on the integration base plus this extraction. Focused domain run: **265 passed** before the additional coexistence/stale-owner tests. Python browser file compiles with warnings treated as errors.

`tests/browser_creator_economics.py` and `.github/workflows/creator-economics-ci.yml` cover the actual app on desktop and phone with reduced motion: native NFT details, keyboard/touch preview/apply, local catalogue/adoption/funded creator payout, local compute reserve/run/reconcile/reward, unchanged main WebGL context, exact shared Web+AI account, 40T metadata, conserved canonical proof, exact receipt/history reload and scene reset. **Hosted browser execution is pending and requires the root Creator scene adapter commit.** Local Chromium is unavailable; no browser pass is claimed.

## Follow-up scope

The subsequent owner followup is documented in `2026-12-04-pr70-legacy-owner-seams.md` and its JSON capability mapping, including manual Contract/NFT/Wardrobe persistence, native token controls, lesson/game/voice seams and competing historical owner reconciliation. This document records the first extraction checkpoint; it does not claim a live deployment. The root integrator publishes the exact combined tested tree and owns the final PR disposition.
