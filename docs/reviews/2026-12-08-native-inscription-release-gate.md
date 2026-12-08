# Native inscription and mobile release gate — 2026-12-08

Base: 108541b29a97601d9ba40fdc24deb90d1e0ec23e. Candidate source branch: repair/native-inscription-phone-gate. Not a release.

## Implemented candidate
- Original Lens mesh material receives public name/symbol ink; no sprite, new raycast target, or replacement body. The existing round Token face uses rim lettering and its own raised emblem; reverse ink is on the original body. Existing private readers and grants are unchanged.
- Accessible controls are exact projected anchors, not displaced visible captions. Feature pointer input remains on native raycasts; catalog is the keyboard fallback when an anchor is occluded.
- Pass 1: body contrast, public name material, original silhouette. Pass 2: circular lettering, complete names, original material hook, live-reader ink suppression, no interception of direct feature pointer input.
- Old side-label helper remains exported for compatibility but is not used by the candidate projection loop.

## Verified scope and limits
Eight isolated helper assertions ran against the fetched candidate source: canonical token name, complete public name, geometry bounds, prior material hook/reverse mode, reading visibility uniform, exact anchor, occlusion refusal, viewport clipping. Three JavaScript syntax checks passed after module imports/exports were removed and import.meta.url was substituted for parsing. No GPU shader compilation, rendered image, full repository test suite, or physical phone validation was performed. The regression tests have been added to the branch, not reported as a Node suite pass.

## Release blockers and next owner steps
1. Run the actual repository suite and browser with the existing Three renderer. Check all geometry types, Token front/reverse/interior, readable names at 390x844 and desktop, keyboard focus, touch/pinch, reduced motion, disposal on shape changes, neighboring and pinned objects. Confirm no protected content enters public ink. Complete existing Object Crew integration using the original artifacts and canonical action owners, not specimen-local IDs.
2. Inspect duplicate display names by canonical ID; do not delete or combine distinct objects by label alone. Confirm authorized Living Contract reverse/interior reading surfaces and one-level return using actual controller.
3. The Android repo's current MainActivity explicitly distinguishes bundled local runtime from the browser/Site origin; installed APK and hosted app are different release surfaces. Inspect the original hosted Agent accounts implementation, reconcile account sessions without copying credentials, and implement a genuinely local phone checkpoint execution route. Test airplane mode after authorized installation, actual typed results, account isolation, and persisted checkpoint import. A connected computer heartbeat is not proof of phone inference.
4. Establish one canonical Living Lens release identity for hosted entry, web assets and compatible Android update. Keep Foundry inaccessible to public visitors through actual route/access controls; never expose private model or memory material. Preserve local data and matching APK signing certificate; do not require uninstall. Compare actual live build revision across every public link and updated app before declaring rollout.
5. Merge/publish only the exact tested commit to the existing deployment, then verify the changed live route and the physical phone. No new host or substitute app.

No merge or publish performed in this checkpoint. Source access and repository write were verified; hosted editor/publisher and physical device validation were not available.
