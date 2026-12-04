# maTumbo XR Capability Matrix and Production Trace

Date: 2026-12-04  
Baseline: `553163f62f09c1750b24da94bb35526958cf4712`  
Implementation branch: `eliana/immersive-vr-production-gate-2026-12-04`

## M0 — verified production XR entry point

The XR controller was already imported and initialized in the canonical production bootstrap at the baseline. This implementation wave preserves that single call site and configures it for VR-first acceptance.

| File | Lines at baseline | Responsibility |
|---|---:|---|
| `src/main.js` | 8 | Imports `createImmersiveSession` |
| `src/main.js` | 266–268 | Canonical `THREE.Scene` |
| `src/main.js` | 270–271 | Canonical perspective camera |
| `src/main.js` | 273–292 | Device-aware canonical `WebGLRenderer` creation and mounting |
| `src/main.js` | 303–308 | Canonical `OrbitControls` |
| `src/main.js` | 9001–9011 | Production XR controller initialization and shared object-selection router |
| `src/main.js` | 9051–9200 | Existing world update and render loop |
| `src/main.js` | 9259 | `renderer.setAnimationLoop(animate)` |
| `src/main.js` | 9302–9312 | Page-hide lifecycle cleanup; calls `immersiveSession.destroy()` |
| `src/render/immersive-session.js` | module | XR capability, session, controller and selection implementation |
| `src/render/xr-capabilities.js` | module | Secure-context and VR/AR capability probing |

At baseline, the single production initialization passes the existing `THREE`, `renderer`, `scene`, `camera`, `controls`, and shared `raycastTargets` into `createImmersiveSession`. Its selection callback routes into Reality Assembly, Person Studio, Block World, Sports evidence and Rooms.

This is an important correction to the earlier crew claim that no production call site existed. The actual remaining acceptance gap is end-to-end runtime and physical-device evidence, not the existence of the call site.

## Wave 1 implementation

The production bootstrap now explicitly sets `allowedModes: ["immersive-vr"]`. The existing AR control is visible but disabled with a clear “AR deferred until VR acceptance” explanation. The controller defaults to VR when no mode is supplied.

The controller also:
- rejects modes not explicitly allowed by the production configuration;
- acquires the startup lock before awaiting browser capability checks, preventing concurrent entry attempts;
- uses a generation token to invalidate an in-flight session request when teardown begins;
- ends a late-arriving session instead of attaching it to a destroyed controller;
- rechecks teardown after `renderer.xr.setSession()` resolves;
- exposes allowed modes in its snapshot;
- reports only permitted and supported modes as ready.

The existing canonical renderer, scene, camera, controls, animation loop and raycast target set are reused. No second renderer or world is constructed.

## M2C test plan

| Test | Required result | Evidence |
|---|---|---|
| Production bootstrap | Exactly one controller initialization; same canonical renderer/scene/camera/controls/targets | Static bootstrap regression |
| VR-first gate | VR allowed; AR deferred and cannot request a session | Unit test |
| Capability detection | Unsupported VR fails closed without session creation | Unit test |
| Explicit entry | Browser session requested only after user action | Unit test + browser |
| Controller selection | XR controller selects an actual target and calls existing domain router | Three.js integration + browser |
| Session handoff | OrbitControls disabled only during active session | Unit test |
| Clean exit | Scene background, clear alpha and controls restored | Unit test |
| Permission denial | Desktop remains available | Unit test + browser |
| Startup cancellation | Late session ended; destroyed controller never binds it to renderer | Unit test |
| Unexpected end | Desktop controls and state restored | Unit test |
| Teardown | No retained controller/listener/toolbar after destroy | Unit test |
| Reduced motion | Desktop fallback remains operable | Browser |
| Physical VR | Real headset/browser session, controller selection and exit | Physical hardware required |
| Physical AR | Real AR device/browser session and restoration | Physical hardware required after VR acceptance |

Existing suites:
- `tests/immersive-session.test.mjs`
- `tests/immersive-media.test.mjs`

New regression:
- `tests/immersive-production-bootstrap.test.mjs`

Automated tests and emulators are not physical-device certification.

## M6 — capability and evidence matrix

Every test record must include device/model, OS version, browser/version, secure-context status, build SHA, date, operator, evidence artifact/link, result and limitations.

| Endpoint | Required evidence | What does not count | Status at this wave |
|---|---|---|---|
| Desktop WebGL | Real browser render, WebGL context, pointer/keyboard, console and reduced-motion checks | Source inspection alone | Source path verified; physical browser run not recorded |
| Android WebGL/touch | Exact phone, OS/browser, touch selection/orbit, performance trace | Desktop viewport emulation | Not physically tested in this wave |
| Phone Cast sender | Platform Cast discovery, selected receiver and authenticated session | Screen mirroring | Not implemented here |
| Google Cast TV receiver | Real receiver, independent canonical-world render, phone object control | Placeholder or mirrored screen | Not implemented here |
| Presentation API | Actual presentation session and authorized messaging | Same-display fullscreen | Not implemented here |
| Projector | Exact projector/receiver and independent render | Fullscreen or phone mirroring | Not implemented here |
| XR emulator | Browser/emulator versions, simulated entry/controller/exit and logs | Physical Quest certification | Not run in this wave |
| Physical Quest VR | Exact headset, OS, Quest Browser, secure context, real VR entry, controller selection, clean exit and console log | Emulator or mocked `navigator.xr` | Not tested; no physical Quest claim |
| Physical AR | Exact supported device/browser, actual AR session, scene composition and exit/restore | VR pass or capability probe | Deferred until VR acceptance |

### Evidence levels

- `SOURCE`: repository source/call-graph inspection.
- `AUTOMATED`: deterministic test with assertions.
- `EMULATED`: browser/device emulator or mocked XR API.
- `PHYSICAL`: actual target device and browser.
- `LIVE-HOSTED`: exact deployed build SHA tested at the hosted URL.

A capability is “implemented” only when production code is connected. It is “tested” only at the stated evidence level. “Physically verified” requires physical evidence. “Live” requires a verified hosted build and live test.

## Security boundaries

- No new PC listening port.
- No custom SSDP/mDNS discovery daemon on the PC.
- No exposed Docker API or socket.
- No unauthenticated TV-to-PC WebSocket.
- No persistent receiver credentials in receiver JavaScript.
- No Cast traffic routed into Tailscale.
- No XR path that grants external execution or canonical mutation by default.
- PR-only; owner merges and deploys.

## Not claimed

This branch does not implement Cast, projector output, AR acceptance, hand-tracking locomotion or physical Quest verification. It does not locate the exact screenshot WORLD PROJECTION panel source. The existing “Browser only” panel copy must not be removed until the corresponding capabilities are connected and verified.
