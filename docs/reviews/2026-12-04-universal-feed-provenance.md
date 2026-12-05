# Universal feed provenance and browser error review

Base: `2272c3f4a6f0ac70903555317e24d59ee6038e3c`.

## Review finding and repair

The actual PAYCORE, T402 and Live Gateway console snapshots publish
`simulation: true` and `localOnly: true`. The universal feed adapter previously
discarded both boundaries, defaulted their status to `live`, and added the
unqualified provenance marker `real-data`. The same loss affected their
selected records.

The existing adapter now carries the boundaries into canonical event status,
scalar event metrics, and provenance. Simulation takes precedence over local
status, and a selected record cannot remove a boundary imposed by its owner.
The owner's original operational status remains available as `sourceStatus`.
Missing status defaults to `observed`. Explicit `truthClaim: false` and
`executable: false` remain false. No authority or owner mutation is introduced.

The adapter keeps existing entity keys, read-only owner APIs, canonical 3.1
objects, artifact materialization, all 18 geometry families, and the current
default route. Historical `:live` identity suffixes and diagnostic feed-count
field names remain stable; they no longer create visible live-data claims.

External price observations require an explicit `externalSource: true` and a
provider identifier on that record. The adapter retains the attributed price,
currency, provider, reported observation time and retrieval time. Provider
attribution is not inherited by unrelated manual records. An owner containing
a price does not itself become a provider. Endpoint provenance strips query
strings and fragments and excludes URLs containing credentials. Missing
provider observation time stays missing, even when retrieval time is present.
The adapter does not turn price, completeness, uncertainty, or availability
into confidence, forecasts, verified evidence, or live freshness.

## Browser proof

`browser-universal-reality-live.mjs` now records console text together with
`ConsoleMessage.location()`. Every unexpected console error fails the proof,
including shader compilation, WebGL operations, textures, geometry, Original
Seal registration and other application errors. Required screenshots and the
existing pre-assertion state artifact are preserved. Startup failures also
write their observed state before throwing.

The sole exception is a network-shaped failure at an explicitly listed,
external HTTPS public-data endpoint. The helper lists the current Kalshi,
Polymarket, ESPN, CoinGecko, Wikimedia metadata, world-event and protocol TVL
data endpoints by exact hostname and bounded path. It excludes images,
textures, scripts, local bridges, unknown APIs and similarly named hosts.
Chromium's document-scoped CORS diagnostic additionally requires the current
document URL, matching origin, the exact known endpoint, and the matching
observed failed request. A provider error logged by an application module does
not receive this exception. Expected provider failures remain in the evidence.

The previous request-failure regex, which could ignore a missing local file
merely because its URL contained `provider`, `google`, or `api.`, is removed.
Browser proof artifacts now use console entries with `{text, location}` and
separately preserve `providerFailures` plus the console review classification.
The existing public bundle build step is unchanged.

## Validation

- 36 focused tests pass, including real PAYCORE/T402/Gateway owners and their
  selected records through the canonical entity boundary, a real CoinGecko
  normalizer with an injected response, owner nonmutation, provider attribution,
  missing observation time, credential exclusion, and console classifications.
- Full Node suite: **3,330 passed, 113 suites, zero failures or skips**.
- JavaScript syntax and `git diff --check` pass.
- No external provider call or spending was performed.
- Browser execution remains a native CI gate; no local Chromium execution is
  claimed. The workflow now triggers for the policy helper and its regressions.

Session evidence is saved under `evidence/universal-provenance-focused.log` and
`evidence/universal-provenance-full-node.log` in the shared review workspace.

Next integration step: merge the isolated commit, run exact-head native browser
CI, and inspect both desktop and phone state artifacts. Cache-version advice
is a separate review; this change does not rewrite canonical state imports.
