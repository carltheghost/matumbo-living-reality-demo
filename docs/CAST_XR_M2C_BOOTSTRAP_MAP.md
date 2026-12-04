# Cast + XR — M0 XR Source Trace and M2C Preparation

Date: 2026-12-04  
Owner: Eliana  
Base: `main` at `553163f62f09c1750b24da94bb35526958cf4712`  
Scope: documentation and test planning only. No production wiring, receiver implementation, session-contract implementation, dependency changes, or deployment.

## Executive finding

The prior crew assumption that `src/render/immersive-session.js` has no production call site is incorrect at the stated base commit.

`src/main.js` imports `createImmersiveSession` at line 8 and instantiates it at lines 9001–9011, passing the canonical `THREE`, `renderer`, `scene`, `camera`, `controls`, and the shared `raycastTargets` array. The controller is therefore production-initialized in this source revision. The remaining questions are runtime reachability, capability detection, user-visible entry controls, browser/device support, and physical-device behavior—not the existence of a bootstrap call.

This document records source evidence and the M2C verification plan. It does not claim that physical VR/AR has been tested or that the screenshot's WORLD PROJECTION panel has been located.

## M0 — production source trace

### Canonical renderer construction

All locations below are in `src/main.js` at base `553163f62f09c1750b24da94bb35526958cf4712`.

| Lines | Source operation | Evidence / significance |
|---|---|---|
| 8 | Import `createImmersiveSession` from `./render/immersive-session.js` | Production module dependency |
| 266–268 | `const scene = new THREE.Scene()` and background/fog | Canonical scene |
| 270–271 | `const camera = new THREE.PerspectiveCamera(...)` | Canonical camera |
| 273–285 | Device/reduced-motion detection and `new THREE.WebGLRenderer(...)` | One primary renderer; construction failure throws through runtime failure handling |
| 287–292 | Renderer pixel ratio, size, color/tone mapping and DOM insertion | Existing renderer is mounted |
| 297–301 | Mobile freeze guard receives existing renderer/scene/camera | Existing lifecycle/performance integration |
| 303–308 | `new OrbitControls(camera, renderer.domElement)` | Existing camera controls |
| 310–313 | EffectComposer + RenderPass + desktop bloom | Existing post-processing pipeline |
| 327–345 | Renderer recovery loop | Reuses the same renderer, scene, camera and controls |
| 9001–9011 | `createImmersiveSession({...})` | Actual production XR initialization |
| 9051–9200 | `animate()` | Existing world update/render loop |
| 9259 | `renderer.setAnimationLoop(animate)` | Main renderer loop is installed |
| 9302–9312 | `pagehide` cleanup | Calls `immersiveSession.destroy()` |
| 9314 | Resize handler | Updates existing camera, renderer and composer |

### Existing XR initialization and selection routing

At `src/main.js:9001–9011`, production constructs:

```js
const immersiveSession = createImmersiveSession({
  THREE,
  renderer,
  scene,
  camera,
  controls,
  targets: raycastTargets,
  onSelect: (object) => {
    // Existing selection routing:
    // Reality Assembly, Person Studio, Block World,
    // sports evidence, and Rooms.
  }
});
```

The actual callback first delegates to active Reality Assembly and Person Studio selection, then resolves Block World content/blocks, Sports evidence and Rooms. This is the existing world-selection path, not a second XR object registry. The passed `raycastTargets` array is the shared target collection.

The callback is installed before `personStudio` and `realityAssembly` are assigned later in bootstrap; it closes over those mutable bindings. This ordering must remain covered by a production-bootstrap regression test.

### Existing controller behavior

Source: `src/render/immersive-session.js`.

- Enables `renderer.xr` on the supplied renderer.
- Creates two renderer XR controllers and their ray lines.
- Adds Enter VR, Enter AR and Exit XR controls to the document body.
- Uses `navigator.xr.isSessionSupported(mode)` when available.
- Calls `navigator.xr.requestSession(mode, requestOptions)` only from the explicit start action.
- Requests optional `local-floor`, `bounded-floor`, `hand-tracking` and `dom-overlay` features.
- Uses the renderer's XR manager to set the session.
- Disables OrbitControls during an active XR session and restores the prior enabled state on exit.
- Restores scene background and renderer clear alpha after AR.
- Routes XR controller selection through the supplied `onSelect` callback.
- Destroys the session, controller event listeners, controller objects and toolbar on teardown.

Source: `src/render/xr-capabilities.js`.

- Detects secure-context state.
- Probes immersive VR and immersive AR support.
- Separates requested optional features from actually enabled session features.
- Does not open a session or request permissions during capability discovery.

### Existing animation/render lifecycle

`src/main.js:9051–9200` owns the existing `animate()` callback. It updates Reality Assembly/Person Studio and the other world domains, then renders the same scene/camera. During XR presentation it bypasses the desktop EffectComposer and calls `renderer.render(scene,camera)`. It also avoids desktop OrbitControls updates while `renderer.xr.isPresenting`.

The renderer's animation loop is installed at `src/main.js:9259`. The XR controller is destroyed on `pagehide` at `src/main.js:9302–9312`.

### M0 conclusion and unresolved items

1. **Confirmed:** the XR controller is imported and production-initialized on the requested main SHA.
2. **Confirmed:** it receives the same canonical renderer, scene, camera, controls and raycast-target array.
3. **Confirmed:** there is a page-hide teardown call.
4. **Not yet verified:** whether the live hosted build is exactly this source SHA.
5. **Not yet verified:** a real compatible browser/headset successfully starts VR, selects real world objects and exits cleanly.
6. **Not yet verified:** actual hand tracking. The implementation requests the optional feature and inspects enabled features; it does not by itself prove a hand-joint interaction implementation on a physical device.
7. **Not yet verified:** whether the screenshot's exact WORLD PROJECTION panel and its three action handlers live in this repository, a separately hosted frontend, or another build artifact. The panel's exact source and the origin of its “Browser only” copy remain unlocated. Do not remove that copy until the real replacement capability is connected and verified.
8. **Not yet verified:** whether the visible production toolbar is reachable and usable at the phone/TV layout sizes, including mobile panel overlap and focus behavior.

## M2C — production bootstrap map (mapping only; no wiring changes)

The production initialization already exists at `src/main.js:9001`. M2C should therefore be treated as an integration audit and repair task, not a blind second initialization.

### Expected production call graph

```text
src/main.js
  ├─ import THREE
  ├─ create canonical scene
  ├─ create canonical camera
  ├─ create canonical WebGLRenderer
  ├─ create OrbitControls(camera, renderer.domElement)
  ├─ create shared raycastTargets array
  ├─ createImmersiveSession({
  │    THREE, renderer, scene, camera, controls,
  │    targets: raycastTargets, onSelect: existing domain router
  │  })
  ├─ create Person Studio / Reality Assembly on same scene + targets
  ├─ animate() updates domain owners and renders same scene/camera
  ├─ renderer.setAnimationLoop(animate)
  └─ pagehide -> immersiveSession.destroy()
```

### M2C checks before any production edit

- Verify there is exactly one canonical XR controller instance per main-world bootstrap.
- Verify the controller receives the exact canonical renderer/scene/camera/controls references.
- Verify the selection target array remains shared and is populated as Reality Assembly/Person Studio mounts.
- Verify the callback safely observes later-initialized domain owners.
- Verify the toolbar has accessible names, focus order, non-overlapping mobile placement and clear unsupported states.
- Verify the XR controller's capability probe is not confused with a successful session.
- Verify requested optional features are reported separately from enabled features.
- Verify teardown is idempotent and handles page-hide during an active or starting session.
- Verify XR exit restores the exact pre-session background, clear alpha and OrbitControls state.
- Verify desktop fallback remains usable after unsupported mode, permission denial, session rejection, unexpected session end and teardown.
- Verify no second WebGLRenderer, Scene, Camera, SIMFABRIC store or object-identity registry is created.

### M2C session test plan

| Test ID | Scenario | Required assertion | Evidence level |
|---|---|---|---|
| XR-01 | Production bootstrap | One controller instance receives canonical renderer/scene/camera/controls | Source + automated bootstrap test |
| XR-02 | Unsupported browser | No session request; desktop world remains usable; unsupported state is truthful | Automated mock + browser |
| XR-03 | VR capability probe | `isSessionSupported('immersive-vr')` controls VR availability without opening a session | Automated mock |
| XR-04 | Explicit VR entry | `requestSession('immersive-vr')` occurs only after user activation | Automated mock + browser |
| XR-05 | Controller selection | XR ray selects a real object in the shared `raycastTargets` and invokes the existing domain router | Real Three.js test + browser |
| XR-06 | Same-world invariant | Scene, camera, renderer and canonical object IDs are reused; no duplicate world is created | Instrumented integration test |
| XR-07 | Control handoff | OrbitControls disabled only during XR; prior enabled state restored after exit | Automated test |
| XR-08 | Session restoration | Scene background and renderer clear alpha restored exactly after AR/VR exit or failure | Automated test |
| XR-09 | Permission denial | Failed request returns to desktop; no stuck active/starting state | Automated test + browser |
| XR-10 | Unexpected session end | End event restores controls and desktop presentation | Automated test |
| XR-11 | Teardown | Repeated destroy/pagehide does not leak controllers, listeners, session or toolbar | Automated lifecycle test |
| XR-12 | Reduced motion | Desktop fallback and XR entry remain operable; nonessential motion is reduced | Browser test |
| XR-13 | Physical VR | Compatible headset browser starts VR, controller selects an actual Lens object, and exit returns to desktop | Physical headset test required |
| XR-14 | Physical AR | Compatible AR-capable device starts AR and restores the same desktop scene | Physical device test required; scheduled after VR acceptance |

Existing tests to reuse and extend:
- `tests/immersive-session.test.mjs`
- `tests/immersive-media.test.mjs`

These files provide simulated XR/session coverage, including controller selection, VR/AR lifecycle and state restoration. Their presence is not proof of a physical headset test. No test execution or green CI is claimed by this documentation-only preparation.

### VR-first acceptance gate

VR is the first physical XR acceptance target. AR remains out of the physical acceptance scope until VR is stable.

A physical VR pass requires a recorded browser/device/headset combination, secure-context result, successful explicit session entry, controller selection of an actual world object, session exit, restored desktop controls/rendering, and no page/console errors. A simulator or mocked `navigator.xr` cannot satisfy this gate.

## M6 — capability matrix skeleton

Each row must record: exact device/model; OS version; browser and browser version; secure-context status; API/capability probe; test build SHA; test date; test operator; evidence link or artifact; result; limitations; and whether evidence is automated, emulated, or physical.

| Endpoint | Minimum evidence | What does NOT count | Initial status |
|---|---|---|---|
| Desktop browser / WebGL | Browser/version, WebGL context, real world render, pointer + keyboard test, console log | Source code alone | Not yet tested in this wave |
| Android phone / WebGL + touch | Exact phone/OS/browser, real page render, touch selection/orbit, reduced-motion and performance trace | Desktop responsive emulation | Not yet tested in this wave |
| Phone as Cast sender | Cast SDK discovery of a selected compatible receiver, authenticated pairing and session logs | Phone screen mirroring | Not implemented/verified |
| Google Cast TV receiver | Exact receiver model, receiver app/build, authenticated session, independent render of the real canonical world, phone controls an object on TV | Placeholder receiver, mirrored phone screen, static image | Not implemented/verified |
| Presentation API secondary endpoint | Browser support probe, actual presentation display, session lifecycle and cross-window message authorization | Fullscreen on the same display | Not implemented/verified |
| Projector | Exact projector/receiver path, independent world render, phone control, reconnect and exit evidence | Fullscreen alone or HDMI mirror of the phone | Not implemented/verified |
| Desktop XR emulator | Emulator/browser versions, simulated session entry/controller/exit, test logs | Physical hardware certification | Not yet run in this wave |
| Physical Quest VR | Exact headset, OS, Quest Browser version, secure-context/API probe, real VR session, real controller selection, exit/restore, console log | Emulator, source inspection, mock session | Not tested; no physical Quest claimed |
| Physical AR | Exact supported device/browser, actual AR session, real scene composition, hit-test/permission behavior if used, exit/restore | VR pass or capability probe alone | Not tested |

### Evidence labels

- **SOURCE:** code and call-graph inspection only.
- **AUTOMATED:** test suite with deterministic assertions.
- **EMULATED:** browser/device emulator or mocked XR API.
- **PHYSICAL:** actual target hardware and browser.
- **LIVE-HOSTED:** exact deployed build SHA tested at the hosted URL.

A capability may be called “implemented” only when its production code is connected. It may be called “tested” only at the stated evidence level. “Physically verified” requires PHYSICAL evidence. “Live” requires LIVE-HOSTED evidence.

## Security constraints carried into M2C/M6

- No new PC listening port.
- No custom SSDP/mDNS discovery daemon on the PC.
- No exposed Docker API/socket.
- No unauthenticated TV-to-PC WebSocket.
- No persistent credentials in receiver JavaScript.
- No Cast traffic routed into Tailscale.
- Receiver discovery remains platform-managed from the phone to the selected receiver.
- Session/receiver authorization must follow the frozen M1 contract; expired, revoked, replayed or wrong-session commands fail closed.
- No production wiring changes until M1 schemas and tests are frozen and passing.
- PR-only; owner merges. No deployment in this task.

## Deliverable boundary

This PR is intended to add only this source map, test plan and M6 matrix skeleton. It does not modify `src/main.js`, `src/render/immersive-session.js`, `src/render/xr-capabilities.js`, renderer behavior, receiver code, dependencies, permissions or hosted deployment.

Next step after review: M1 contract freeze, then a narrowly scoped M2C verification/repair PR if tests identify an actual production defect.
