# PR #70 — current surface and Creator owner integration

Source reviewed: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`, compared with its recorded base `9760fa7493e8a0e1f7864f08c86c2ae0a1181815`. Integration base: `471c97f25d389f9c03532a65712a076e7ad0c998`, plus the reviewed atomic timeline prerequisite from `e702d05ac6153f160faf78961310673c17356289`.

## Preserved current owners

The existing Reality Assembly remains the scene, renderer, camera, feature registry and native control owner. PR #70's alternate whole-body UV renderer is not installed over the current machined surface implementation. The reviewed behavior is retained through these current mechanisms:

| Historical implementation | Current behavior and evidence |
| --- | --- |
| `reality-surface-document.js` action registry and native editor proxy | The current `mountFeatureSurface` reparents the original element, retains its handlers/forms/focus, marks the attachment, and restores the element on close. Native controls receive their original browser input directly; credentials are not exported into a texture or public content feed. |
| `reality-surface-atlas.js` text pagination and action picking | The existing CSS3D reading skin scrolls its original semantic DOM and retains native keyboard, selection, file, media and canvas behavior. `keepFocusedReadingControl`, the measured reading band and `readingControlHit` preserve reachable controls. No canvas screenshot substitutes for an iframe or another live renderer. |
| `reality-surface-controller.js` mesh material replacement and proxy dispatch | The current one-owner live surface stays attached to its object. Its native Three body, optical composition, collision-aware timeline, inside-navigation and fallback remain active. Imported UV material replacement would overwrite current coin/curved-surface materials; the current implementation and tests are retained instead. |
| `reality-surface-geometry.js` older seven forms plus alternate Home solids | The completed integration adds prism, torus and octahedron to the current seven native forms. All ten share the existing geometry, reading facets, collision bounds, Creator validation and timeline owners. The torus keeps its actual opening. The later [native named forms report](2026-12-04-native-named-forms.md) supersedes this lane's earlier seven-form checkpoint. |
| `reality-home-surfaces.js` and `reality-lens-chrome.js` alternate Home renderer | Existing six semantic groups, current object names, feature directory, source/relationship disclosures and current Home navigation remain the owners. Camera/tracking additions use those same group nodes. Historical alternate arrangement/painter code is retained in the original branch for provenance, not mounted as a second Home. |
| `orbit-navigation.js` | Ported into an optional disclosure inside the existing movable View toolbar. It operates the same camera and target, supports mouse/touch/keyboard, preserves browser zoom and rejects a second touch taking over a drag. Close/dispose releases capture and listeners. Controls are at least 44 pixels. |
| `applyCreatorDesign` and scene appearance hooks | Reimplemented over the current timeline and existing materials, described below. |

These are explicit implementation choices to preserve the current native rendering and interaction contract, not a claim that the old and current rendering algorithms are byte-identical. Historical screenshots remain historical; they are not new acceptance evidence.

## Creator application

`applyCreatorDesign(descriptor)` validates the inert descriptor, resolves installed feature IDs and applies a bounded shape/layout batch through the existing timeline. Grid, focus and flow layouts use actual local timeline coordinates and the current profile-aware collision solver. Locked, anchored and pinned neighbors retain position and form. Unknown object IDs are returned as `uninstalledObjects`; workflow steps remain declarative and require separate user interaction.

Each reality/timeline retains its own baseline. Reset with `null` restores only fields still owned by the last design and preserves later manual edits. Accepted, normalized timeline coordinates are tracked, so ordinary coordinate rounding cannot masquerade as a manual edit. Invalid profiles, out-of-bounds coordinates, future/history state and invalid descriptors reject before a partial batch is recorded.

Palette changes reuse current per-object edge materials. The authored TUMBO-SIM palette changes only when its own ID is explicitly targeted. Reset preserves a later manual material choice. Density and navigation choices affect the existing UI; motion settings honor the user's existing reduced-motion preference. Applying a design does not execute a workflow, grant authority, create a feature, spend funds or replace an economic owner.

The native API returns `applied`, `descriptor`, `changedObjects`, `uninstalledObjects`, `preservedObjects`, `stepsRequireExplicitInteraction: true`, `simulation: true`, and `scope: local spatial presentation`. A `null` reset returns `descriptor: null`.

## Validation

- **2,685/2,685** full Node tests passed on this candidate, 104 suites, zero skips or failures.
- **19/19** focused adapter, native Three geometry, profile, timeline and keyboard/touch lifecycle checks passed.
- The regression suite verifies one native history frame, all-or-nothing rejection, unchanged pinned neighbors/open state, side-reality isolation, supported custom-profile restoration, later manual edits surviving reset, current Three object-root identity, material restoration and no implicit workflow execution.
- Browser rendering and the actual mounted Creator flow remain a fresh CI requirement. The local Chromium launcher exists without its binary, so no local browser or physical-device pass is claimed.

The test counts above describe this historical surface/Creator lane checkpoint. The [completed #70/#71 integration inventory](2026-12-04-reality-lens-70-71-integration.md) records the composed owner, camera, economic, persistence and named-form work. Exact-head CI and deployment receipts are recorded on PR #70.
