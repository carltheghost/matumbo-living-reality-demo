# Pattern5 independent hosted-rendering gate (2026-12-20 ET)

Request CODEX-RENDER-BLEND-5PCT-2026-12-20-0058. **Review only. Do not promote this PR or merge it into the Site as renderer code.** The live Site is owned by a concurrent editor; this runner did not change its source or access. The live Foundry desk displayed Sites v814 / Shell v757; Sites version 814 source `42836c3c80b683ad1ea041ed00e05188bd9b6f62`, deployment `appgdep_6b277c06d4f08191a3f2e2f3c367f482`, succeeded. The browser then crashed before the close-object action completed; full live interaction, physical phone, GPU, real gaze, thermal and power acceptance are not demonstrated. v812 `9eef37a9dae5d26403a3d92d1ca6dec432e8c782` and v813 `0f7386a56cbb4427da072e28704f5e464aa1c44f` have identical depth-renderer SHA256 60886003f24b3aa8fd169bd48f6ceb3ef6ee674f7abd76674753f5a8295bd474.

## Independently executed
- Exact v812 Site source: 52 targeted Node tests passed.
- Exact v814 source: 66 targeted Node tests passed (actual depth, shared geometry ownership, retained right-eye selection, D2/D11, folds/reassembly, Steam patrol/vehicle/strip, Tambo speech pose and release markers). Tests are not physical device or browser evidence.
- Existing v814 code shares immutable fitting buffers; uses 4×5 retained image tiles in the software compatibility renderer; reuses Steam patrol geometry with independent paints, transforms and clocks; avoids redundant mouth pose updates; transfers dirty bounds only. It does not fabricate a nose or reproduce unique face features by tiling arbitrary pixels.
- Independent review of native repo PR #147 head `b314ec945db5e32d1e5081d7bc92cc305698d91e`: draft, unmerged; exact C++20 source failed (`std::sin(t.y)` references nonexistent field); yaw-only repair passes 34 checks but accepts overflow and permits expansion up to 50 billion triangles. **Never promote that head.**

## Same real source renderer, controlled CPU fixture
Node v24.24.0, vendored Three r180, Linux x86-64 shared executor; 15 warmups and 200 recorded frames per scenario, alternating order. Original whole-object CPU rasterizer `c34b37d1`; exact v814 `42836c3c`. Both use the same actual retained Agent face or Steam ship scene, 640×480 pixels. Canvas is a stub that records in-memory RGBA, so no browser transfer/GPU/display time. Each of 600 image buffers matched pixel-for-pixel (0 RGBA RMSE, zero maximum channel difference); this tests real procedural geometries in isolation, not a photo-real nose or full site visitor interaction. An additional backing-buffer simulation executed 40 frames and 80 exact dirty-rectangle comparisons against the whole renderer, with no mismatches; still not real browser transfers. Timings vary with shared-host load; compare absolute measurements within each interleaved run, not across runs.

| Scenario | Whole median / p95 ms | v814 median / p95 ms | Mean redrawn tiles | Gate |
|---|---:|---:|---:|---|
| Retained Agent eye local motion | 1.435 / 1.989 | 1.185 / 1.689 | 1/20 | KEEP candidate (1.21× median, 1.18× p95 speedup) |
| Moving camera | 3.018 / 4.672 | 3.050 / 7.091 | 20/20 | FAIL p95, whole-render fallback needed |
| Steam ship moving all fittings in open/close | 41.360 / 164.857 | 41.124 / 220.090 | 20/20 | FAIL p95; motion not eligible as a win |

At 320×240, v812 local eye median 0.727→0.616 ms but p95 1.354→1.601; camera and Steam ship tails also regressed. Actual Agent 19 mesh nodes, 13 unique geometries: 507,856→346,536 logical bytes (31.76% reduction compared with duplicating every matching geometry); no GPU allocation measured. Current Steam ship uses 15 independent geometry buffers; 1,174,896 bytes in the deduplicated and per-mesh logical counts.

## Actual Steam patrol creation
20 interleaved construction trials (3 warmups, disposal outside timed interval), baseline direct independent builds → shared patterns. Median 56.602→19.828 ms (2.85×), p95 75.360→56.814 ms (1.33×), geometry buffers 76→24, unique geometry payload 1,875,408→537,432 bytes (71.34% lower), 402 exact node checks at three deterministic animation times. Retain exact shared patrol buffers, not static whole-fluid repeats.

## Alternate candidate and native safety repair
The adaptive patch skips retained-row prep on camera movement and introduces a four-frame dense-change cooldown after more than two-thirds of rows change. Local 640×480 measured: eye 1.515/1.933→1.247/1.722 ms; moving camera 2.618/8.680→2.828/10.042; Steam ship 28.818/109.740→30.770/84.559. All 600 in-memory frames matched; still no universal median+p95 win. Different run/load means do not compare its absolute milliseconds directly to v814. **Rejected as production change; patch is evidence only.**

The native patch repairs yaw, validates conservative transformed AABB corners in double, normalizes safely in double, checks a 128 MiB logical prototype and visible expansion budget before allocations/visibility changes, and retains independent part identity. 34 original tests pass; 4,524 extra seeded/budget checks pass in strict GCC 14.2 C++20 optimized and ASan+UBSan builds (leak detection disabled). Exact 20-copy fixture: 313,240/6,225,920 logical bytes, 94.969% savings and zero RMS position error at zero yaw/unit scale. Three alternating native expansion trials are noisy and do not establish a speedup, so keep only as a safety-review patch, never a live enablement or GPU claim. Bounds conservative by design; 128 MiB cap is a provisional design limit, logical bytes exclude heap/string overhead.

## Reproduce
Obtain the owner-authorized Site checkout for exact commit 42836c3c and keep the original renderer. In this evidence directory, generate reference modules from that checkout:
```sh
git -C "$SITE" show c34b37d1:reality-world/depth-renderer.mjs > whole-depth-renderer.mjs
git -C "$SITE" show c34b37d1:reality-world/steam/life.mjs > whole-life.mjs
git -C "$SITE" show c34b37d1:reality-world/steam/vehicle.mjs > whole-vehicle.mjs
git -C "$SITE" show 9eef37a9:reality-world/depth-renderer.mjs > v812-depth-renderer.mjs
cp "$SITE/reality-world/depth-renderer.mjs" adaptive-depth-renderer.mjs
sed -e 's@a/reality-world/depth-renderer.mjs@a/adaptive-depth-renderer.mjs@' -e 's@b/reality-world/depth-renderer.mjs@b/adaptive-depth-renderer.mjs@' adaptive-not-promoted.patch | git apply
node --max-old-space-size=256 --expose-gc benchmark.mjs "$SITE" --large --frames-only
node --max-old-space-size=256 --expose-gc benchmark.mjs "$SITE" --v812 --frames-only
node --max-old-space-size=256 --expose-gc benchmark.mjs "$SITE" --adaptive --large --frames-only
node --max-old-space-size=256 --expose-gc benchmark.mjs "$SITE" --patrol-only
node transfer-check.mjs "$SITE"
```
Native: apply native-Pr147-repair.patch to exact unmerged head, compile with `g++ -std=c++20 -O2 -Wall -Wextra -Wpedantic -Werror -Isrc src/pattern5.cpp tests/pattern5_bounds_test.cpp -o bounds_test`. Run; rerun with `-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer` and `ASAN_OPTIONS=detect_leaks=0`. Original test same build with tests/pattern5_test.cpp.

## Next actual gate
Single editor: keep shared patrol and repeated fitting geometry; keep local eye dirty-tile path only if production GPU/browser and phone validation supports it. Make whole-view/full-motion fallback non-regressive; verify actual changed bounds transfers, fixed camera temporal comparison, independent part identity/touch, reduced motion, pinned neighbors, real phone and 200 frames. Direct Site route recovered after TLS/disk failures using temporary volume, but no separate update/publish occurred because active editor's releases advanced and our additional candidate failed the gate. This demo PR is review evidence, not a deployment build; do not treat Pages or GitHub merge as a Foundry update.
