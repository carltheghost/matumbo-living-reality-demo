# maTumbo Google Cast transport

## Runtime pieces

- `src/cast/cast-protocol.js`: bounded versioned custom-message envelope and ephemeral endpoint identity.
- `src/cast/cast-sender.js`: browser sender SDK loader, platform-managed receiver selection, authenticated offer/handshake, command sending, revoke and disconnect.
- `src/cast/cast-receiver.js`: Web Receiver message admission, receiver/session binding, handshake, command authorization, revocation and renderer lifecycle seam.
- `receiver/cast/index.html` + `receiver-entry.js`: separately hosted HTTPS Custom Web Receiver application shell.

The Web Sender SDK and Web Receiver CAF are loaded from Google's published SDK URLs. Google Cast owns device discovery and the selected receiver connection. maTumbo adds an authenticated application session on the selected Cast custom-message channel.

## Sender integration

The host application must provide a registered Cast Web Receiver application ID (public application identifier, not a secret), the authenticated owner identity, the canonical world provider, Elisa's M1 `createSessionContract` factory, and (once available) Eli's `viewContextApi` plus a world-version-pinned object index provider.

`createCastSender` is dependency-injected so this feature branch can develop in parallel with the M1 contract branch. The production host passes the exact `createSessionContract` export from `src/contracts/session-contract.js`; it must not implement a second auth system.

Call `initialize()` during host setup, then call `connect()` directly from an explicit user gesture. `worldProvider` is called once to pin the world identity/version and again with `{ phase: "presentation", session, receiverId }` to obtain the compact ViewContext snapshot after the session is issued. The snapshot must be pinned to that exact session/world/version. Do not send the full world graph through the command channel. The Google Cast SDK owns receiver discovery and user selection. The sender uses page-scoped auto-join so a page reload cannot silently resurrect an old ephemeral grant; a reconnect is an explicit new pairing. Do not enumerate devices or build custom SSDP/mDNS discovery.

## Receiver hosting

Register and host `receiver/cast/index.html` as a Custom Web Receiver HTTPS application in the Google Cast developer console. Configure the resulting application ID in the sender host. No receiver application ID is fabricated in this repository.

The receiver loads Elisa's SessionContract dynamically from the same hosted application origin. It generates a fresh in-memory receiver identity on each receiver process start. The pairing secret is transferred only through the selected Cast SDK channel and imported into the endpoint-local contract; it is not stored in browser storage, URL, source, logs or analytics.

## M2B versus M3

M2B now implements the sender/receiver transport and authenticated session lifecycle. It deliberately does not render a fake scene or claim that a placeholder is a successful cast.

M3 supplies `globalThis.__MATUMBO_LENS_STAGE_ADAPTER__` before the receiver entry starts. The adapter must mount the existing canonical Three.js Lens Stage, accept the authenticated version-pinned snapshot, apply authorized ViewContext updates and detach on expiry/revocation/disconnect. Until that adapter exists, the receiver reports authenticated transport only; it does not claim a genuine phone-to-TV world presentation.

## Security boundaries

No PC listener, custom discovery daemon, PC WebSocket, Docker exposure, persistent receiver credential, Tailscale route, world-edit permission or mission-execution permission is introduced. SessionContract v1 remains the sole owner of ephemeral grant, HMAC handshake, command authorization, replay fence, expiry and revocation semantics.


## Both presentation roads

maTumbo exposes one user action, **Project to TV**, through `src/presentation/dual-path.js`. The controller attempts Cast first when initialized and falls back to QR/browser relay on unsupported device, no receiver, picker cancellation, timeout or authentication failure. If the relay also fails, the UI offers a manual browser URL. The primary universal path is QR/browser relay; Cast is the accelerated path.

### QR / projector path

- `src/presentation/relay-client.js`: creates client-side credentials, creates a room using only SHA-256 credential hashes, builds the TV QR URL, and opens outbound WSS.
- `src/presentation/relay-protocol.js`: versioned bounded opaque envelope and URL-fragment parser.
- `src/presentation/relay-session.js`: same SessionContract handshake, presentation commands and read-only Lens Stage adapter boundary for QR transport.
- `src/presentation/qr-lens-bootstrap.js`: starts the TV receiver only on `/lens/receive` and reuses `__MATUMBO_LENS_STAGE_ADAPTER__` supplied by the canonical app.
- `services/presentation-relay/worker.js`: hosted Worker + Durable Object room broker; no PC listener. Deployment and the existing maTumbo owner-auth verifier binding are external setup.

The relay path uses E2E AES-256-GCM/HKDF. The phone generates the separate E2E key locally; it is carried only in the QR URL fragment and never sent to the relay. The Worker sees the one-time relay credentials only during the TLS-authenticated socket handshake and stores their hashes, not the raw values. Presentation envelopes are ciphertext-only at the relay.

### Shared rendering

Cast and QR both inject the same `__MATUMBO_LENS_STAGE_ADAPTER__`. M3 must mount the canonical Three.js Lens Stage once and implement the adapter contract for `attach`, `acceptSnapshot`, `applyViewUpdate`, `selectObject`, and `detach`. Neither transport is allowed to create a second world or renderer.

### Cast one-tap limitation

The sender's user gesture calls the Cast SDK session request directly. If a route is already available/selected and the platform permits it, this can feel like one tap. When Google presents its receiver chooser, the user must select a device. No application can promise a universal one-tap bypass of that platform selection. The sender uses Google's documented `ORIGIN_SCOPED` auto-join policy.
