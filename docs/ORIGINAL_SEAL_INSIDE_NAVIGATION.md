# Original Seal — inside-object navigation

## Design verdict

The viewer must distinguish moving closer to an object from entering it. Orbit and zoom remain exterior camera operations. **Enter object** changes the view mode to an interior navigation context; **Next inside** descends into a child content node; **Previous inside** returns toward its parent; **Exit interior** returns to the exterior. This is the same object and world identity, not a duplicate interior scene.

The Original Seal presentation defaults to:
- **One original**
- **Original awaiting its first holder**
- holder: none
- award state: unawarded
- ownership claim: false

Seal/unseal buttons in this viewer are presentation states only. They do not mint, award, transfer, cryptographically seal a contract, or grant title.

## Modules

- `src/render/object-interior-navigation.js`: bounded, validated hierarchical object navigation state machine.
- `src/render/original-seal-viewer.js`: Original Seal presentation metadata and unawarded/sealed/unsealed view states.
- `src/render/object-interior-controls.js`: accessible controls mounted inside an existing Lens Stage control container.
- `src/presentation/interior-view-bridge.js`: forwards the same object-interior view to the local canonical renderer and whichever M3 Cast/QR presentation path is active.
- `tests/object-interior-navigation.test.mjs`: hierarchy, depth navigation, reverse, float, zoom, state presentation and teardown tests.

## UX

1. Exterior: rotate/orbit the coin, zoom toward its surface, float it, and flip between obverse/reverse.
2. Enter: transition through the coin face into its interior. The viewer reports the current interior label and navigation depth.
3. Inside: Next descends into the first child when one exists; Previous returns to the parent or cycles peer faces at the root. Repeated navigation is bounded by a validated acyclic manifest.
4. Reverse: Show reverse / Show obverse works in either view mode.
5. Float: Float / Stop floating works in either view mode.
6. Zoom: Zoom in/out is clamped to the configured safe range and preserves the interior node.
7. Exit: return to exterior without losing the selected object's identity. Reset returns to unawarded exterior presentation.

The initial Original Seal fixture manifest should be supplied by the canonical object record and describe its actual obverse, rim, inner ring, inscriptions, core and reverse. The sample test manifest is only a navigation fixture, not a claim about the final coin geometry or hidden contents.

A manifest may specify `entryNodeId` to enter an existing populated node in one
camera transition. If omitted, navigation retains the manifest root as its entry
point. Unknown or malformed entry IDs are rejected before camera effects. The
actual Frozen Relic builder uses `outer-ring`; its four sibling regions remain
reachable in both directions, and Exit or Reset followed by Enter returns there.

## TV/projector synchronization

The same viewer snapshot is applied locally by the canonical Lens Stage camera adapter. `createMirroredInteriorCameraAdapter` requires an explicit `toViewContextUpdate` mapper; it then forwards the mapped update through the active Cast sender or QR presenter. This avoids inventing a second wire schema or bypassing Eli's ViewContext. The TV follows the phone's interior node, zoom, reverse and float state. The receiver is still read-only.

## Integration boundary

This PR adds the reusable viewer state machine, controls, Original Seal presentation contract and presentation bridge. It does not yet attach them to the screenshot's unlocated WORLD PROJECTION panel or to a verified Original Seal mesh: the exact panel source remains unresolved, and no canonical Original Seal mesh/manifest was located in the inspected main tree. The M3 host must provide the actual coin object, interior manifest, camera adapter and ViewContext mapper. Until that hookup and browser/device test pass, this is a tested navigation foundation, not a completed live coin viewer.
