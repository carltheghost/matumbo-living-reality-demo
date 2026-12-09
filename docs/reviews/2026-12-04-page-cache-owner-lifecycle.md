# Cached-page owner lifecycle reconciliation

Original PR #70 (`706e6b5d12801d4cf7649aa67f6ac5609702f2a1`) returned early from `pagehide` when `event.persisted` was true. The current composed owner graph at `16332bc4be54b108467e9968c0fec424226aa2f8` instead destroyed every mounted owner on that event and consumed its listener with `once: true`. The old boundary is restored through the current owners, preserving the existing renderer, timeline, selection, persistence, and projection authorities.

## Production changes

| Owner | Cached pagehide | Final pagehide |
| --- | --- | --- |
| Main renderer, Assembly, Person, current domains, presentation bootstrap and global owner handles | Retained with their current state and identity | Existing awaited teardown order retained, once per page |
| Hands & eyes, Camera Motion and gesture adapters | Stop capture; invalidate pending starts; stop late grants without publishing active state | Existing destruction |
| Dictation, local voice notes, shared speech sessions | Close or abort through existing owner hooks; recording and playback require another explicit action | Existing destruction |
| Gesture preview, YouTube and media preview | Stop/close through existing hooks, retaining mounted owner and selected metadata | Existing final cleanup |
| XR | End the current session and invalidate a pending browser handshake; retain reusable controls and controller objects | Destroy the session owner and controls |
| Command deck | Retain its DOM controls and readiness observer | Remove controls and disconnect observer |
| On-demand market constellation | Retain actual Three objects and material/geometry identity; redraw after a cached return | Disconnect observer and dispose geometry/materials/renderer |
| Mascot and Original Seal | Retain mounted owners; no unconditional `beforeunload` destruction | Move their previous cleanup into final pagehide |

The main listener remains installed after each cached hide. Optional stop failures are collected independently so one host failure cannot prevent other captures from stopping. Cached return never automatically enables a camera, microphone, native sensor, media player, or XR session. Explicit navigation and local automation ownership are unchanged.

`immersiveSession.suspend()` is additive. A canceled earlier XR rejection cannot tear down a newer explicitly started session. Camera Motion and legacy optional sensor adapters reject late permission results through generation checks, without retaining frames or introducing a second sensor owner.

## Existing hook audit

The dictation, local voice-note, speech, MyGPT, and Room conversation hooks already stop/abort media without destroying their mounted owners. The voice fallback already distinguishes persisted pages. The main local contract timer already stops on pagehide and restarts on pageshow; public scans remain explicit user actions. Field Lab's interruption hooks release input/video. Standalone phone-engine, TV/QR and Cast/presentation receiver entry points are separate pages, not imports of this main page; their independent connection/engine policies are not represented as a tested BFCache return for the root Lens.

## Evidence

- The actual production handler regression fails against the original `16332bc4` main source because a persisted event sets the final-teardown promise. It passes after this repair.
- `tests/page-cache-lifecycle.test.mjs` executes the production main registration, real Node event dispatch, actual command-deck handlers, actual Three market geometry with an injected renderer, and real camera/gesture adapters with controlled permission results. It checks repeated cached hides, no automatic restart, retained global identities, independently failed optional cleanup, and later awaited final teardown.
- `tests/immersive-session.test.mjs` adds active-session suspension/reuse, late-grant cancellation before renderer binding, and stale rejection isolation.
- Focused lifecycle/camera/gesture/deck/XR/voice/tracking checks: **60 passed, 0 failed**.
- Owner regressions after the final assertion diagnostic refinement: **19 passed, 0 failed**.
- Full Node suite: **3,338 passed, 113 suites, 0 failed, 0 skipped**.
- `git diff --check`: clean.

Local evidence is in `evidence/missions/pr70-bfcache-before-main.log`, `pr70-bfcache-owner-regressions.log`, `pr70-bfcache-focused.log`, and `pr70-bfcache-full-node.log`. This validates production event-handler behavior and resource ownership. It is not a claim that a native browser placed the page in BFCache, that a physical camera/XR device passed, or that the final composed remote CI has passed. Those environment-specific checks remain tied to the exact published candidate.
