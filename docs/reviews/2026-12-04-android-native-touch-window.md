# Android native touch: verify the actual foreground window

## Exact failing run

Source head: `7038624c41b4becd31f4d025f54271c2f48fbc1a`.
GitHub's tested merge: `7d901cf88257d6c3ce201164296f7ab8609f9515`.
Job: https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47468494516/job/145511117456
Artifact: `15910424127` (`vivo-android-build-evidence`).

The Android build, unit tests, bundled-asset checks, APK creation and certificate
verification succeeded. The emulator ran all six instrumentation tests. Five
passed. The native movement-button test timed out waiting for an accepted x4 edit.
There was no Maven 429 in this job.

The retained `native-touch-target.png` shows an Android system modal:
**“Pixel Launcher isn't responding”**, with **Close app** and **Wait** buttons,
covering the otherwise healthy Vivo movement sheet. JavaScript's
`elementFromPoint` correctly identifies the WebView button but cannot inspect an
Android window placed above the WebView. Physical input therefore never reached
the app. This evidence does not establish a movement/worker defect.

## Bounded recovery in instrumentation

The native tap helper now inspects UiAutomation's actual active window and the
activity's native window focus before injecting physical input. It dismisses
only the exact Pixel Launcher ANR owned by the Android system, once, using that
dialog's Close app control. A screenshot and a log entry preserve the interruption.

Any app ANR, unknown modal, repeated launcher failure or missing app focus fails
with a native-window diagnosis after a five-second bound. The actual Vivo action
still uses touchscreen `ACTION_DOWN`/`ACTION_UP`, and its accepted-state/revision
assertions are unchanged. No production application, movement runtime, permission,
data store, dependency, workflow or script is changed.

The platform API used here is documented at:
https://developer.android.com/reference/android/app/UiAutomation#getRootInActiveWindow()

## Validation and next step

- Original exact-head artifact and per-test log reviewed.
- Bundle safety tests: 8/8 pass; `git diff --check` passes.
- This executor has no Android SDK, Kotlin compiler, Gradle, adb or emulator.
  Compilation and the six actual device tests remain a GitHub Actions gate.

Run the instrumented APK on the composed head. Do not relabel the original five
passing tests as proof that the repaired physical-tap test has passed.

Local evidence: `evidence/ci-145511117456.log`,
`evidence/android-v3-145511117456/`, and `evidence/android-tap-bundle.log`.
