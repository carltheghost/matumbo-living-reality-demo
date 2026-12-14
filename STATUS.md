# maTumbo Living Reality — status

## TriBrain verified status — 2026-12-14

**Draft PR [#64](https://github.com/carltheghost/matumbo-living-reality/pull/64), commit `928aaf058499473e34f9439744756e91868ca348`, 37 changed files.**
Offline CPU verification; no merge, production deployment, candidate installation or activation.

### FOR matumbo / Foundry — pull Foundry

**matumbo: pull Foundry.** Pull the latest verified Foundry source into an isolated review workspace using the existing source/import path. Preserve the current world and its backup. Review TriBrain draft PR #64 at the pinned commit below. Record the exact Foundry revision and report whether the pull succeeded. Do not merge main, activate candidates, or deploy production Foundry. This is a posted instruction; acknowledgment and execution have not been verified.

Existing coordination channel: [Foundry PR #35 conversation](https://github.com/carltheghost/matumbo-living-reality/pull/35).

### Measured results

| Measure | Crystal | Treasury |
| --- | --- | --- |
| Raw classification | **58/120 → 81/120** | **110/144 → 114/144** |
| Correct supported advice | 26/96 → 33/96 | 61/120 → 63/120 |
| Unsupported requests accepted | 3/24 → 3/24 | 0/24 → 0/24 |

Parts malformed packets rejected: **0/16 → 16/16**. Mini forged assignments rejected:
**0/8 → 8/8**. Valid controls accepted before and after. These are standalone/native
review and browser checks, not Qt app acceptance.

Benchmark: 320 steps, batch 16, seeds 11/29/47; 88 unique synthetic prompts repeated
across seeds. All 12 model hashes, NumPy scores and native prediction records
reproduced. 39 focused test methods passed; 12,288 synthetic selector checks passed.
No deployment latency or peak-memory winner is established.

### Verified audit coverage

- Candidate slots audited: **33**.
- Historical score summaries: **66**.
- Distinct task groups: **23**.
- Historical service outcomes / unique prompts: **699 / 233**.
- Baseline file bodies verified: **65 / 65**.
- Original training-input pins: **18 / 18**.
- Conversation excerpt references: **18**.
- Complete historical chats read: **0; total unknown**.
- Historical evidence files read in full: **2**.
- PR metadata records / tree entries: **57 / 1,475**.
- Focused test methods passed: **39**.
- Independent synthetic selector checks: **12,288**.
- Mini layouts checked: **30**.
- Reproduced model hashes / score sets: **12 / 12**.

The supplied project source list had zero files. Instructions UI and Default-memory
mode were unverified. Historical excerpt references are not complete transcripts.
The world/computer connection was offline at the original review. No private chat
text or model weights are published here.

### Remaining blockers

- Original GPU checkpoint and weight bytes were unavailable for verification.
- Windows/Qt candidate import, restart, fallback and the real app path remain unverified. The native Mini adapter is offline review only.
- The model selector is not automatically invoked by the app; deployment p95 latency and peak memory remain unmeasured.
- Crystal still falsely accepts the same one of eight unsupported prompts in each seed. Treasury seed 47 declines from 39/48 to 38/48 raw correct.
- The original 33-slot installer plan cannot approve the changed Crystal/Treasury corpus without a separately reviewed corpus binding.
- Complete project-chat coverage and the Default-memory setting remain unverified; the connected world/computer was offline at the original review.

### Demo publication state

Existing demo: https://carltheghost.github.io/matumbo-living-reality-demo/

This update is published for review on a separate draft branch. The existing
`.github/workflows/deploy-pages.yml` deploy job requires `refs/heads/main`, so this
status is **not yet published to the Pages URL**. Main and the workflow are unchanged.
The prepared [status page](tribrain-status.html) and
[machine-readable record](public/status/tribrain-2026-12-14.json) are included by the
existing static-bundle rules when a later authorized publication occurs.

[Benchmark evidence](https://github.com/carltheghost/matumbo-living-reality/blob/928aaf058499473e34f9439744756e91868ca348/docs/evidence/task1-2026-12-14/benchmark.json) ·
[Verification](https://github.com/carltheghost/matumbo-living-reality/blob/928aaf058499473e34f9439744756e91868ca348/docs/evidence/task1-2026-12-14/verification.json) ·
[Coverage](https://github.com/carltheghost/matumbo-living-reality/blob/928aaf058499473e34f9439744756e91868ca348/docs/evidence/task1-2026-12-14/context-coverage.json) ·
[Reproduction](https://github.com/carltheghost/matumbo-living-reality/blob/928aaf058499473e34f9439744756e91868ca348/docs/evidence/task1-2026-12-14/reproduction.json)

---

## Historical demo status — retained, not reverified in this update

# Matumbo Living Reality Ω — STATUS

## What it is

Matumbo Living Reality Ω is a local interactive demo of the Living Reality vision.
It shows Reality Lens Ω everywhere: a way to explore the whole system by
zooming from big ideas down into individual details.

This is a working vision demo, not a public financial system.

## Current state

Branch: work/reality-lens-person
Build: f2c069a3 — ledger-core (+ 36 tests)

The demo has:
- 31 connected features
- 1031 out of 1031 tests passing
- 9 out of 9 release boundaries green

New since the last STATUS update: default landing is the clean
constellation world overview (Reality Lens — `resolveDefaultFeature` in
`src/core/default-landing.js`; the cube-field interior only appears on
deliberate entry), the far-zoom single-cube merge now waits for EXTREME
zoom-out (`LOD_FAR` 40 → 160, exported from
`src/render/reality-assembly-scene.js`; the merged cube is a clean empty
pulsing glass block — inner mini-cubes fade out across the merge),
assembly panels start closed (`assembly-clean` on open), and mobile
rendering perf fixes (secondary renderers cap pixelRatio to 1 + no MSAA
on ≤700px viewports, visibility-paused loops in `chess-arena.js`, and a
`document.hidden` skip in the main animation loop — `src/render/render-perf.js`).

New since the last STATUS update: TypeSafe judgment integration
(`src/ai/judgments.js`, `docs/AI_JUDGMENTS.md`) — deterministic local
intent routing for Bot Plaza (`createIntentRouter`) and readiness-ranked
display order for "Contracts for your review" (`rankProposalsForReview`);
default provider is the local deterministic heuristic, live Jev is never
active in the demo.

## What is live

The demo includes:
- Reality Lens Ω
- Floating Person Studio Profile (no floor, hologram rings, glass lens interface)
- Dedicated standard Chess room using recognizable chess pieces
- Luna Companion
- Wardrobe Atelier
- NFT Atelier
- Contract Atelier (fictional rehearsal credits only)
- Rooms
- PayCore simulation
- Ledger
- t402
- Academy
- Sports events
- Neural Mesh
- Picture Matter

In Avatar Chess:
- Pawn = foot soldier
- Knight = rider
- Bishop = herald
- Rook = tower guardian
- Queen and King = crowned monarchs

## Important boundaries

This is a local demo only.

There is:
- No wallet
- No blockchain connection
- No custody of assets
- No mainnet
- No real money

These boundaries are permanent.

## How to run

Open a terminal inside the project folder.

Run:

python -m http.server 8080

Then open:

http://localhost:8080

Other doors:
- NFT Atelier: http://localhost:8282
- Person Studio: http://localhost:8383
- Luna Companion: http://localhost:8484
- Contract Atelier: http://localhost:8585

## Mission

The goal is to make the Living Reality vision understandable,
playable, and testable through a safe local experience.
