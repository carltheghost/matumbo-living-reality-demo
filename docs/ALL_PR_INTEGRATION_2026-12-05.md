# All open maTumbo PRs integrated — 2026-12-05

This checkpoint supersedes the earlier integration source-sync and composition status. It combines every open PR at intake (#226–#238) without replacing the renderer or canonical object state. Exact source heads are recorded in [the integration inventory](integration-2026-12-05.json).

## What is included

| PRs | Integrated work |
| --- | --- |
| #226 | Lens wheel navigation, Arrange-only resizing, native camera takeover |
| #227 | Preserve malformed or externally replaced ledger checkpoints |
| #228 / #234 | Protected ObjectSpace inspection, evidence projection, authenticated encrypted content gateway |
| #229 / #237 | Persistent Music object, native renderer wiring, current dual-signature core |
| #230 / #233 | Production crypto, exact encoded-size limits, strict native algorithms and mandatory hybrid TLS CI |
| #231 / #236 | Compartment authorization, epoch/region binding, one-use permits, research exclusion policy |
| #232 / #238 | Key lifecycle, explicit custody adapters, independent per-custodian grants, rollback and trusted relic checkpoints |
| #235 | Reject specialized NVIDIA models before general-chat provider calls or request budgets |

## Integration defects corrected

1. The encrypted gateway now composes with the permission wrapper. The wrapper requires and implements exact-record `confirm_allowed`, reauthorizes before canonical confirmation, and rechecks permission afterward. False, stale, exceptional or revoked confirmation retains pending-binding evidence and releases no plaintext.
2. The actual production crypto and authorization operations call the shared safety policy. Dual verification reaches its final policy gate only after both native signatures verify. Ω remains research, with no established post-quantum security level.
3. The precise 87,865-byte payload envelope cap and early Base64URL bounds survive the review merge; the older vendored module in #234 did not overwrite them. The ObjectSpace gateway independently retains a 48-KiB content budget.
4. `?feature=music`, invitation links and hash aliases resolve to the existing `youtube` object. Saved identity and the current renderer slot remain intact.
5. World-level Music diagnostics expose only whitelisted connection metadata. Private Studio text, grant records, capability tokens, errors and signed relic bytes stay inside the authorized view.

## Verified locally on the combined source

- `python scripts/run_tests.py`: **3,536 passed**, 0 failures, 0 skips; 113 suites.
- `MATUMBO_REQUIRE_HYBRID_TLS=1 python -m unittest discover -s crypto_lab -t . -p 'test_*.py' -v`: **71 passed**, no skips. Native cryptography 50.0.0 and OpenSSL 3.5.9; both real TLS loopback negotiation and classical-only rejection executed.
- `python -m unittest discover -s services/vivo/tests/security -p 'test_*.py' -v`: **46 passed**, no skips.
- `python -m unittest discover -s tests -p 'test_*.py' -v`: **116 discovered, 109 passed, 7 skipped**, no failures. The seven skips require PowerShell and remain the Windows CI gate.
- The complete Python suite includes **11 new gateway/permission/native-crypto composition tests**. They failed against PR236 before the repair (one assertion failure and 27 subtest errors) and pass against the actual combined implementation.
- Four production-policy tests cover nine public primitive entry points, forbidden algorithms and final dual-signature policy denial. Against the prior core they produce 16 failing subtests; all pass after integration.
- Provider bridge acceptance separately passed **38 tests** using real loopback HTTP and mocked provider transport. No paid inference was requested.

Counts above are separate suite results; overlapping focused results must not be added into a unique-test total. Raw focused evidence and log hashes are under `evidence/integration-2026-12-05/`. CI is required on the final remote tree; previous branch runs are historical evidence only.

## Hosting and remaining activation gates

The ChatGPT-hosted Foundry has its own renderer, Worker and D1 stores. Importing this source cannot activate Python crypto, OpenSSL TLS, independent custody, or a canonical session/grant authority in that Worker. Protected routes remain unmounted until those real host services are supplied and verified. Synthetic test ports are not production custody.

The existing hosted native adapters must preserve Search/Back, neighboring and pinned objects, local audio, account access, existing storage identifiers and the Site audience. The hosted capability guard and token terminology have their own source tests. A source save is not a live deployment.

Rendered Music owner/listener and physical-phone Lens acceptance remain separate from Node and loopback tests. The previously recovered phone Lens run had an intercepted Viewpoint-control action; this checkpoint does not relabel it as passed. No provider playback or whole-application post-quantum security is inferred from the above tests.

## Next concrete gate

Verify the final remote combined tree in CI, complete native hosted adapters against the existing Site renderer, and verify its published fingerprint and changed user journeys. Provisioning real custody/authority services requires actual authorized endpoints and administration; no substitute in-memory service may silently unlock protected content.
