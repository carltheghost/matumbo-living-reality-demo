# ObjectSpace navigation clock repair

## Observed failure and cause

GitHub Actions job `145511074567` reached the real app's canonical ObjectSpace
entry after successful bootstrap and the Assembly camera-return journey, then
failed with `OBJECT_SPACE_TRANSITION_TIMEOUT:interior-entered`. The default
transition timeout is five seconds.

The entry listener is installed before `enterInterior` starts. Staged resource
commit, hierarchy publication, gate history commit, and XR presentation delivery
occur after that awaited event. They are not a preceding promise dependency in
this failing direct-entry path.

There is a reproducible timing defect in the movement owner: the main animation
loop caps its delta to 35 ms, then multiplies it by 0.22 for reduced motion.
WorldMovement previously accumulated that bounded delta to advance a navigation
flight. At three frames per second, a nominal 900 ms flight therefore requires
roughly 8.6 seconds. The unchanged five-second guard correctly rejects it.
Reduced motion also shortens the transition to 160 ms but unnecessarily slows
its clock again in the host loop.

## Repair

Each root or nested entry/exit records its own monotonic start time. Its existing
WorldMovement update uses the greater of deterministic delta progress and elapsed
presentation time. An active flight catches up on the first frame after a stall.
No new renderer, animation loop, or asynchronous camera writer is introduced.

Physics and walk/fly delta bounds, complete path/collision checks, canonical
object binding, resource staging, rollback, and the five-second ObjectSpace
timeout remain intact. Cancellation clears the pending flight; a resumed frame
cannot re-create it. Every subsequent flight begins from its own clock origin.

## Verification

- Added sparse-frame, reduced-motion, and pause/resume/cancellation regressions
  against the real WorldMovement implementation. Before the repair, all three
  new tests fail (29/32 pass). Afterward, all 32 pass.
- Added real Three.js geometry + current canonical semantic-block record +
  ObjectSpace integration tests. Both normal and reduced-motion sparse-frame
  journeys read the object's actual content, commit only after camera completion,
  and restore the original observer, controls and occluders on exit.
- A paused-entry regression uses the actual timeout/rollback path, disposes the
  staged geometry, and verifies that a later render update cannot commit it.
- Focused navigation/runtime/convergence suite: **62/62 pass**.
- Full Node suite on base `207b238d`: **2,676/2,676 pass**, 104 suites, zero failures
  or skips. `node --check` and `git diff --check` pass.

Evidence is under `evidence/objectspace-entry-ci/` in the integration workspace:
`sparse-frames-before.log`, `sparse-frames-after.log`, `navigation-focused.log`,
and `full-node.log`. The original CI log is `evidence/ci-145511074567.log`.

The actual Chromium smoke must run in GitHub Actions on the composed head; this
executor has no installed Chromium binary. This repair fixes the reproduced
clock defect without treating local unit coverage as a completed browser proof.

## Next step

Integrate this isolated change and run the existing desktop/mobile ObjectSpace
smoke on the exact combined head. When publishing, refresh the main-module and
WorldMovement import cache versions with the rest of the tested release.
