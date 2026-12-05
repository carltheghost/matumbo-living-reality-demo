# Lens: click, then scroll closer or farther

## Checkpoint and scope

Base: `f52b64b9ee295498da175681c7dc35d067731fec`, the verified PR #70 integration on top of `f234025daffdf9075ed58be0e00fe11453806267`. Continue the existing Reality Assembly, Three.js renderer, OrbitControls and native object timeline.

Owner request: clicking into the middle of the world and scrolling should move closer and farther, like the objects inside Lens.

The older AGENTS continuity paths are absent on this source head. The current PR #70 review receipts, including the native surface ownership and CI join reports, were read before this scoped edit. Work is isolated on `fix/lens-wheel-travel-2026-12-05`.

## Reproduced failures

1. In the default orbit interaction, a wheel event over a mutable object ran Assembly's capture-phase resize handler, changed its saved size and stopped propagation before OrbitControls could move the camera.
2. Native camera gestures did not clear a pending click-to-approach target. Assembly's next frame could continue interpolating toward the old target after wheel, drag or pinch input.

The new production-handler regression was run on the unchanged base before editing: **3 passed, 3 failed**. The first counterexample is an ordinary `deltaY=-80`, pixel-mode wheel over an unlocked object: camera distance does not decrease. Native gesture-start takeover also fails. The third red assertion identifies the missing takeover-listener lifecycle. Evidence: `evidence/lens-wheel-before.tap`.

## Change

- Normal wheel input returns from the resize handler before any edit raycast or timeline update, leaving navigation to the existing OrbitControls.
- Wheel resizing requires the existing Arrange mode. Reading surfaces retain normal content scrolling; their existing Shift-wheel resize path also requires Arrange.
- The existing controls' `start` event clears pending focus position/target and reading assistance only while Assembly is active. Teardown removes that listener.
- Input and size hints name the two different actions.

This does not add a renderer, camera, geometry, navigation overlay or persistent mode. It preserves the original object identities, neighboring open state, lock/history protection, resize math and camera limits.

## Verification and bounds

The focused suite passes **85/85 tests**, zero failures or skips. The six new regressions execute the actual production capture handler, the vendored OrbitControls with production damping, and the real timeline. DOM dispatch is adapted; this is not a rendered-browser or physical-phone result.

Cases include both wheel directions, pixel/line/page input, normal and reduced-motion focus updates, mouse drag, two-finger pinch, explicit Arrange resize, existing bounds, native content/inspector input, modifier exclusion, locked/anchored/past layouts, neighboring open objects, inactive ownership and listener removal. Independent read-only review found no blocking source issue.

```sh
node --test tests/reality-assembly-*.test.mjs tests/reality-lens-navigation.test.mjs tests/orbit-navigation.test.mjs tests/inside-navigation.test.mjs tests/living-surface-*.test.mjs
node --check src/render/reality-assembly.js
git diff --check
```

Evidence: `evidence/lens-wheel-after.tap`. Normal navigation now does zero edit raycasts and zero object timeline writes in the regression family. No browser frame-rate or numerical speedup is claimed. The application change is a mode guard and one input listener, keeping the original camera implementation.

Existing behavior retained: once Arrange is already at the size boundary and a further wheel event cannot change size, the handler can fall through to camera travel. This change does not redesign that boundary policy.

## Next acceptance step

Confirm the exact owner-intended live URL, apply the tested source through that existing site's release path, and refresh the normal module cache revisions during release. Exercise a real click followed immediately by wheel in both directions over the object and empty canvas; repeat with open reading content, neighboring/pinned objects, touch pinch, keyboard viewpoint controls and reduced motion. Verify the exact deployed build. No live browser, deployment or physical-phone pass is claimed by this checkpoint.

The selected ChatGPT tab could not be read because the browser host access policy denied it. No alternate route was used to access that blocked page. The repository work above uses the separate authorized source checkout.
