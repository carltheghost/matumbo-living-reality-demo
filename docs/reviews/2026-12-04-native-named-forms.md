# Native named forms from PR #70

Base: `4048af5c`. Original form specification:
`706e6b5d12801d4cf7649aa67f6ac5609702f2a1`.

The current Assembly now supports triangular prism, torus and octahedron
through its existing form selector, Creator descriptor/parser, timeline and
side-reality workspace. These are actual Three.js bodies under the same
feature root and renderer. The current seven forms and profile renderer stay
in place.

| Form | Original nominal dimensions (width × height × depth) | Native implementation and reading area |
| --- | --- | --- |
| Triangular prism | 1.6 × 1.5 × 1.24 | A centered triangular extrusion. Its rectangular controls fit inside the triangular front cap. |
| Torus | 1.84 × 1.84 × 0.56 | Major radius 0.64 and tube radius 0.28. A machined front annulus supports a bounded reading area on the upper ring. The central hole stays open. |
| Octahedron | 1.86 × 1.86 × 1.36 | Four rear triangles and the equatorial diamond remain. The four front facets terminate at a closed, machined diamond cap for attached controls. |

The reading facets use the same principle as the current sphere and cylinder:
the mesh supplies the material underneath the live DOM. No plane spans the
torus hole, no extra browser card replaces a body, and no alternate renderer,
camera, interaction loop, economic owner or content authority is installed.

## Reading, focus and interaction

The far view frames the whole native body. Close reading deliberately frames
the inscribed facet. Fitting an entire ring to a phone would otherwise shrink
its controls to the thickness of the annulus. This close view keeps normal
16-pixel type and 44-pixel actions, with scrolling inside the same object.

The new forms retain their proportions on portrait and landscape devices.
At a 390 × 844 projection with the standard layout margins, calculated
reading viewports are approximately 339 × 203 pixels for the prism,
341 × 146 pixels for the torus, and 341 × 204 pixels for the octahedron.
These are camera/projection calculations verified using real Three.js, not
claims from a browser screenshot.

The off-center prism and torus facets require the whole entity rig to turn
toward the viewer from the actual facet normal. The camera targets that
attached reading area. Neither the canonical entity position nor its DOM skin
moves independently. Existing centered forms retain their prior framing.
The native facet marker and original panel styles are restored when a feature
surface is detached.

Collision radii contain the actual meshes. The torus and octahedron use their
physical outer radii rather than reserving empty box corners. The current
resolver continues to preserve pinned or locked neighbours. Reshaping and
scene teardown dispose the replaced geometry through the existing owner.

## Retained source behavior

- `reality-tab-layout.js` restores all three original named form descriptors.
- `creator-design.js` and the Creator request parser already read the shared
  registry, so both “triangular prism” spellings, selected/all-object requests
  and normalized design serialization now work without another parser.
- `reality-timeline.js` and `reality-workspace.js` retain form identity through
  edits, recorded history, forks and parent/child travel.
- The old standalone surface-geometry renderer is replaced by
  `reality-native-form-geometry.js` inside the current Assembly scene.
- The original `reality-surface-shape-descriptors.test.mjs` is restored and
  passes unchanged against the current owners.

## Evidence

The full Node suite passed **3,310 tests**, 113 suites, zero failures,
cancellations or skips. The focused form, profile, scene, Creator, timeline
and camera checks passed **57 tests**.

The added tests use actual Three.js geometry and raycasting. They sample 81
points on each reading area and require real body material exactly behind
every point; verify that a center ray passes through the torus hole; bound
vertex counts and all coordinates; project the same attached controls through
desktop, phone and landscape cameras at several angles; preserve collision
spacing and neighbours; and check geometry disposal on subsequent shape
changes. They also verify Creator apply/reset and the original design and
workspace round trips.

Syntax checks, Python compilation with `-Werror`, and `git diff --check` passed.

`tests/browser_native_forms.py` is wired into the existing Creator Economics
browser job, reusing its installed Playwright. It exercises actual current
shape selection, keyboard actions on desktop, touch actions on phone, Web + AI
tab changes and local draft editing. It verifies one live body and the same
renderer, feature root, owner and DOM panel; checks hit targets and overflow;
and records six required screenshots plus JSON diagnostics before assertions.
It does not connect a provider or invoke a paid action.

The local environment has no Chromium executable, so this browser gate has
not been represented as passed. The next step is to run it on the exact
composed GitHub candidate and retain the `native-forms-browser-evidence`
artifact before publication.
