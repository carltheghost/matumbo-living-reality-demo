# PR #70: current-owner hand and eye tracking integration

Source reviewed: `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`.
Current-owner base: `471c97f25d389f9c03532a65712a076e7ad0c998`.
Timeline prerequisite: `e702d05ac6153f160faf78961310673c17356289`.

## Behavior retained and connected

The existing Hand Lens session owns the one camera/video source. Opening the
Hands & eyes controls does not request a camera or load a vision model. The
explicit Start control requests video only. Hands and the optional eye tracker
share that same video. The source can be a front/rear/selected camera or a local
video file. File playback cannot act on objects until the user explicitly opts
in; changing source clears that choice. Sources, frames and calibration are not
persisted or uploaded.

The real hand and face task models, pinned MediaPipe module and WASM loaders are
served from this app. Detection runs in separate bounded workers. A browser
without worker bitmap input retains the bounded CPU hand fallback; this does
not acquire a second source. Model load, frame detection, permission and play
operations are bounded. Stop cancels pending work, releases tracks, closes
detectors and clears held input. Late resources are closed when they arrive.
Stale and repeated decoded frames cannot repeat gestures.

Gaze requires a personal calibration with nine learning targets and five held
out validation targets. The estimator rejects insufficient, unstable, multiple
face, closed eye, ill-conditioned and inaccurate samples. Source or viewport
changes invalidate calibration. Displayed error describes the calibration
check; no everyday or physical gaze accuracy is claimed.

The hand must open before its first pinch. Occlusion and delayed results cancel
held actions. Gaze can hover; explicitly armed dwell can navigate registered
spaces/features. It cannot dwell-activate an account, provider or native action
control. Gaze-plus-pinch locks its initial aim, then follows hand displacement.
Two held hands can resize and roll an object while Arrange is explicitly set.

## Existing owners retained

`assembly-tracking-bridge.js` raycasts the actual current feature bodies and
domain marker triangles in the existing Three scene. It invokes the original
Assembly navigation functions and exact registered DOM buttons. It creates no
renderer and does not synthesize canvas PointerEvents or take pointer capture.

`native-tracking-surface.js` addresses the original mounted native controls.
A released pinch invokes the original button/link handler once, focuses text
entry, adjusts a bounded native range through its existing input/change events,
or scrolls the same object surface. Hidden, replaced, detached, disabled,
obscured and changed-reality owners cannot receive a pending release.

Feature transforms preview the same scene object, then commit through the
current timeline. The atomic timeline transform preserves profile-aware
collision resolution, neighbors, pinned/locked/anchor protections, past
read-only mode and proposed branch isolation. Any owner revision, branch or
proposal mutation while a pinch is held cancels the preview. Intentional
orientation remains visible with reduced motion. Home marker transforms use a
bounded local view preference on the original six marker roots; they do not
introduce another canonical feature-position authority. Corrupt or stale
storage is held until explicit Reset Home layout.

The original Block World hand pipeline remains available when Assembly is
inactive. A consumed/suspended modern session cannot fall through into legacy
grabbing or air typing. Hand presence uses the existing scene and corrected
camera/XR world coordinates. The source panel stays with its owning controller
and is excluded from generic floating/mobile/tab-manager discovery. Unmounting
Hands & eyes restores the same original source panel rather than deleting it.

Only narrow imports, mounting/teardown and bridge methods are added to main
and Assembly. The historical PR's alternate surface/UV renderer and hardcoded
phone header/grid offsets are not imported. Current measured chrome and the
native renderer remain authoritative.

## Vendor telemetry repair

The original MediaPipe 1.0.1 runtime contained an automatic usage/performance
POST to `odml.pa.googleapis.com/v1/log`. Its upstream README documents that
behavior. That was incompatible with local-only tracking.

The pinned module now disables its single metrics-transport constructor before
it can construct a network transport, start a timer or accept queued events.
Model/task/WASM code and model bytes are unchanged. An added modification
banner and `MATUMBO-NOTICE.md` distinguish the local build from upstream;
the original README and Apache license are retained. The provisioning script
checks the exact upstream SHA-256 before applying the one-constructor change,
rejects a changed upstream build, and records the modified bytes in provenance.
This applies to both workers and the bounded main-thread fallback.

Upstream module SHA-256:
`d885630c297c0b20b1fe86096cb06291c4c8080876f27852e724f24ac603713f`.
Local module SHA-256:
`b9d41aa3207638817d4adbb5b6b6530f61bf6f50a522cec6d466b9b312b9928a`.

## Verification and remaining gate

- Full Node suite: **2798/2798 pass**, zero failures or skips.
- Focused integration suite: **210/210 pass**.
- Current Three scene/native control suite after owner-cancellation refinement:
  **19/19 pass**.
- Exact asset hashes and actual extracted production telemetry transport:
  **2/2 pass**. The latter throws if any transport/timer is constructed and
  exercises the production queue guard, flush and close methods.
- Retained baseline camera/session/presence tests: **21/21 pass**. The older
  camera fixture was advanced by one decoded frame on visibility resume because
  production now correctly refuses to redetect the same video timestamp.
- Project-authored JavaScript syntax and whitespace checks pass. Upstream
  vendor whitespace is preserved with its original bytes and provenance.
  Reapplying the vendor patch to the exact upstream blob reproduces the
  recorded bytes; changed upstream bytes are rejected.

The new `tracking-source-proof.yml` gate runs desktop and phone with pinned
Playwright 1.57 on Ubuntu 24.04. It substitutes only the capture device with a
clearly identified synthetic canvas video. It exercises the actual Start and
Stop controls, production local model initialization/workers, one shared video,
no model/camera start on boot or panel open, original panel ownership, bounded
phone layout, live track termination, worker termination, keyboard open/Escape
and absence of usage telemetry requests. Failure diagnostics are saved in
`browser-evidence/tracking/<device>/proof.json`.

Local Chromium is unavailable, so that exact-build browser gate remains pending
the integrator's CI run. No physical camera, hand detection accuracy, gaze
accuracy, XR device or physical-phone performance pass is claimed by these
synthetic-source and automated tests. These checks do not close PR #70's other
independently owned feature lanes.
