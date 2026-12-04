# SessionContract v1 — M1 specification

**Status:** Wave 1 implementation proposal, PR-only  
**Owner:** Elisa  
**Base:** `main` at `553163f62f09c1750b24da94bb35526958cf4712`  
**Boundary:** authorization only; no transport, discovery, renderer, canonical world store, or settlement authority.

## 1. Responsibility split

- **SessionContract** answers who may perform a named action, against which pinned session, receiver, world identity and version.
- **ViewContext** describes the presentation snapshot and updates that are shared. Eli owns that interface.
- **Canonical SIMFABRIC/world state** remains owned by the existing world/domain systems.

SessionContract does not become a second world owner. It never edits world objects or persists presentation state.

## 2. Identity and binding

The normative public record schema is `schemas/matumbo.session-contract.v1.schema.json`. A v1 public session carries:

- schema and protocol version;
- random session ID;
- canonical world ID and pinned world version;
- owner identity;
- exactly one paired receiver identity;
- endpoint kind;
- path-specific binding method and assurance level;
- receiver role and explicit permission set;
- issue and expiry timestamps.

A receiver must reject an import unless the receiver identity matches exactly. A session cannot be transferred to another receiver by changing a field.

Supported endpoint labels are `google-cast`, `presentation-api`, `webxr`, `projector`, and `test`. These labels identify the intended presentation endpoint; they do not claim the endpoint exists or is connected.

### One contract, two transport bindings

The same SessionContract v1 permission, world pinning, handshake, command authentication, replay fence, expiry and revocation rules cover both delivery paths. The public schema has one required `binding` object:

- `cast-platform` + `platform-session`: the Cast integration supplies the selected platform receiver/session context. The receiver still completes the SessionContract challenge-response; platform session context is an additional path-specific binding, not a replacement for the contract handshake.
- `qr-relay` + `ephemeral-key-possession` + `relayAudience`: the browser receiver proves possession of the one-time pairing secret and the receiver-local ephemeral key through the same challenge-response. It does not claim hardware attestation. The relay audience is pinned into the session and handshake transcript.

The QR path therefore has a different assurance statement, not weaker command permissions. A QR code is a short-lived pairing bootstrap, not proof of a TV's physical identity. The receiver identity names the paired browser instance, not a serial-numbered TV. The hosted relay must authenticate each outbound connection, scope every message to this session/audience, enforce expiry/revocation, and never trust a receiver-supplied identity without the proof. Pairing payloads are single-use and short-lived; the receiver key is generated locally and held in memory. Do not put a reusable credential in the QR, URL, browser storage or receiver bundle.

Where a TV browser cannot scan the phone-displayed QR, the product needs a one-time short code entered into the phone or a supported scan path; do not pretend every TV has a camera. The phone-to-relay and TV-to-relay connections are outbound. No PC listener, custom discovery daemon, direct TV-to-PC socket or Tailscale Cast route is added.

The Cast path may rely on platform-managed discovery and selected-receiver context for its transport binding. The QR path relies on one-time secret possession plus the authenticated relay audience. In both cases the contract's two-endpoint proof, command HMAC, monotonic sequence, receiver binding and per-session isolation remain mandatory.

## 3. Roles and permissions

V1 role defaults (the table shows defaults, not the full owner-grantable ceiling):

| Permission | Owner | Presenter | Viewer |
|---|---:|---:|---:|
| `view` | yes | yes | yes |
| `controlView` | yes | no | no |
| `independentView` | yes | no | yes |
| `select` | yes | no | no |
| `inspect` | yes | yes | no |
| `editWorld` | no | no | no |
| `executeMission` | no | no | no |

The owner may grant only capabilities within the selected role's ceiling. A viewer may receive narrowly scoped selection or inspection, but cannot receive shared-camera control; use a presenter session for that. A presenter may receive shared-camera control, selection, or inspection explicitly. Canonical edits and mission execution are always denied by SessionContract v1 and require separate authorization systems.

The receiver is a rendering endpoint, not an interactive principal. It does not gain owner, presenter or world-edit authority by receiving a stream.

## 4. Handshake and ephemeral pairing material

1. The owner issues a session for one receiver and receives a one-time pairing secret.
2. The caller transfers the public session and secret only through the platform-authenticated pairing channel selected by the Cast/Presentation integration. SessionContract itself does not transport it.
3. The owner creates a short-lived challenge bound to session ID, world ID/version, owner, receiver and endpoint.
4. The receiver proves possession of the shared ephemeral key using HMAC-SHA-256.
5. The owner verifies the receiver proof and returns its own endpoint proof.
6. The receiver verifies the owner proof and creates an authenticated acknowledgement.
7. The owner verifies that acknowledgement. The receiver may render after step 6; the owner may issue commands only after step 7. This prevents the owner from treating an unacknowledged owner proof as a completed two-way handshake.

The challenge lifetime is at most 30 seconds. Its authenticated transcript binds the role, complete permission set, session issue/expiry timestamps and protocol version as well as the receiver/world identity, preventing a transit edit from escalating a viewer into a presenter. The session lifetime is bounded to 15 minutes by default. Web Crypto is mandatory; missing cryptography fails closed. The imported HMAC key is non-extractable and remains in the endpoint-local contract instance. Pairing secrets must never enter URLs, logs, persistent browser storage, receiver source, or public assets.

The presentation host must check the receiver's local session state and completed handshake before rendering protected session content. A handshake is not a claim that Google Cast, a projector, or a physical headset is connected.

## 5. Command authorization and replay defense

Only the owner endpoint creates v1 presentation commands. Only the bound receiver endpoint authorizes inbound commands.

Each command is HMAC-authenticated and binds:

- session ID and receiver ID;
- pinned world ID and version;
- unique command ID;
- strictly increasing per-session sequence;
- allowlisted action;
- bounded payload.

The receiver checks session validity, handshake completion, receiver binding, world binding, sequence, command ID, action allowlist, permission and command proof before returning an authorization receipt. Rejected commands do not advance the accepted sequence. A command ID cannot be reused. Each session has an independent replay fence with a bounded 1,024-command window.

V1 actions are `view.snapshot`, `view.update`, `view.select`, `view.inspect`, `world.edit`, and `mission.execute`. The last two are explicitly denied by the v1 role ceilings.

The receipt is an authorization decision, not a mutation. The caller still applies only the permitted ViewContext operation; it must not write canonical world state.

## 6. Expiry and revocation

Expiry is checked on every operation. At or after expiry, the endpoint rejects commands and handshake operations.

The owner can revoke locally and create an authenticated, receiver-bound revocation notice. The receiver verifies the notice before clearing its ephemeral key, replay state and handshake state. Duplicate revocation notices are rejected. Transport integrations must also close the platform session when revocation is delivered; this module does not own a network connection.

Unknown, expired, revoked, mismatched, unauthenticated or malformed state fails closed.

## 7. ViewContext coordination contract

Eli's M1 ViewContext remains a separate shared interface. Its minimum agreed fields are:

- `worldId`, `worldVersion`, `sessionId`, `presenterId`;
- `cameraAuthority`, `cameraMode`;
- `viewRevision`;
- `selectedObjectId`;
- camera snapshot data.

Snapshot/update semantics:

- A snapshot is immutable and pinned to the same world/session identity.
- A shared-view update carries an expected `viewRevision`; the next revision must be exactly one greater.
- A stale revision is rejected rather than silently overwriting a newer view.
- `cameraAuthority` is the owner or explicitly authorized presenter.
- `cameraMode` distinguishes shared presenter camera from a viewer's independent local camera.
- Independent-view changes remain local and are not broadcast as presenter updates.
- `selectedObjectId` is presentation selection, not object mutation.
- Every incoming shared update must first pass SessionContract permission and command authentication.

SessionContract does not define or own the camera data shape beyond the pinned identity and permission boundary.

## 8. Security constraints

This module deliberately contains no:

- PC listener, HTTP server, WebSocket server, custom SSDP/mDNS discovery, or network client;
- Docker configuration or exposed service port;
- Cast SDK or Presentation API integration;
- Tailscale routing;
- persistent storage, cookies, local/session storage, IndexedDB, or credential file;
- receiver-side persistent credential or private key.

Device discovery and receiver transport belong to platform-managed phone-to-selected-receiver APIs for Cast, or to the hosted outbound relay for QR pairing. No Cast traffic is routed through Tailscale. No TV-to-PC WebSocket is introduced.

## 9. Verification scope

The focused test file covers authenticated two-endpoint handshake, default read-only behavior, command proof integrity, per-command permission checks, receiver/world binding, handshake tampering, challenge/session expiry, authenticated revocation, replay rejection, and per-receiver isolation.

The repository-wide CI result is authoritative for merge readiness. No physical receiver, TV, projector, Quest, or XR runtime acceptance is claimed by this M1 contract PR.
