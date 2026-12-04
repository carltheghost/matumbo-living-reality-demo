# Seal / object interior navigation — verification packet

Date: 2026-12-04  
Base: `553163f62f09c1750b24da94bb35526958cf4712`  
Scope: bounded navigation primitive, edge-case tests and honest verification plan. This packet does not claim the Original Seal coin viewer was located or that the new primitive is wired into its production UI.

## Source evidence and limitations

The only image attachment available to this turn is the previously supplied phone screenshot showing the WORLD PROJECTION Lens panel. The six new screenshots described in the request (Devin /goal post, Codex complaint, Lyra story, Original Seal coin viewer) were not available as inspectable pixels in this turn. The exact coin viewer source path and its orbit/zoom/reverse/float control implementation therefore remain **not verified**.

Repository searches on main `553163f62f09c1750b24da94bb35526958cf4712` found:
- `src/render/reality-assembly.js`: canonical Reality Lens object selection, approach/travel UI, object feature routing.
- `src/render/reality-assembly-scene.js`: spatial tab geometry and object scene construction.
- `src/render/block-world.js`: nested content / inside-focused selection.
- `docs/BLOCK_WORLD_MIGRATION.md`: previous/next inside-content navigation for container content.
- `tests/reality-assembly-scene.test.mjs`: scene geometry, selection and teardown tests.

No matching `Original Seal`, `One original`, or coin-viewer source file was found by the repository search. Search absence is not proof that the viewer is hosted elsewhere; it means its source location is not verified in this repository search.

## Implemented in this branch

New `src/render/object-interior-navigation.js` exports `createObjectInteriorNavigation()`.

The primitive requires the caller to provide:
- the existing Three.js namespace and camera;
- existing controls;
- an object root and explicit interior root;
- a local-space THREE.Box3 representing the navigable volume.

It does not create a renderer, scene, object identity, coin geometry, or interior content. It hides only child surfaces explicitly marked `userData.interiorOccluder === true`, shows the supplied interior root, bounds direct camera movement to the volume with clearance, and restores prior camera position/orientation, controls target/enabled state, distance limits and visibility on exit/destroy.

New `tests/object-interior-navigation.test.mjs` covers:
1. enter exposes supplied interior and hides only designated occluders;
2. oversized movement is clamped inside clearance bounds;
3. exit restores camera orientation/position/target/control settings;
4. tiny or clearance-collapsed interiors reject;
5. repeated enter/exit and destroy are idempotent;
6. non-finite movement is rejected without poisoning camera state.

**Integration boundary:** this primitive is not yet connected to the exact Original Seal viewer or Reality Assembly inspector. The coin source was not found, and the screenshot that would identify the viewer was not available. The API is a foundation, not a completed user-facing enter/exit feature.

## Edge-case acceptance list

| Edge case | Automated coverage in this PR | Additional production/device evidence |
|---|---|---|
| Camera crosses solid geometry | Direct translation clamped; shell explicitly marked and hidden | Need actual coin mesh/material and collision/occlusion integration test |
| Camera gets stuck inside | Enter/exit and bounded movement covered | Need browser test with real controls and repeated exit/re-enter |
| Camera inversion / pole flip | Not yet covered by this primitive | Clamp polar angle and test top/bottom/inside orbit on real control implementation |
| Tiny interiors | Constructor rejects below minimum dimension and invalid clearance | Test actual smallest object dimensions at phone viewport |
| Weak-TV rendering | Not run | Profile receiver GPU/texture limits and full/reduced/minimal tiers |
| Missing interior geometry | Caller must supply explicit interior root; no generator | UI must show “interior unavailable” and preserve outside view |
| Object scale / transform | Bounds are local-space | Test nonuniform scale, rotation and parent transforms against actual target mesh |
| Destroy during active interior | Idempotent restore path | Integrate with pagehide, route changes and receiver disconnect |
| Hidden/invisible ancestors | Not yet tested | Refuse entry if target or required ancestor is invisible |
| NaN/Infinity movement | Covered | Browser input fuzzing |

## Performance measurement standard

No before/after frame-time or load measurements are available from the current environment. No physical phone, TV, projector or headset run was performed. Therefore no numeric speedup, including 100x, is claimed.

For each exact device/build, record:
- cold page load: navigation start → first usable world frame (ms);
- warm load: same metric after cache warm-up (ms);
- CPU frame time p50/p95/p99 (ms) over 60 seconds outside and 60 seconds inside;
- GPU frame time if a trustworthy timer-query extension is available;
- dropped frames / frames over 16.7 ms (60 Hz) and 33.3 ms (30 Hz);
- JS heap before/after navigation where exposed;
- geometry/texture counts and renderer memory before/after;
- enter/exit latency;
- device model, OS, browser, display refresh rate, viewport, DPR, network and build SHA.

Run at least 5 repetitions per state, report median and p95, and retain raw traces. Compare the same scene, camera path, device, browser, quality tier and network. Never compare a full scene before with a reduced scene after and call it an algorithmic speedup.

## Device capability matrix

| Device path | Required test | Status |
|---|---|---|
| Android phone | Touch enter, interior pan/orbit/zoom, safe boundary, exit, rotate portrait/landscape, low-memory reload | Not physically tested |
| Desktop browser | Mouse/keyboard enter, orbit, zoom, inversion limits, exit and reduced motion | Not run in this wave |
| TV browser via QR relay | Receiver browser opens same object interior, remote/phone control, weak-GPU tier and disconnect recovery | Not implemented/tested |
| Projector browser receiver | Same receiver page, projected scale/readability, independent phone control | Not implemented/tested |
| Quest/WebXR | VR entry, controller selection, interior navigation, safe exit | Not physically tested; no Quest hardware claim |
| AR-capable device | AR is outside this wave; requires separate physical acceptance | Not tested |

Phone, TV, projector and headset must all use the same interior-navigation semantics and object identity. Device-specific quality may vary; navigation semantics and safe exit must not.

## Measurement and acceptance gate

A real pass requires a visible user path:
1. Select the actual Original Seal coin.
2. Enter the coin's actual interior geometry.
3. Move the camera within the navigable volume without crossing opaque shell geometry.
4. Navigate around internal features.
5. Exit to the exact prior exterior viewpoint.
6. Repeat on a physical phone.
7. Repeat the relevant receiver path on TV/projector and physical VR headset where hardware exists.

This PR does not satisfy steps 1–7. It adds a bounded navigation primitive and tests for its local safety properties. A separate integration change must locate the coin viewer, provide real interior geometry, connect entry/exit controls and run the device matrix.

## Security / change boundary

No network services, listeners, QR relay, Cast transport, Docker exposure, credential handling, Tailscale routing or deployment are added. No existing renderer is replaced. PR-only; Tumbo merges.
