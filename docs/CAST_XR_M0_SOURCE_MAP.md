# Cast + XR M0 source map

Audit base: `553163f62f09c1750b24da94bb35526958cf4712` (demo main, as supplied and verified for this wave).

## Findings

### Screenshot's WORLD PROJECTION / Lens card

**Exact source not located in this repository at the audit base.** Searches for the screenshot's distinguishing strings — `WORLD PROJECTION`, `Project in this window`, `First Agency mission`, and `No casting, projector hardware or XR` — did not identify the card markup or its three action handlers.

The repository does contain two similarly named but distinct surfaces in `index.html`:

- `#device-projection-console` — device projection inspection console.
- `#world-events-projection` — World Events projection card.

Neither has been established as the screenshot's Lens card. Do not edit either as a substitute. The exact panel source and hosting application remain **unverified / outside this repository unless further evidence locates them**.

### Production bootstrap and call graph

- `index.html` is the document shell; line 4001 loads `./src/main.js?v=20260924-aspectus1` as a module. Lines 4002–4004 separately load the universal Reality bridge, Reality Command Deck, and mobile chrome.
- `src/main.js` imports `createImmersiveSession` from `src/render/immersive-session.js` (line 8).
- `src/main.js` instantiates it against the canonical `THREE` renderer, `scene`, `camera`, `controls`, and `raycastTargets` at line 9001.
- The callback routes XR selection into the existing Reality Assembly, Person Studio, Block World, Sports and Rooms owners.
- `src/main.js` connects the `person-studio:enter-vr` event to `immersiveSession.start('immersive-vr')` after Reality Assembly is mounted (line 9239).
- `src/main.js` creates the canonical Reality Assembly with the same renderer, scene, camera, controls and raycast targets (around line 9207).
- `src/render/reality-assembly.js` owns the existing Lens camera/orbit and object-manipulation interactions. It is not the source of the screenshot's HTML card.

**Correction to earlier debate wording:** the immersive controller is not merely imported or test-only. A production instantiation and a VR start event listener are present. This does not prove physical headset acceptance, that the event is reachable from the current UI, or that a live headset session succeeds. Those remain runtime/device acceptance questions.

### Existing projection and phone route

- `src/render/device-projection.js`: local device-profile inspection UI; its default boundary explicitly says external sync and XR sessions are not established.
- `src/projections/device-projection.js`: device presentation metadata.
- `src/render/projection-session.js`: local, read-only composition of canonical projection facets; not a remote Cast session.
- `services/vivo/web/phone/projection.mjs`: Android bridge invocation of `phone.projection`, or browser `PresentationRequest` fallback. This does not implement a Cast SDK sender, a Web Receiver, or canonical world-state synchronization.

## Evidence inventory

| Question | Finding | Evidence |
|---|---|---|
| Exact screenshot card file | Not located | Exact-string repository searches; `index.html` contains different projection surfaces |
| Hosting application for screenshot | Not verified | Requires hosted application/source evidence from M0 collaborators |
| Main production bootstrap | `src/main.js` | `index.html` application entry and main imports |
| Canonical scene owner | `src/main.js` + `src/render/reality-assembly.js` | shared THREE renderer/scene/camera/controls |
| XR production instantiation | Present | `src/main.js:9001` |
| XR VR activation event | Present | `src/main.js` `person-studio:enter-vr` listener |
| XR physical-device success | Not verified | No physical Quest acceptance evidence in this audit |
| Existing phone projection route | Android bridge / Presentation API | `services/vivo/web/phone/projection.mjs` |
| Real Cast sender + receiver + world sync | Not found | No verified end-to-end implementation |

## Consolidation framework for the other M0 reports

Elias is the accountable consolidator. Each collaborator's evidence should be appended with:

1. Exact repository, branch and full commit SHA, or exact hosted URL and observed deployment identifier.
2. Exact file path, symbol, DOM id or hosted route.
3. Production entry point and caller.
4. Call graph from UI action to capability/session to renderer.
5. Evidence type: source inspected, runtime observed, test passed, or physical-device tested.
6. Explicit negative findings and unresolved links.
7. Screenshot-to-source mapping, including the three action labels and the Browser-only limitation source.

Do not treat a similarly named component, a unit test, a browser mirror, or a capability metadata record as proof of a working external endpoint.
