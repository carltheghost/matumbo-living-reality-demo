# Pattern5: exact bilateral primitive reuse, opt-in only

## Decision and scope
The existing Person Studio rig keeps every face, limb, clothing mesh, joint, material, name, pick target and transform. Fourteen identical bilateral primitive pairs may share geometry inside their own rig. Skull, nose, smile and hair remain unique. No shared geometry crosses rig ownership. Move or disassemble a part via its mesh transform; do not mutate shared local geometry in place (clone before such edits). The original full-allocation mode remains the default; by design this change does not activate a different production rendering path or claim a Foundry deployment.

The candidate wins the measured construction and unique attribute/index byte costs, not consistent frame runtime. No forced 5% geometric approximation, no claim that 95% of screen work disappears, no new asset or renderer. Steam is unchanged: animated transparency and silhouette need their own exact comparison.

## Reproduction and evidence
Reference demo rig Git blob `341a64e1a6d5adb38241dcf70ea8a374731eb7c7` before edits. Vendored Three.js r179.1 files were fetched and matched their Git blobs (module `6c6b8a0880aa505b5ffadea5a3d68b15d74698fa`, core `3ed693adea2a7e940c56d16b4bfa0e61041c076a`). Node v24.24.0, Linux x64 AMD EPYC 9V74 shared virtual CPU.

```sh
node --test tests/person-studio-scene.test.mjs tests/pattern5-agent-smith.test.mjs
node scripts/benchmark-pattern5-agent-smith.mjs
# Optional: supply separately obtained original rig source and compatible CPU renderer.
node scripts/benchmark-pattern5-agent-smith.mjs /path/to/original-rig.js /path/to/depth-renderer.mjs
```

5/5 targeted tests passed. The 2 new tests compare every geometry attribute and index, world transform, material properties and stable part order, 1,701 matched raycasts (7 poses × 3 views × 81 rays), independent eye blink and per-rig disposal. Scene tests retain identity fingerprint across wardrobe, room, motion, reduced motion and compact view. The original bind-pose SHA-256 and candidate both equal `505c8c3deb129a6f8dc292e20970ba00067a3ca5193da892fd1441f2eca4afee`.

Two separate AB/BA runs, 240 timed constructions/run with 40 warm-ups. CPU raster comparison used a separately obtained historical production software renderer source (Foundry v809, Git blob `ade7abe8496468d73f013f4654bcdc30f011de0a`) with a memory-only Canvas shim; it is **not** a browser, WebGL, full Foundry frame, Canvas-upload or physical-phone benchmark. At 390×844 DPR1, 20 warm-up and 200 measured exact frames each for face and body per run. All 800 measured frame pairs matched byte-for-byte; no pixel change. Same rig inputs, same camera and renderer; the raster comparison retains that renderer's own existing tile behavior. No claim for steam.

| Metric | Full | Shared | Interpretation |
|---|---:|---:|---|
| Rig mesh count | 44 | 44 | All parts and selection preserved |
| Unique geometry objects | 44 | 30 | 31.8% fewer |
| Rig unique geometry attribute/index bytes | 260168 | 183192 | 29.59% fewer |
| Face unique geometry attribute/index bytes | 104456 | 86944 | 16.76% fewer |
| Triangle count / scene draws | same | same | No draw-call savings asserted |

| Timed path (ms) | Full p50 | Shared p50 | Full p95 | Shared p95 |
|---|---:|---:|---:|---:|
| Construction run 1 | 1.609 | 1.198 | 3.153 | 2.620 |
| Construction run 2 | 1.676 | 1.264 | 3.170 | 2.562 |
| Face raster run 1 | 10.234 | 10.268 | 12.075 | 13.576 |
| Face raster run 2 | 10.796 | 10.816 | 21.555 | 19.554 |
| Body raster run 1 | 7.610 | 8.010 | 68.042 | 34.155 |
| Body raster run 2 | 7.887 | 7.950 | 21.022 | 16.545 |

Construction improves ~1.33–1.34× median and logical bytes decrease. Shared CPU face median was marginally worse and p95 inconsistent; body median was worse despite lower p95. Shared host timing variation is substantial. No steady-state win established, so `reusePatterns:true` is only an explicit experiment. Logical geometry bytes exclude JS headers, driver allocations, renderer transient data and textures.

## Release gate
For a GPU/WebGL adoption, measure the current exact renderer's full view with 200+ paired frames including close face/zoom, disassembly, touch, keyboard, pinned neighbors and sustained phone performance; check matched pixels, silhouette, GPU times and p95 before switching the default. Unique face features and animated steam should retain the whole renderer, not a repeated image.

Direct hosted edit was attempted but the checkout could not safely finish in the shared disk budget while other Site edits were active. The live cloud browser renderer crashed. Existing Site access was not changed and no live deployment was made or verified by this PR. This is the demo-repository fallback for the specific opt-in candidate; it is not the other editor's software tile-cache patch.
