# Independent audit of all 70 initially open PRs

## Fixed source and result

The initial inventory contains **70 PRs**: 29 legacy, 20 mission and 21 current-wave reviews. All **70 original immutable heads match their independent review snapshots**. No initial PR is unmapped. The audited remote union is `5eb8ad6522d4cd28cb1b9720a4f2133dd5d76180`, tree `1deefba89155bc7a2524b553449fdca41238c930`; initial main was `2f5c12a03283e0b88e1e9b2d1c642b7b99f990cf`. Later local #70 compositions are not silently substituted for this fixed remote proof.

The union contains **61 original heads by ancestry**. The nine non-ancestors are **#42, #70, #71, #85, #119, #121, #123, #125 and #159**. Each has an explicit adaptation, policy supersession or ongoing-lane disposition below. Ancestry alone was not treated as proof of retained behavior: changed/missing paths, relocated APIs, replaced tests and prior repairs were cross-checked. No new omitted production capability was identified **outside the active #70 integration lanes**.

Across the original review-time merge bases there are **1,356 changed-path occurrences and 930 distinct paths**. #70 has **517** paths and #71 has **12**, matching both the exact source heads and comparison bases in their earlier inventory. Seven original paths outside #70 are absent under their former names: four test files for #53/#62, the #159 alternate document/test and #71’s old mounting file. All seven have concrete mappings below. A supplemental scan flagged 31 changed-file locations whose newly introduced named declarations no longer appear under the same file; all have documented current-owner, relocation or internal-helper replacements in the JSON.

## Corrections to earlier reports

This report **supersedes the disposition prose only** for five rows of `evidence/missions/review-summary.json`. Its titles and original heads were correct, but these five descriptions referred to the preceding feature. The actual source additions and current modules establish the correct mapping:

| PR | Correct retained feature | Current module |
| --- | --- | --- |
| 163 | Mission plan compiler and reviewed batch creation | `mission-planner.mjs` |
| 166 | Blocker diagnosis and reviewed recovery | `mission-recovery.mjs` |
| 168 | Collective experience and evidence-based specialization | `mission-experience.mjs` |
| 170 | Scoped constructed-memory recall | `mission-recall.mjs` |
| 172 | Multi-hop associative reasoning | `mission-associations.mjs` |

All five modules are under `services/vivo/web/phone/`, and all five original heads are ancestors of the fixed union. This is a reporting error, not missing code.

The old #42 PR body’s unfinished-gamification wording is historical: the canonical facade/boot/gamification replacement is already reviewed. The #62 gap report correctly stated non-ancestry at its old baseline; at the fixed union the original #53/#59/#62/#65 heads are now ancestors in addition to the reviewed ports. Earlier #70 “partial” tables describe their original checkpoint and do not prove later work either complete or omitted. Control Tower’s final #70 path inventory and exact composed-head checks remain authoritative.

## Missing original filenames and retained behavior

| PR / original path | Current replacement and decision |
| --- | --- |
| #53 — `tests/spatial-window-cube-polish.test.mjs` | Bounds/size/depth/arrangement; mounted close/reopen, z-order, touch cancellation, late discovery, current ownership, neighbor/pinned preservation and reduced motion. MAX constants still apply as 1200/900 caps with stricter viewport limits. Old central-cube glow topology and exact historical z-index literals are not the current native geometry contract. Evidence: `tests/centered-surfaces.test.mjs`, `tests/centered-surfaces-universal-layout.test.mjs`, `tests/browser_spatial_windows.py`. |
| #62 — `tests/living-surface-integration.test.mjs` | Mixed shapes, fixed pinned coordinates, real Three.js geometry, physical size, reading focus and current native facets. Historical expectation of a tangent panel outside an uncut cylinder is replaced by the actual machined facet. Evidence: `tests/living-surface-layout-engine.test.mjs`, `tests/living-surface-profiles.test.mjs`, `tests/living-surface-profile-scene.test.mjs`, `tests/browser-living-surfaces.mjs`. |
| #62 — `tests/living-surface-wrapper-integration.test.mjs` | All-form reading/focus, oblique camera registration, custom convex/curved profiles, measured phone chrome, drag-preview/commit parity and unchanged neighbor ownership. Compact native curved faces and current full wave envelope replace the old separate near-full wrapper geometry. Evidence: `tests/living-surface-rig.test.mjs`, `tests/living-surface-profiles.test.mjs`, `tests/living-surface-profile-scene.test.mjs`. |
| #62 — `tests/static-feature-routes.test.mjs` | Extracted helper covers only Web + AI and YouTube fallback, volatile storage and absence of authority handles, unrelated routes and failed-panel preservation. Main catches the renderer exception and invokes the helper; original VM/source-slicing fixture is obsolete. Evidence: `src/render/static-feature-fallback.js`, `tests/static-feature-fallback.test.mjs`, `src/main.js`. |
| #71 — `src/render/ourplace-economy.js` | The #71 delta mounts Studio and GLB inspector in the existing NFT owner, with close/reopen disposal, private-view cleanup, current owner changes and canceled pending inspection. #70 economics are tracked separately and are not required to import its old duplicate owner just for #71. Evidence: `src/render/creator-studio-tools.js`, `src/main.js`, `tests/creator-studio-tools.test.mjs`. |
| #159 — `services/vivo/web/phone/TASK-COLLABORATION.md` | Canonical v2 journal/DAG replaces the alternative v1 collaboration format. Archive is not completion; prerequisites require explicit owner completion plus confirmed native receipts. Evidence: `services/vivo/web/phone/TASK-CONTINUITY.md`, `services/vivo/web/phone/mission-graph.mjs`. |
| #159 — `services/vivo/web/phone/tests/task-collaboration.test.mjs` | Reservations, concurrent object fences, immutable dependency inputs, scope/reload, uncertain/conflicting receipts and explicit completion remain tested. The added privacy test verifies eight private titles before/after reload, retains allowed receipt/task IDs and preserves owner journal title access. Evidence: `services/vivo/web/phone/tests/task-continuity.test.mjs`, `services/vivo/web/phone/tests/mission-graph.test.mjs`. |

## All original PR dispositions

“Yes” in the ancestry column means the exact original source head is an ancestor of the fixed union. It does not claim that the old branch passed CI or that every old implementation choice was kept. Full 40-character source heads, original bases, path counts and evidence pointers are in the companion JSON.

| PR | Original head | In ancestry | Retained behavior / disposition |
| --- | --- | --- | --- |
| #42 | `a9b4f491823e` | No | Superseded by the canonical facade, full-engine validated boot and completed gamification. The historical body still calling gamification unfinished is not the current state. |
| #53 | `647d73aa38f2` | Yes | Spatial resize, arrangement, depth, close/reopen and tab ownership ported and repaired. Existing native object attachment fences and neighboring/pinned windows remain active; retired central-cube decoration was not restored. |
| #59 | `c61c79789d48` | Yes | 4D rules/session retained and repaired; controls use the current ChessArena, renderer, canvas and animation loop. Old standalone renderer/character construction is replaced by the existing arena owner. |
| #62 | `84797ad29b9e` | Yes | Custom profiles, geometry, phone focus, drag/collision parity and renderer-failure routes ported onto the current native surface owner. Three obsolete test filenames have explicit replacements below. |
| #65 | `a2c016db28ba` | Yes | Bounded read-only owner feeds and exact-build browser proof integrated. Later fixes retain the real saved contract/automation owner and canonical projection rather than substituting labels. |
| #69 | `dbd93e05f0bd` | Yes | Original YouTube search failover diff is byte-identical in the union. |
| #70 | `706e6b5d1280` | No | Active final port/reconciliation lanes. The fixed remote union contains the first bounded checkpoint only; subsequent economic, surface, provider, tracking and owner-binding commits require the separate final source-path inventory and exact-head CI. |
| #71 | `975021c6d70c` | No | Unique source Studio, cited plans, private source handling and GLB inspection are ported into the current NFT owner. The old ourplace-economy mounting delta is represented by creator-studio-tools, not an omitted capability. |
| #85 | `3659cff4bb79` | No | Content already integrated: a fresh merge-tree of this original head with the fixed union returns exactly the union tree and changes zero bytes. |
| #87 | `0dfd96081ad4` | Yes | Original phone engine, Android shell and physical-device harness head is already in union ancestry. Its old stacked base did not mean the work was missing from main. |
| #118 | `7f71a94baad1` | Yes | Contract review and local marketplace listing integration retained, with #126 and later persistence/error corrections. |
| #119 | `7ce5019bc4f2` | No | Superseded by expanded overview/accounting: immutable graph survives; current source fixes system credits and filled-order obligations and adds exact supply/escrow reporting. |
| #121 | `dae27dcb8819` | No | Exact BigInt units and canonical codec retained under accepted 40T policy. Historical 42T maximum is deliberately rejected, not an unmerged supply feature. |
| #123 | `36a07590dae8` | No | Replaced by #124 exact decimal subunits, mandatory operation IDs and bounded house pools, plus #126 failure fixes and later phone persistence. No floating-point/optional-id accounting is reintroduced. |
| #124 | `2be47f9db0bb` | Yes | Exact bounded house-pool accounting is integrated and remains the accounting authority. |
| #125 | `817f8e74e50c` | No | Reserve/commit/release engine and staging tools are byte-identical to the source head. Current overview/policy and generated phone copies include later fixes under 40T. |
| #126 | `5b57c5937b76` | Yes | Contract/market selection ordering, failed saves and storage denial corrections are integrated with the original listing behavior. |
| #131 | `583a70503654` | Yes | TUMBO-SIM coin identity and interaction are retained in the existing renderer and native Asset Token owner. |
| #137 | `175ba7c6167e` | Yes | Versioned Field Lab assembly retains current runtime files and source provenance. Output/source overlap, existing outputs, symlinks and private material are explicitly guarded. |
| #139 | `e3873f342b39` | Yes | Native memory/neural/contract inspection ports, documentation and native tests retained; later #150 detach lifecycle is preserved. |
| #140 | `afc8d2744e0c` | Yes | Causal cooperation experiment, ablation evidence and real-neural tests are integrated as a labeled local experiment. |
| #141 | `a0163a267acf` | Yes | Provider-first multi-account sign-in, memory and social controls are retained through the mission stack. |
| #142 | `42dacc62c9e5` | Yes | Current Field Lab entry/navigation and cache handoff retained. Shared CI/browser observation repairs are later descendant changes. |
| #143 | `018a5457fad6` | Yes | Original-app Android shell, bundle and navigation guards retained. Repaired emulator observation reads the published snapshot and durable checkpoint; window/tap evidence is in the remote union. |
| #144 | `40cb886b1188` | Yes | Living encounters, decaying sensory response and retained history remain integrated with cache entries and scoped storage. |
| #145 | `570b7a150ba4` | Yes | IBM memory-selection trial script is byte-identical to the reviewed source. No new cloud or hardware execution is claimed by this audit. |
| #149 | `887de8ff6d5c` | Yes | Session-scoped native-port availability enforcement retained; documentation/native tests restored alongside #150 lifecycle refinements. |
| #150 | `15d8fd61352b` | Yes | Constructive-memory agent integration is retained; detach prevents stale native session availability. |
| #151 | `c384d1b77229` | Yes | Owner-attached task continuity, persistence, session fencing and native receipt evidence retained through #191. |
| #155 | `aa232e8e4f91` | Yes | Continuity release gates and stale-response fixes retained through the terminal stack; newer exact-head checks are required for the composed build. |
| #157 | `7fa94081fbf1` | Yes | Coordinated handoff and object reservations retained, including corrected missing-session browser expectations. |
| #158 | `902ff9bf9af3` | Yes | Shared mission dependencies and explicit receipt-backed owner completion retained in canonical v2 graph. |
| #159 | `37b22b8c685c` | No | Alternative journal model superseded by canonical v2 graph; unique prerequisite-title privacy restored with before/after-reload regression. Receipt evidence, reservations and explicit completion remain fenced. |
| #160 | `33d0dbe1198b` | Yes | Owner-reviewed recommendations and assignment are retained without implicit attachment or execution. |
| #163 | `f1bc3b4aa330` | Yes | Mission plan compiler and reviewed atomic batch creation retained. This corrects the older summary's mislabel as orchestration. |
| #166 | `61e8af7ca090` | Yes | Blocker diagnosis and reviewed recovery retained. This corrects the older summary's mislabel as the planner. |
| #168 | `667b76d5a99f` | Yes | Collective mission experience and evidence-based specialization retained. This corrects the older summary's mislabel as recovery. |
| #170 | `a9470c4d97e5` | Yes | Scoped constructed-memory mission recall retained. This corrects the older summary's mislabel as experience. |
| #172 | `bf0316249966` | Yes | Multi-hop associative mission reasoning retained. This corrects the older summary's mislabel as recall. |
| #175 | `17bc81962615` | Yes | Predictive mission reasoning retained; later deterministic moving-world browser fixture correction preserved. |
| #177 | `f59f8d78f773` | Yes | Alternative assignment scenario comparison retained without execution, completion or grant changes. |
| #179 | `d4508ee4659a` | Yes | Multi-stage strategy comparison and deterministic forecast/recovery browser fixture retained. |
| #182 | `d1a5c56320ed` | Yes | Metacognitive strategy critic and bounded exact improvement retained. |
| #184 | `d2fbdb26c2d4` | Yes | Preregistered prospective mission hypotheses and actual later observation checks retained. |
| #186 | `b06dbf2e9f9e` | Yes | Prospective adaptive forecasting policy comparisons retained with contrary evidence and grant scope. |
| #187 | `4a85ae9c9914` | Yes | Bounded explicit-scenario robustness solver and independent client receipt verification retained through #190. |
| #188 | `7853a2b66b94` | Yes | Native read-only GitHub repository connector and explicit host grants retained. |
| #190 | `eff6e5237f9e` | Yes | Verified observation-cost conditional mission policies retained; all seven original changed blobs are identical in the union. |
| #191 | `41064adcf90f` | Yes | Reviewed development proposals and controlled branch creation retained in the terminal mission stack. Cache conflicts and privacy repair are descendant fixes. |
| #199 | `29bb0fe74c99` | Yes | Verified settlement receipt authority, tamper/replay rejection and claim guards integrated; all six changed blobs are identical. |
| #202 | `99af50a4f39d` | Yes | XR/bootstrap/M2C source-map document retained and updated as integration progressed; the source PR is a documentation-only delta. |
| #203 | `32880cbba37f` | Yes | Cast/QR transport fixtures and receiver retained; malformed JavaScript/test syntax and missing crypto fixture repaired. |
| #204 | `13f6e59caca4` | Yes | Independent relay/Cast path retained; reentrant owner-proof acknowledgment and base64url parsing corrected. |
| #205 | `d23b52f147c9` | Yes | Canonical placement, isolated movement sessions and camera restoration retained in the converged ObjectSpace owner. |
| #206 | `781e06eea170` | Yes | General endpoint SessionContract v1 authentication, replay, expiry and revocation retained; corrected async/one-use challenge fixtures. |
| #207 | `8ac93526a921` | Yes | Production VR-first entry, shared renderer and cancellation fences retained alongside #222 presentation. |
| #208 | `e07923d159b8` | Yes | Concrete Three.js interior camera navigation retained in object-interior-camera.js and reexported through the original module. |
| #209 | `c901d4880873` | Yes | Manifest navigation/content and manifest Seal viewer retained alongside canonical variants through explicit dispatch/reexports. |
| #210 | `6738d934d498` | Yes | Inside-navigation math and Assembly entry/exit restoration retained in the existing owner. |
| #211 | `ab84ae924955` | Yes | Original Seal ownership/domain, source-bound regions and secure default new identities retained. Explicit canonical identity supports stable world reconstruction. |
| #212 | `157a6b6aa19a` | Yes | Canonical six-lens interior projection and home-anchor checks retained in canonical-object-interior-content.js and reexported through the original path. |
| #215 | `efb69cb79315` | Yes | Typed resource/artifact and authenticated presentation behavior absorbed into #224, with syntax/import repairs and asynchronous host ordering. |
| #217 | `08ff81480ded` | Yes | Gate permissions, relationships, append-only history and home-anchor revisions reconciled with current transaction owner. |
| #218 | `6b5948d3c0eb` | Yes | Runtime/interface/equivalence documents retained; this original reviewed delta has four documentation files, not an unmerged independent runtime implementation. |
| #219 | `eb0ab09ec6bf` | Yes | Converged ObjectSpace foundation retained. Durable anchor API moved into maintained objectspace_routes.py while frozen app.py remains unchanged. |
| #220 | `5e4ece73c8a0` | Yes | Canonical anchored-scale Dmax and durable placement retained; caller/observed scale cannot inflate canonical tolerance. |
| #221 | `a40667d05810` | Yes | Runtime-alignment test intent retained and reconciled with #222 transactions, rather than preserving obsolete fixture assumptions. |
| #222 | `aff3c66fc39c` | Yes | Transactional gate ownership, resource rollback, history-after-commit ordering and XR presentation lifecycle retained. |
| #223 | `de4acacd849b` | Yes | Canonical Original Seal world/viewer retained. Its narrow local session protocol moved to original-seal-session-contract.js; general endpoint SessionContract is not overwritten. |
| #224 | `b7444dcc10bb` | Yes | Full-world TV/browser receiver, SHA-256 source content envelopes and authenticated presentation retained, with production bootstrap/finite geometry/navigation fixes. |

## Independent verification and limits

- Recomputed all 70 source merge bases, exact source-head matches, ancestry and changed-path/blob comparisons using the fixed Git objects. No GitHub refs, comments, PR states or remote branches were changed.
- Recomputed #85’s merge proof: `git merge-tree --write-tree 5eb8ad 3659cff4` returns `1deefba89155bc7a2524b553449fdca41238c930`, exactly the fixed union tree. It contributes zero changed bytes.
- The relevant #119/#121/#123/#125 accounting, overview, workbench and asset-staging files have no changes between the earlier closure-proof commit `e7b3c268` and the fixed union. #125’s reserve/commit/release engine, snapshot graph, renderer overview and both asset-staging scripts remain byte-identical to its original source. The accepted exact 40T policy remains in force.
- Read the current replacement tests and native owner paths for all seven missing filenames, including real Three.js geometry/profile ownership, current window lifecycle, fallback privacy, explicit mission completion and prerequisite-title privacy. The #159 privacy test preserves receipt/task IDs and owner-only titles across reload while withholding those titles from the delegated view.
- No tests were deleted or production files changed by this supplemental audit. Existing test outcomes belong to their recorded candidates; this report does not convert them into new final-build or browser results.

### Remaining #70 release boundary

The fixed remote checkpoint intentionally precedes the final #70 economic/Creator/Token, Rooms/MyGPT/provider, tracking, surface and owner-binding composition. Those active lanes and the final 517-path disposition inventory remain separate work. The mission reviewer also identified a specific policy reconciliation: historical `tests/contract-scan-network-boundary.test.mjs` expects manual-only public scans, while the fixed remote scanner still has automatic triggers. Control Tower reports the manual boundary restored in local commit `4048af5c`; final exact-head verification remains pending. The historical torus, octahedron and triangular-prism forms were separately identified as active additive renderer work. None of these gaps is dismissed merely because an old test or path is absent.

### Subsequent main merge and manual closures

After this fixed-tree audit, Control Tower merged #224 at main `31b90619516ae9427ab1890a10b457bad26b7865`. Its Git tree is exactly the audited `1deefba89155bc7a2524b553449fdca41238c930`. All 70 ancestry checks were independently repeated against that main commit: the count remains 61. In particular, original #126 `5b57c5937b76` and #140 `afc8d2744e0c` are exact ancestors, as is the replacement #124 head. Control Tower reports closing #126/#140 with these ancestry receipts and #123 as replaced by #124; its native list then contained only #70 and #71. The reported 58/58 checks for #224 belong to Control Tower’s exact-head release evidence, not a new test run by this audit.

Final exact-head hosted CI, publication of that exact tested build, and verification at the existing live link remain Control Tower’s release work. This audit claims no browser, physical phone, Cast/TV, XR headset, external-provider or live deployment pass.

Reproduction inputs: `evidence/open-pr-inventory.json`, `evidence/legacy/metadata.json`, `evidence/legacy/checks-and-files.json`, `evidence/legacy/closure-proofs.json`, `evidence/missions/review-summary.json`, `evidence/missions/LEGACY-GAPS-REVIEW.md`, `evidence/live-wave/api-evidence.json`, and the versioned current-wave/#70/#71 reports. Read-only audit outputs are `evidence/legacy/final-pr-audit-raw.json` and `evidence/legacy/final-function-scan.json`; durable disposition and exception mappings are included in this companion JSON.
