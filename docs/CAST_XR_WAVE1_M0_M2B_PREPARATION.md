# Cast + XR Wave 1 — M0 trace and M2B preparation

**Baseline:** `carltheghost/matumbo-living-reality-demo` at `553163f62f09c1750b24da94bb35526958cf4712`  
**Status:** preparation only. No Cast receiver, sender, production session, discovery, XR wiring, UI change, or deployment is implemented by this change.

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

`src/main.js` imports `createImmersiveSession`, but a search of the production source at the pinned baseline found no production invocation or `start()` call. The located invocations are in tests, including `tests/immersive-session.test.mjs` and `tests/immersive-media.test.mjs`. Thus the controller exists and is unit-tested, but production activation is **not established**.

The production bootstrap call graph that is verified at source level is:

`index.html` → `src/main.js` → canonical projection + device metadata → Three.js scene/renderer/OrbitControls → Reality Assembly + projection session.

The XR branch currently stops at the imported controller module; no verified production bootstrap edge creates and exposes it.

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

## 2. M2B preparation design — not an implementation

M2B is blocked on M1 freeze. This section specifies seams and test scenarios only. The fixture file is explicitly versioned `v0`, marked fixture-only, and is not a substitute for Elisa's SessionContract or Eli's ViewContext.

### 2.1 Sender design

- Use the Google Cast sender SDK as the primary TV transport, with platform-managed discovery of the selected receiver.
- Sender requests a Cast session only after an explicit user gesture and user-selected receiver.
- Sender binds the receiver to an authenticated, short-lived application presentation session using the frozen M1 handshake.
- The Cast SDK session is transport/session plumbing, not maTumbo authorization. App-level receiver binding must still verify authorization, pinned world identity/version, replay protection, expiry, revocation and session isolation.
- Presentation API is a secondary browser capability path, not a custom discovery fallback.
- Do not add SSDP/mDNS discovery code, a PC listener, a TV-to-PC WebSocket, or any new inbound endpoint.

### 2.2 Web Receiver shell design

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

### 2.4 Test presentation adapter

The M2B test adapter is in-memory and deterministic. It simulates sender, receiver and lifecycle events without network access, Google Cast discovery, a real receiver, a production session, or a claim of TV support. It is suitable for contract-fixture tests and later adapter conformance tests after M1 freezes.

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

## 3. M2B acceptance gates after M1 freeze

1. Elisa and Eli freeze SessionContract v1 and ViewContext schemas with passing tests.
2. Sender and receiver adapters implement only those frozen interfaces.
3. Test adapter passes handshake, replay, isolation, expiry, revocation, disconnect and reconnect conformance tests.
4. Static/security checks prove no forbidden listener, discovery daemon, Docker exposure, unauthenticated socket, persisted receiver secret or Tailscale route was introduced.
5. Receiver shell can mount/unmount a test adapter without claiming a genuine cast.
6. M3 then connects the receiver to Lens Stage and demonstrates a real independently rendered TV world. A placeholder is not accepted.

## 4. Scope and evidence boundary

This PR adds documentation and test-only scenario fixtures. It does not implement Cast SDK calls, Web Receiver runtime, a pairing backend, network transport, receiver deployment, Lens Stage, ViewContext, SessionContract, XR activation or production UI. No Browser-only limitation copy is changed. No physical TV/projector/Quest claim is made.
