# Repair the real projection's Seal registration and funnel geometry

The desktop/phone universal proof for source `7038624c` recorded two concrete
bootstrap errors despite its navigation assertions passing. The source artifact
is run `47468494736`, with local copies under
`evidence/missions/universal-contract-7038624/universal-browser/`.

## Original Seal registration

The actual `createLivingRealityProjection().world` contained 117 undefined-valued
properties. Arena game snapshots injected absent `position`/`target` fields;
distribution records injected absent `provenance` fields. These propagated into
contribution and entity arrays. `createOriginalSealWorld` hashes the complete
projection with strict RFC 8785 canonicalization, which correctly rejected them.

The two record producers now clone optional values only when present. Supplied
values and provenance remain intact. The strict canonicalizer is unchanged;
invalid supplied values still fail. No summary-only hash or permissive serializer
replaces the complete world binding.

A new integration test passes the real composed world through the canonicalizer
and full Original Seal registration, checks its exact full-snapshot hash and four
nonempty regions, and confirms that an undefined input still fails closed.

## Funnel geometry

Reality Lens's domain returns positions as `[x, y, z]` arrays. The scene passed
those arrays directly to `BufferGeometry.setFromPoints`, whose inputs have x/y/z
properties. This created invalid geometry in all eight funnel ribs and all five
rings, exactly matching the phone's 13 NaN bounding-sphere errors.

The existing scene now converts those domain arrays to Three.js Vector3 values.
The same guide, topology, renderer and visual parameters remain. The new test
builds the real Three.js scene and checks all 13 geometries for finite coordinates,
real depth, and finite positive bounding spheres before any visibility state can
expose them. Full scene traversal now finds zero non-finite geometries.

## Verification

- Both new regressions fail before the fixes: 12/14 tests pass.
- Focused Seal/scene/arena/distribution/convergence checks: 28/28 pass.
- Full Node suite on `34948aa0`: 2,677/2,678 pass. The only failure is the known
  hardcoded old main-module cache URL in `universal-reality-bridge.test.mjs:142`,
  already assigned to the integration team. No runtime failure remains here.
- `git diff --check` passes.
- Logs: `evidence/bootstrap-console-ci/{before,focused,full-node}.log`.

The universal proof's owner added a narrow browser assertion for these two exact
runtime errors, while separately recording provider/CORS failures. The exact
composed head still requires that browser run; local Chromium is unavailable.
