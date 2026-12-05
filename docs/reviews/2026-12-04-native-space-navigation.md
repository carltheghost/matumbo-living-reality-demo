# PR #70 — native group routes and presentation ownership

Reviewed source: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`. Candidate base: `d85cd1aa`. This closes concrete gaps found during the complete source disposition audit; it keeps the current Assembly, Person Studio, navigator, feature consoles and Three.js scene.

## Behavior and mapping

| Original #70 behavior | Current implementation |
| --- | --- |
| Shareable `?feature=reality-lens&space=agents` and the other five spaces | `reality-lens-navigation.js` validates the six current groups, rejects duplicate/mixed owner routes, restores the existing Assembly group and delegates browser history to the mounted navigator. `openSpace` wraps the existing `exploreGroup`; it does not create another scene or move timeline records. |
| Space selection, Home and Back/Forward | Selecting a group closes the previous feature through its real owner before applying the native group filter. Repeated selection does not add a duplicate history entry. Restoring an address never pushes history or calls a provider. Ordinary feature history remains handled by the existing City journey adapter. |
| Historical `frameRealitySpace` / `reality-space-frame.test.mjs` | `frameNativeRealityGroup` uses the actual current Three geometry bounds, registered feature positions and measured chrome. It preserves the camera direction and controls' bounds. No historical alternate Home arrangement or private feature positions are introduced. |
| Clear stale feature route parameters | New selections clear `panel`, `person`, `node`, `draft`, `localDraft`, `draftSource`, `contract`, `record`, `graph`, `journey`, `live`, `city` and `space`, including duplicate values. Deployment/build context remains. Object, handoff and Creator workflow navigation use the same boundary. |
| Provider-free restored navigation | Sports `popstate` preserves source/record context with refresh disabled. The later generic Gateway URL replay now opens without a public read. The explicitly requested `panel=live-status&live=all` route continues to refresh its existing providers. |
| Person owns its editor view | The Person handoff closes Assembly before opening the existing Person Studio. Cold Person URL setup does not reactivate Assembly over that renderer. Other features retain their native Assembly surfaces; Home does not mount a synthetic feature document. |
| Outer floor does not cut through Assembly objects | `assembly-environment-visibility.js` owns only the existing legacy floor grid and horizon-ring visibility while Assembly is active. It records/restores each original visibility value, handles repeated activation and reasserts ownership after old feature restoration. Interior geometry, scene membership, materials and current native bodies remain untouched. |

## Verification

- Full Node suite: **3,315/3,315 passed**, 113 suites, no skips, cancellations or failures.
- The focused navigation, current owner, real Three geometry, profile, tracking and route suite passed **84/84** before the final explicit-route assertions; the final full run includes those additions.
- Four production callback regressions fail on the exact original candidate base and pass after the repair: sports Back/Forward refresh, Assembly group routing, generic Gateway URL refresh, and competing Person/Assembly ownership.
- Tests execute the actual production routing callbacks and native group callback, and use current Three geometry to verify conservative framing on portrait phone, landscape phone and desktop dimensions. They preserve root/material/geometry references, locked neighboring positions and timeline history.
- The former source assertion requiring every direct feature route to reopen Assembly was updated to preserve the existing Person renderer; executed bootstrap cases verify both Person and ordinary feature routes. The Gateway assertion now checks generic navigation is quiet and its explicit public route remains enabled.
- `git diff --check` and source syntax checks passed. Evidence is in `evidence/missions/pr70-navigation/` in the review workspace.

Browser rendering, actual device input and the final composed source remain CI requirements. These tests do not claim a physical-device or live-deployment pass.
