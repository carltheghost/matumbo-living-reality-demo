# PR70 native activity and shared economic navigation

Original reviewed source: PR70 head `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`.
Implementation base: `5e5f2161`, with the independent bridge-material repair
`58c8d8438e5dfa2eb19f77ad8f296b4c86c98435` already present in this isolated branch.
This checkpoint closes the two additional main-composition gaps found during
the final 517-path review. It does not claim hosted browser execution.

## Reconciliation with the current owners

| Original PR70 behavior | Current-owner implementation and boundary |
| --- | --- |
| Asset Token exposes an explicit activity button and lazily loads its activity console | `mountTokenActivityTools` adds `asset-token-activity` inside the existing Asset Token panel. The first explicit open loads the current activity renderer; subsequent opens reuse the same controller and DOM. The old unconditional startup import is removed. |
| Activity content appears in the token owner rather than a second floating chip | The existing `tg-console` is attached inside the native Asset Token content. Its standalone cube, tether and chip remain hidden; the renderer receives the existing Three instance, world, camera and canvas. No new WebGL renderer is created. |
| Existing token activity actions remain available | Hunger, presence check-in, ribbon, daily drip, tip, score and leaderboard use the existing activity adapter. Native activity targets the canonical current account `u:you`. Opening performs no demo leaderboard funding; the default renderer no longer invokes `seedDemoBurrow`. Funding and activity commands require their own explicit controls. |
| Asset Token can be reopened after another mobile panel hid it | The Asset Token route clears its existing panel's hidden/aria-hidden state before native attachment. Leaving the owner closes activity and updates its accessible toggle state without destroying the reusable controller. |
| PAYCORE, T402 and Ledger show the shared economic summary | Read-only sections observe the current `createEconomicRuntime` snapshot in each existing owner. They show canonical receipt and transition counts, exact funded reward-pool units, chain validity and the local simulation scope. An unavailable snapshot is shown as unavailable and disables the navigation button; no balance is invented. |
| These owners can open shared service payment or proof | Visible buttons select the existing NFT Atelier owner and open its existing Creator economic `services` or `proof` pane. They reuse one `mountOurplaceEconomy` instance. Navigation invokes no economic command, provider, funding, signing or settlement. |

The accepted canonical token engine, #124 exact-unit accounting, existing house
reservations and 40-trillion intended maximum remain authoritative. This patch
creates no alternate ledger, private balance map or market engine. Integer
reward-pool amounts are formatted through BigInt division and remainder, so
the summary retains all three decimal places without floating-point rounding.

Activity loading is deduplicated and retryable. A module arriving after owner
closure or destruction cannot mount. Escape, the native close button and route
changes synchronize accessible open state. Disposal removes only the activity
owner's content and listeners. The final main teardown adds activity destruction
and summary disposal immediately after existing token-tools destruction; the
parallel BFCache lifecycle patch must retain these calls inside its nonpersisted
teardown branch.

## Verification

The focused command was:

```sh
node --test tests/token-activity-tools.test.mjs tests/economic-owner-links.test.mjs tests/token-gamification.test.mjs tests/economic-owner-coexistence.test.mjs
```

**44/44 tests passed**, with no skips. The new tests mount the actual pinned
Three activity renderer and the actual Creator economic UI over the current
canonical engine; their DOM adapter supplies browser DOM operations only.
They prove no startup/activity-open journal or balance change, a presence
receipt for `u:you`, controller reuse, late-load cancellation, retry, native
content preservation, exact live summary updates, service/proof selection,
unchanged reserved funds, unchanged ledger identity and unchanged 40T policy.

`npm test` passed **3,316/3,316 tests**, with no failures, cancellations or skips.
JavaScript syntax checks, strict Python compilation of the updated acceptance
script and `git diff --check` passed.

Evidence saved outside the checkout:

- `evidence/legacy/economic-owner-links-focused.log`
- `evidence/legacy/economic-owner-links-full.log`

The existing `creator-economics-ci.yml` local-owner browser job now exercises
the explicit activity button, real current-account check-in, exact visible
directory actions, PAYCORE/T402/Ledger navigation, Asset Token reentry and
controller reuse on desktop and touch phone with reduced motion. It retains
the existing transfer replay, vault reload, manual-contract backup and 40T
checks. Its renderer audit now includes activity and the shared economic UI.
The new module paths are included in the workflow's change filter.

**Next verification:** fresh hosted browser CI on the integrator's composed
commit, then exact-build live publication proof. Local Node tests and Python
compilation are not a browser or live-deployment result.
