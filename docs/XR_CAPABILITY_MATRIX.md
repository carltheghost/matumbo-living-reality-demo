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


## Dual display transport decision — QR relay + Google Cast

Decision: retain BOTH presentation paths. They are two transports into one receiver/session contract, not two world implementations.

### Path A — QR / hosted browser relay

Intended coverage: televisions and projectors with a usable browser, HTTPS, WebSocket support, and enough WebGL/WebGL2 capacity for the selected Lens quality tier.

Important pairing correction: a QR code rendered only on the phone cannot be scanned by a typical TV browser without a TV camera or an additional scanner. Many televisions do not have a camera. Do not claim universal QR pairing from that flow.

Use one of these explicit bootstrap variants:
1. **Recommended universal browser bootstrap:** TV opens a stable HTTPS receiver URL using its browser. The TV displays a short-lived pairing QR/code. The phone scans/enters it and becomes the presenter. This is the conventional, TV-browser-compatible direction.
2. **Owner-requested phone-displayed QR variant:** phone displays the QR containing the short receiver URL and one-time join ticket; TV must have a camera/scanner or an explicit remote-control URL/code-entry mechanism. This variant is supported only where that TV capability is confirmed. Do not require a TV camera for the baseline path.

The user-requested “phone shows QR, TV opens its own browser” is therefore not universally achievable on TVs without a camera/scanner or another URL-transfer mechanism. The product should preserve the requested phone-QR option while providing the TV-displayed QR bootstrap as the universal browser fallback.

### Relay architecture

- Host the receiver page and relay on an approved public HTTPS/WSS service, not on Tumbo's PC.
- Both phone and TV establish outbound TLS connections to the relay. No inbound PC listener, custom SSDP/mDNS daemon, exposed Docker service, or Tailscale routing is required.
- Use WSS for the initial MVP: one authenticated, isolated room per presentation session, with server-side message validation and bounded message sizes/rates.
- WebRTC data channels may be evaluated later as an optional direct peer path, but signaling still requires the hosted relay and STUN/TURN may be needed. Do not make direct peer connectivity a launch prerequisite.
- The relay carries session control and bounded view/selection commands, not continuous video frames and not the full canonical world state.
- The TV fetches the signed/versioned Lens application and canonical read-only world snapshot from the hosted application origin. The relay coordinates session identity, presenter authority, camera/view revisions and authorized commands.
- Receiver binding, authenticated handshake, replay protection, session isolation, expiry and revocation must be enforced. Pairing secrets are one-time, short-lived, high-entropy, scoped to one session, and never embedded as persistent credentials in receiver JavaScript or URLs retained in history/logs.
- A reconnect must re-authenticate and obtain a fresh server-authorized session lease. Expired/revoked sessions fail closed.
- Keep the initial session read-only on the receiver. Any future mutating command requires a specific permission and server-side validation.

### Relay latency and responsiveness budgets

These are proposed engineering acceptance targets, not measured results or Cast guarantees:

| Metric | Target |
|---|---:|
| Phone command → relay acknowledgement | p95 ≤ 100 ms |
| Phone command → TV command receipt | p95 ≤ 150 ms |
| Phone command → visible receiver response | p95 ≤ 200 ms |
| Camera/view update rate | 15–30 Hz, adaptive |
| Heartbeat | every 5 seconds |
| Session stale detection | 15 seconds without heartbeat |
| Pairing ticket lifetime | ≤ 90 seconds, single-use |
| Reconnect | re-authenticate; no silent authority restoration |

Use coalescing/latest-value semantics for camera updates, but ordered sequence numbers for selection and discrete commands. Add a monotonically increasing view revision and command sequence to reject stale/replayed updates. Do not queue an unbounded backlog while the TV is suspended.

### Weak-TV browser fallback

Receiver startup must feature-detect WebGL/WebGL2, shader/texture limits, memory pressure signals where available, viewport and input capabilities. The browser is not assumed to support WebXR.

Quality tiers:
- **Full:** full Lens geometry and normal effects.
- **Reduced:** capped pixel ratio, lower object detail, reduced post-processing, no expensive shadows/bloom, fewer simultaneous labels/particles.
- **Minimal:** static/low-motion semantic object presentation, limited camera controls, selected-object focus and status. No expensive continuous animation.
- **Unsupported:** clear compatibility explanation and offer Cast/HDMI/external receiver where available. Do not show a false “connected” state.

The receiver should preserve the phone's controller connection if rendering fails. Report receiver render health to the phone and allow the user to stop/retry without changing canonical world state.

### Path B — Google Cast

- Use the official Cast Sender SDK and a registered Custom Web Receiver for the full Lens experience; the Default Media Receiver is not a substitute for a custom interactive world receiver.
- Google documents Android, iOS and web senders, plus Web and Android TV receiver options. Sender/receiver platform support and same-network requirements must be verified for each device combination.
- Cast device discovery is platform-managed. Do not add a PC discovery listener or custom SSDP/mDNS service.
- Use the Cast session as the transport and receiver launch mechanism; bind it to the same M1 session contract and short-lived receiver authorization. Do not put persistent secrets in receiver JavaScript.
- Cast and QR relay must enter the same receiver bootstrap, world identity/version, ViewContext and command authorization layer.

### Measurable tap definition

Count deliberate user actions from the already-open Lens screen until the real world is visibly rendered on the TV. Count a device-picker selection as a tap. Exclude TV remote navigation only when reporting the phone's tap count, and report it separately.

| Path | First-use phone taps | Repeat-use phone taps | Other actions |
|---|---:|---:|---|
| QR, TV-displayed QR scanned by phone | 2: Connect display, Scan/Join | 1: Scan/Join if the TV receiver is already open | TV browser must first be opened and receiver page loaded |
| Owner-requested phone-displayed QR | 1: Show pairing QR | 1: Show pairing QR | TV must scan it or use remote URL/code entry; not universal |
| Cast, no preferred receiver | At least 2: Cast, select TV | At least 2 unless OS/platform retains a target and exposes direct reconnect | Native picker/OS confirmation may add an interaction |
| Cast, one remembered/preselected receiver and active receiver | 1: Cast/Connect | 1: Cast/Connect | Only if the platform API and device state permit direct launch without a chooser |

**One-tap promise:** define as exactly one deliberate tap on the Lens screen to a visible, independently rendered world on a previously paired, remembered receiver that is online and eligible. First-time discovery and receiver selection are onboarding, not counted as one-tap repeat launch. If the Cast SDK requires a device picker, report the actual extra selection; do not market that flow as one tap.

### Capability matrix additions

| TV class | QR/WSS browser route | Cast route | Required qualification |
|---|---|---|---|
| Samsung Tizen 2026 (Chromium M130) | Promising; WebSocket and WebGL feature probes required | Only if the specific model has a compatible Cast receiver | Physical model test |
| Samsung Tizen 2025 (Chromium M120) | Promising; test WebGL limits and memory | Model-dependent | Physical model test |
| Samsung Tizen 2024 (Chromium M108) | Candidate; reduced tier likely needed for complex scenes | Model-dependent | Physical model test |
| Samsung Tizen 2023 (Chromium M94) | Candidate; reduced/minimal tiers and runtime probes | Model-dependent | Physical model test |
| Samsung Tizen 2022 (Chromium M85) | Compatibility uncertain for modern bundle/features; feature probe and fallback required | Model-dependent | Physical model test |
| Samsung Tizen 2021 and older | Do not assume full receiver compatibility; minimal fallback or external device | Model-dependent | Exact model/browser test |
| LG webOS | Browser-dependent; verify WebSocket, WebGL/WebGL2, ES modules and memory on exact model | Model-dependent | Exact webOS/model test |
| Google TV / Android TV with browser | Candidate if browser can run receiver page and WebGL | Cast-enabled models can use Cast receiver | Exact model and receiver test |
| Roku TV | Do not assume general-purpose browser receiver availability | Do not assume Google Cast | Separate platform app/adapter or external device |
| Apple TV | Do not assume a general-purpose Safari receiver app | AirPlay is a separate future adapter, not Google Cast | Separate adapter/device test |
| Fire TV | Browser/app-dependent; exact browser and WebGL test | Do not assume Google Cast | Exact model/browser test |

Samsung engine versions above are from Samsung's published Web Engine Specifications. They are not proof of maTumbo receiver compatibility. Other platform rows are planning classifications, not verified support claims.

### Acceptance test additions

- QR and Cast both open the same receiver application and world identity/version.
- Phone remains the presenter/controller; TV has an independent camera/view.
- Relay outage leaves the TV in a safe read-only disconnected state and does not corrupt canonical world state.
- Expired, replayed, wrong-session and revoked commands are rejected.
- Weak TV is downgraded to reduced/minimal or marked unsupported without dropping the phone session.
- Measure p50/p95 command-to-visible latency on real devices and record Wi-Fi/network conditions.
- Record actual phone tap count and TV remote actions for first-time and repeat pairing.
- Verify no new PC listener, custom discovery daemon, exposed Docker, unauthenticated WebSocket, Tailscale Cast routing or persistent receiver credential.
