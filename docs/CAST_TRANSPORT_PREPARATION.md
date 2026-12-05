# Cast transport implementation — Wave 2

Base: `553163f62f09c1750b24da94bb35526958cf4712`.

Status: M2B transport and receiver shell implemented on `elias/cast-transport-prep-2026-12-04`. This is not the first genuine phone-to-TV demonstration; that remains M3 after Lens Stage integration. The receiver shell renders an explicit connected-session status, not the canonical 3D world.

## Runtime components

- `src/render/cast-transport.js`
  - `loadGoogleCastSenderSdk()`: on-demand loader for the official Google Cast sender SDK. Call from an explicit user action.
  - `createCastSender()`: CastContext session lifecycle, sender hello, receiver challenge, receiver-bound handshake, read-only session acceptance, snapshot/update publication, expiry, disconnect and fresh reconnect.
  - `createCastReceiver()`: CAF receiver message bus, senderId binding, per-sender challenge/session isolation, handshake validation, world snapshot/update validation, monotonic view revisions, expiry and revocation.
- `services/vivo/web/cast-receiver/index.html`: standalone CAF Web Receiver shell using the official receiver SDK.
- `services/vivo/web/cast-receiver/receiver.js`: boots the receiver transport and renders a read-only connection receipt. It deliberately does not create a duplicate canonical world.
- `tests/cast-transport.test.mjs`: sender/receiver protocol, session lifecycle and security tests.
- `tests/cast-transport-preparation.test.mjs`: provisional contract and architecture tests.
- `tests/fixtures/cast-transport/messages.v1.json`: synthetic fixture vectors.

## Platform and trust model

The phone discovers and selects receivers through the official Google Cast sender SDK. The registered receiver application is launched by the Cast platform. The receiver receives messages from the CAF namespace bus with a platform-supplied `senderId`; it binds a one-time nonce challenge and a short-lived application session to that sender identity and its own ephemeral receiver instance ID.

**Trust qualification:** this is a Cast-platform-session-bound authenticated handshake, not independent end-to-end cryptographic authentication. The Cast platform establishes the sender/receiver transport context. The application protocol binds messages to that context and rejects replay, receiver substitution, session substitution, expiry and revocation. It does not claim protection against a compromised Cast platform or a malicious receiver application controlled by the same platform session.

No shared long-lived secret is embedded in sender or receiver JavaScript. The receiver application ID is a public Cast identifier, not a credential.

## Secondary Presentation API route

The primary implementation in this wave is Google Cast SDK + CAF Web Receiver. The existing phone projection file `services/vivo/web/phone/projection.mjs` can invoke Android OS projection or call `PresentationRequest.start()`, but it does not implement this Cast protocol's receiver-bound handshake and synchronized ViewContext. It must not be described as a completed independent maTumbo presentation.

The secondary adapter should use the same envelope, pinned world/version, one-time challenge, session expiry/revocation and ViewContext snapshot/update semantics over a genuine `PresentationConnection`. It must be capability-detected and user-initiated. It must not create a PC listener, custom LAN discovery service, or an unauthenticated TV-to-PC socket. That Presentation API adapter is not implemented by this Cast-focused change and remains a separate follow-up.

## Message lifecycle

1. Sender SDK requests a Cast session from an explicit user gesture.
2. Sender attaches to the selected Cast session and sends `sender.hello` with the pinned world identity/version and presenter identity.
3. Receiver creates a fresh receiver-bound challenge and one-time nonce for the platform senderId.
4. Sender replies with `sender.handshake`, including the challenge, fresh session ID, pinned world/version, presenter and `world.read` only.
5. Receiver validates the challenge, receiver instance, sender-bound state, pinned world, presenter, permission set and expiry, then sends `session.accepted`.
6. Sender sends one `world.snapshot`, followed by strictly increasing `world.update` messages.
7. Receiver validates receiver/session/world/presenter binding and monotonically increasing `viewRevision` before notifying the presentation consumer.
8. Disconnect, sender departure, receiver stop, expiry or explicit revocation removes the session capability.
9. Reconnect requires a new Cast session, challenge, nonce and session ID. Previous capabilities are not resurrected.

## View update shape

Each snapshot/update contains the minimum shared ViewContext fields:

- `world.worldId` and `world.worldVersion`
- `presenterId`
- `cameraAuthority`
- `cameraMode`
- `viewRevision`
- `selectedObjectId`
- optional finite camera position/target/FOV

The initial grant is exactly `world.read`. No object mutation, arbitrary command, provider access or private-PC operation is accepted.

The sender retains the latest view while disconnected and sends a fresh snapshot after a new receiver handshake. Revisions must increase; stale or duplicate updates are rejected.

## Security boundary

- No new PC listening port or PC-hosted Cast relay.
- No custom SSDP/mDNS discovery daemon on the PC.
- No exposed Docker daemon or management interface.
- No unauthenticated TV-to-PC WebSocket.
- No Cast traffic routed into Tailscale or private PC services.
- No persistent receiver credentials in JavaScript, receiver storage or public assets.
- No broad LAN firewall exception.
- No receiver-originated arbitrary commands.
- Discovery is platform-managed from the phone to the explicitly selected receiver only.

The transport source contains no socket/server implementation. Tests scan the sender and receiver source for PC listener, custom discovery and PC WebSocket server primitives. If deployment requires a PC listener, reject and redesign.

## Receiver registration and deployment requirements

The receiver application is not automatically registered by this repository change. Before a genuine Cast session can launch:

1. Register a custom Web Receiver application in the Google Cast developer console.
2. Configure its receiver URL to the HTTPS-hosted `services/vivo/web/cast-receiver/index.html`.
3. Supply the resulting public receiver application ID to `createCastSender({ receiverApplicationId, ... })`.
4. Load the official sender SDK through `loadGoogleCastSenderSdk()` from the explicit Cast button action.
5. Integrate sender publication with the canonical Reality Lens ViewContext during M3.

No receiver application ID, Google account setting, hosted deployment or physical television was changed by this PR. Do not hardcode a guessed application ID.

## Verification status

Automated coverage is present for:
- message envelope and size validation;
- sender session and handshake lifecycle;
- receiver challenge and sender binding;
- pinned world identity and read-only permissions;
- initial snapshot and monotonic updates;
- stale update rejection;
- replay and receiver substitution rejection;
- cross-sender/session isolation;
- idle session expiry and revocation;
- disconnect and fresh reconnect;
- official SDK script URL;
- no-PC-listener / no-custom-discovery / no-PC-WebSocket source boundary;
- receiver shell secret absence.

CI status must be taken from completed GitHub Actions runs for the PR head. No physical TV, projector, or headset claim follows from unit tests. The M3 acceptance gate is still the first genuine phone-to-TV demonstration with the canonical Lens Stage rendering independently on the receiver.


## Dual-path product decision — December 4, 2026

Both transports are supported over the same canonical world and ViewContext.

- Preferred one-tap route: Google Cast when the Cast SDK reports an available receiver.
- Universal browser route: QR + hosted WSS relay when Cast is unavailable, unsupported, or explicitly selected as a fallback.
- Projectors use the browser receiver URL as the universal path; Cast-compatible projectors may use the Cast route.

### One-time Google Cast setup

1. Register one custom Web Receiver application in the Google Cast developer console.
2. Host `services/vivo/web/cast-receiver/index.html` and its module dependencies at a stable HTTPS URL.
3. Register the exact HTTPS origin and receiver URL in the Cast developer console.
4. Put the returned public receiver application ID in deployment configuration. It is not a secret.
5. Load the official sender SDK on demand and initialize the CastContext with that ID.
6. Test on a real Cast device and verify the registered receiver URL loads. This setup has not been performed by this PR.

### Per-use one-tap flow

1. User taps **Show on TV** once.
2. Sender checks the Cast SDK's current availability state and requests the platform receiver chooser as part of that gesture.
3. If the user has an authorized/default receiver and the platform supports the configured auto-join policy, the SDK may connect without another selection. Otherwise the platform chooser appears; an additional device-selection tap may be required.
4. Cast platform launches the registered Web Receiver.
5. Sender and receiver perform the receiver-bound challenge/handshake and exchange the initial read-only world snapshot.
6. Lens Stage integration in M3 renders the canonical world independently on the TV.

A literal guaranteed one-tap experience cannot be promised on every device: first-use permissions, receiver selection, platform UX and availability can require additional interaction. The product should use one prominent action and minimize prompts, not claim to bypass platform consent.

### Fallback chain

1. If Cast is available, start Cast.
2. If discovery returns no receiver, the user remains on the phone and the same action offers **Show QR instead**.
3. Phone creates a short-lived hosted relay room and displays a QR for the HTTPS Lens Stage receiver URL.
4. TV scans/opens the QR, joins the relay with a one-time receiver capability, and receives the canonical Lens Stage view.
5. If the relay is unavailable, show a recoverable connection error and preserve the phone session. Do not silently fall back to phone screen mirroring and call it casting.

The QR relay is not yet end-to-end usable: the client adapter and hosted service contract are present, but a relay backend, QR encoder/UI, Lens Stage sender/receiver integration and physical TV/projector acceptance remain outstanding.
