# Cast + XR Wave 1 — M0 trace and M2B preparation

**Baseline:** `carltheghost/matumbo-living-reality-demo` at `553163f62f09c1750b24da94bb35526958cf4712`  
**Status:** M0 source trace + M2B Cast sender/receiver transport implementation. Lens Stage rendering and the first genuine phone-to-TV demonstration remain M3. No physical device or deployment claim is made.

## 1. M0 source trace findings

### 1.1 Repository entry point and renderer composition

The repository's browser application entry is root `index.html`, whose application module is `src/main.js`. The `src/main.js` bootstrap imports and composes:

- `src/core/demo-projection.js` — `createLivingRealityProjection`, the local canonical projection source;
- `src/projections/device-projection.js` — `createDeviceProjection` and `readBrowserProjectionPreferences`;
- `src/render/projection-session.js` — `createProjectionSession`;
- `src/render/reality-assembly.js` — `createRealityAssembly`;
- `src/render/immersive-session.js` — `createImmersiveSession` (imported by the bootstrap).

The bootstrap constructs the Three.js scene, camera, renderer and `OrbitControls`. `reality-assembly.js` owns the Reality Lens scene assembly, selection/focus surfaces, camera controls and its `open`/`close` lifecycle. `reality-lens-engine.js` supplies spatial grouping, funnel layout, focus and object-response calculations. `projection-session.js` is an immutable read-only composition seam; it explicitly says domain modules remain state owners.

### 1.2 Exact screenshot panel: not located

Searches of the baseline repository for the exact card heading and action labels — `WORLD PROJECTION`, `Project in this window`, `Open Reality Lens`, `Inspect the world`, and the `Browser only` wording — did not identify a source component that emits the screenshot's exact card.

The repository does contain adjacent but different surfaces:

- `index.html` contains a Reality Lens entry affordance and the main application shell;
- `src/render/device-projection.js` implements a Device Projection console;
- `src/projections/device-projection.js` builds local display metadata;
- `src/render/reality-assembly.js` implements the Reality Lens spatial scene;
- `src/render/projection-session.js` exposes the read-only projection-session snapshot.

None of those inspected source files establishes that it produces the screenshot's specific `WORLD PROJECTION — Lens` card or its three exact actions. The card's hosting application, component identity, and source of the Browser-only sentence therefore remain **not verified**. I cannot conclude that it lives outside this repository: failure to locate it in the searched baseline is not proof of an external origin.

The supplied live Lens and Foundry URLs could not be opened in the available browser/web context during this trace. No live page DOM, deployment manifest, source map, hosted application project identifier, or route-to-component mapping was available. Consequently, the hosting application and the exact hosted production entry point for that screenshot remain **not verified**.

No Browser-only limitation text was changed.

### 1.3 Three displayed actions and limitation

| Screenshot item | Repository finding |
|---|---|
| `Project in this window` | Exact action label/callback not located |
| `Open Reality Lens` | Exact card action not located; the repository separately has Reality Lens navigation/assembly |
| `Inspect the world` | Exact action label/callback not located |
| `Browser only. No casting, projector hardware or XR.` | Exact sentence not located in the searched repository source |

No action is described here as connected or working on the basis of its label alone.

### 1.4 XR production call graph

`src/render/immersive-session.js` exports `createImmersiveSession`. It owns a WebXR session lifecycle, configures the supplied renderer's XR manager, reuses the supplied scene/camera/targets, creates controller ray targets, and provides `start`, `supports`, `reset`, `destroy` and `getSnapshot`.

Correction from the initial trace: `src/main.js` does more than import this controller. It instantiates `createImmersiveSession` with the canonical `THREE`, renderer, scene, camera, OrbitControls and raycast targets (around line 9001), then registers the `person-studio:enter-vr` event to call `immersiveSession.start('immersive-vr')` (around line 9223). `src/render/person-studio.js` emits that event from its explicit XR control. The production VR entry path therefore exists in source. Physical Quest acceptance and the screenshot panel's XR action wiring remain **not verified**. The unit tests are in `tests/immersive-session.test.mjs` and `tests/immersive-media.test.mjs`.

The verified bootstrap call graph is:

`index.html` → `src/main.js` → canonical projection + device metadata → Three.js scene/renderer/OrbitControls → Reality Assembly + projection session + instantiated ImmersiveSession → explicit Person Studio VR event → `immersiveSession.start('immersive-vr')`.

This establishes a production VR call path in source, not successful WebXR operation on a physical headset.

### 1.5 Exact baseline files

All links below are pinned to the approved baseline commit.

- [`index.html`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/index.html)
- [`src/main.js`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js)
- [`src/render/reality-assembly.js`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/reality-assembly.js)
- [`src/domains/reality-lens-engine.js`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/domains/reality-lens-engine.js)
- [`src/render/projection-session.js`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/projection-session.js)
- [`src/projections/device-projection.js`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/projections/device-projection.js)
- [`src/render/device-projection.js`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/device-projection.js)
- [`src/render/immersive-session.js`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/immersive-session.js)
- [`tests/immersive-session.test.mjs`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/tests/immersive-session.test.mjs)
- [`tests/immersive-media.test.mjs`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/tests/immersive-media.test.mjs)
- [`docs/DEVICE_PROJECTION.md`](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/docs/DEVICE_PROJECTION.md)

## 2. M2B Cast sender and Web Receiver implementation

M2B now contains executable sender/receiver adapters. They are dependency-injected against Elisa's evolving SessionContract and Eli's ViewContext APIs so parallel M1 changes can be incorporated without cloning either authority module. The receiver fails closed if the SessionContract dependency is unavailable. The fixture remains a test-only scenario inventory, not a substitute for either M1 contract.

### 2.1 Sender runtime — `src/cast/cast-sender.js`

- Use the Google Cast sender SDK as the primary TV transport, with platform-managed discovery of the selected receiver.
- Sender requests a Cast session only after an explicit user gesture and user-selected receiver.
- Sender binds the receiver to an authenticated, short-lived application presentation session using the frozen M1 handshake.
- The Cast SDK session is transport/session plumbing, not maTumbo authorization. App-level receiver binding must still verify authorization, pinned world identity/version, replay protection, expiry, revocation and session isolation.
- Presentation API is a secondary browser capability path, not a custom discovery fallback.
- Do not add SSDP/mDNS discovery code, a PC listener, a TV-to-PC WebSocket, or any new inbound endpoint.

### 2.2 Web Receiver runtime — `src/cast/cast-receiver.js` and `receiver/cast/`

- Receiver is a separately hosted HTTPS Web Receiver application, not a route served from Tumbo's PC.
- The receiver shell owns only its current presentation connection, transient binding state, renderer mount/unmount and status reporting.
- It loads the actual Lens Stage in M3; a placeholder screen or static mock is not a successful cast milestone.
- It receives only presentation-safe data and permitted view commands. It does not receive owner credentials, wallet authority, private control panels or unrestricted world-edit capability.
- Receiver JavaScript contains no persistent secrets, API keys, long-lived bearer tokens or private keys. Short-lived binding material is memory-only and must not be persisted to local/session storage, IndexedDB, URLs, logs or analytics.

### 2.3 Rendering integration seam

The receiver must render the canonical world through the existing Three.js scene/rendering architecture. M2B must not invent a second world model or renderer. The future adapter boundary is:

1. receive authenticated presentation envelope;
2. validate session/world binding against M1;
3. subscribe to the canonical presentation snapshot/update interface;
4. apply presenter camera updates or retain independent receiver camera according to the M1/M3 mode;
5. mount the existing Lens Stage renderer;
6. release subscriptions and transient binding state on disconnect, expiry, revocation or receiver teardown.

No final property names or wire schema are frozen here; those belong to M1.

### 2.4 Test presentation adapter — `src/cast/test-presentation-adapter.js`

The test adapter is in-memory and deterministic. It checks pinned world identity, read-only attach, snapshot binding, monotonic ViewContext revisions, selection and detach. It has no network access, Google Cast discovery, production session, canonical world mutation, or claim of TV support.

### 2.5 Pairing and lifecycle scenarios

The fixture enumerates approved/denied receiver binding, replayed handshake, wrong-world/session isolation, expiry, revocation, disconnect, reconnect requiring fresh authentication, test-adapter-only rendering, receiver secret storage prohibition, PC listener prohibition, and Cast/Tailscale separation.

Expected lifecycle behavior:

- Pair only the explicitly selected receiver after authenticated approval.
- Reject repeated/replayed handshake material without changing session state.
- Reject a receiver attempting to access another session or world.
- Expired or revoked sessions fail closed; no grace-period authority is implied.
- Disconnect detaches the receiver but does not destroy or mutate the canonical world.
- Reconnect requires a fresh authenticated binding; never silently reuse an expired or revoked binding.
- A receiver cannot issue world mutations under the read-only default.

### 2.6 Non-negotiable security constraints

- No new PC listening port.
- No custom SSDP/mDNS discovery daemon on the PC.
- No exposed Docker daemon/socket.
- No unauthenticated TV-to-PC WebSocket.
- No persistent credentials in receiver JavaScript or browser storage.
- No Cast traffic routed into Tailscale.
- Only platform-managed phone-to-selected-receiver discovery.
- Any future design requiring a PC listener is rejected and redesigned before implementation.

## 3. Parallel M1 compatibility and acceptance gates

M1 is developed in parallel. The Cast adapters consume the exact `createSessionContract` interface, including the final receiver acknowledgement now present in Elisa's draft, and optionally consume Eli's `viewContextApi` functions plus a world-version-pinned object index. No local duplicate of SessionContract or ViewContext is created. Integration review found a current M1 draft defect: `issueSession` references `binding` but omits it from its input destructuring. Elia reported this on PR #206 (comment 7405057299); the Cast sender already supplies the required binding and the receiver validates it. The real-M1 interoperability test remains skipped until the M1 module lands and this contract defect is corrected.

1. Sender issues a one-receiver `google-cast` session and transfers the one-time pairing secret only over the selected Cast SDK custom-message channel.
2. Receiver imports the grant, proves possession, verifies the owner proof, creates the final receiver acknowledgement; owner verifies that acknowledgement before it can issue commands.
3. Commands pass SessionContract HMAC, pinned receiver/world, role permission, sequence and replay checks.
4. ViewContext snapshots/updates are validated against the pinned world version when the ViewContext module and object index are supplied.
5. Expiry, revocation, sender disconnect and explicit reconnect clear transient state; reconnect requires a new receiver binding and handshake.
6. Focused CI and source guards prove no forbidden listener, custom discovery, Docker exposure, unauthenticated socket, persisted receiver secret or Tailscale route was introduced.
7. M3 connects the receiver to Lens Stage and demonstrates the first genuine independently rendered TV world. A placeholder is not accepted.

## 4. Runtime setup and remaining external prerequisites

- Sender loads Google's Web Sender SDK dynamically and requires a registered Custom Web Receiver application ID supplied by the host configuration. No application ID is invented or committed.
- Receiver is a separate HTTPS Custom Web Receiver at `receiver/cast/index.html`; it loads Google's CAF Web Receiver SDK and the same-origin SessionContract module.
- Google Cast SDK owns discovery and explicit receiver selection. The application adds no SSDP/mDNS discovery daemon.
- The Web Receiver requires registration and hosting in the Google Cast developer console. Those account-side steps are not performed by this PR.
- The sender host must call `initialize()` before the user gesture and call `connect()` directly from an explicit user gesture. Reconnection is a new explicit pairing, not a silent reuse of credentials.
- The actual canonical Three.js renderer is mounted only by the M3 Lens Stage adapter. Until that adapter is supplied, the receiver reports authenticated transport only and never claims a genuine presentation.

## 5. Tumbo's BOTH-path verdict — QR primary, Cast fast path

Both paths are approved. QR/browser relay is the universal primary path because it works on a TV/projector with a modern browser and does not require Cast registration. Google Cast remains the accelerated path for compatible Cast devices. Both paths terminate at the same canonical Lens Stage and use the same SessionContract, ViewContext and read-only renderer adapter. No second world renderer is created.

### Path A — QR / hosted relay
- Phone creates presenter/receiver credentials and an independent E2E key locally. It sends only credential hashes to the hosted Worker after existing maTumbo owner authentication.
- The Worker creates a ten-minute Durable Object room. The QR carries the TV join credential and E2E key in the URL fragment, not the HTTP request.
- Phone and TV initiate outbound WSS connections. The relay stores hashes and forwards AES-GCM ciphertext only; it does not listen on the user's PC or receive the E2E key.
- Both sides use Elisa's SessionContract with endpoint `presentation-api` and binding `{ method: "qr-relay", assurance: "ephemeral-key-possession", relayAudience: room }`.
- TV loads `/lens/receive`, which must be routed to the canonical maTumbo app entry. `src/presentation/qr-lens-bootstrap.js` starts the QR receiver against the already-mounted `__MATUMBO_LENS_STAGE_ADAPTER__`. The Three.js renderer is reused, not forked.
- Same QR destination is used for a projector browser.

### Path B — Google Cast fast path
- One visible maTumbo action calls the Cast SDK from the user's gesture. The SDK launches/joins the registered Custom Web Receiver.
- If a previously selected compatible route can be used, this can feel like one tap. Otherwise Google's Cast picker requires a receiver choice; maTumbo cannot guarantee silent one-tap selection on every device/browser.
- Custom Web Receiver registration and HTTPS hosting are one-time setup. Google's official registration guide requires a registered Custom Receiver and application ID; sender uses the ID to launch it.
- If Cast is unsupported, unavailable, canceled, times out, or fails authentication, tear down the Cast grant and present the QR route immediately. If QR is unavailable, show the TV browser URL and manual pairing instructions.
- Do not use the unregistered Default Media Receiver for the Lens Stage: Google's Default Media Receiver is intended for standard media playback and does not provide maTumbo's custom world-rendering UI.

### Shared M3 renderer
Both transports inject the same `__MATUMBO_LENS_STAGE_ADAPTER__`. M3 owns mounting that adapter around the existing canonical Three.js scene/camera/controls, applying the initial ViewContext snapshot and ordered updates, selection, reduced-motion/device LOD, and detaching on expiry/revocation/disconnect. M2B now contains the QR relay client, Cloudflare Worker/DO source, E2E AES-GCM/HKDF codec, SessionContract bridge and canonical-route bootstrap seam. Worker deployment, owner-auth verifier binding, actual host route wiring and physical TV/projector demonstration remain unverified.

## 6. Scope and evidence boundary

This PR implements the Cast sender API, Web Receiver lifecycle, authenticated handshake integration, command authorization, ephemeral pairing, revocation/expiry/disconnect behavior, ViewContext validation seam, in-memory test adapter, receiver shell, focused tests and CI workflow. It does not implement the M3 Lens Stage renderer adapter, the screenshot panel integration, Google Cast developer-console registration, receiver hosting/deployment, or physical-device testing. No Browser-only limitation copy is changed. No genuine phone-to-TV demonstration, physical TV, projector, or Quest claim is made.
