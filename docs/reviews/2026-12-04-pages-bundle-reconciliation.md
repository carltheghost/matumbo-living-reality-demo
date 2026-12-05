# Pages bundle reconciliation — December 4, 2026

Main `31b90619516ae9427ab1890a10b457bad26b7865` has the verified PR #224 tree, but custom Pages run `47472148587` failed its pre-publication browser gate: the runtime reported `error` rather than `ready`. Artifact upload and deployment were skipped. The independent automatic Pages run served the main source tree; its missing `build.txt` is not evidence that the custom tested bundle was published.

The old inline copy step definitely omitted `mobile-chrome.js`, which `index.html` imports unconditionally. Rejection of that awaited import reaches the runtime failure handler. The old copy also omitted the current `assets` tree. The failure log did not preserve the underlying browser exception, so this is a confirmed packaging omission consistent with the observed failure, not a claim that no additional failure is possible.

The reviewed #70 portable builder already repairs both omissions while retaining the existing credential scan, private-server exclusions, neural-worker inference, public-bundle browser proof, Pages environment and post-deployment verification. At `497766f5daeb549a18365605acbaecb9c08513d7`, the supported builder produced 1,048 files; loopback HTTP returned the exact revision marker, source-identical `mobile-chrome.js`, and the current avatar asset.

The existing PR browser gate now builds and serves that same deployable bundle before running its desktop/phone universal and contract-handoff checks. It no longer proves only the source checkout. The portable manifest test explicitly requires the root browser module. Browser state, runtime errors and failed requests are written before assertions, so a future failure leaves useful evidence. All original assertions, screenshot requirements and action budgets remain.

Fresh exact-head CI and the final live Pages check remain required; local HTTP/build evidence is not a browser-rendering or deployment claim.
