# Cast transport preparation (Wave 1)

Status: architecture and test fixtures only. No sender runtime, receiver application, discovery implementation, or production UI is included. The message fixture is explicitly provisional until M1 SessionContract v1 and ViewContext schemas are frozen.

## Proposed topology

1. The phone uses the official Google Cast sender SDK to discover platform-managed Cast receivers.
2. The owner explicitly selects one receiver. Discovery is limited to that phone-to-selected-receiver platform path.
3. The platform launches the hosted maTumbo Web Receiver. The receiver renders its own presentation surface; it does not receive a mirrored phone framebuffer.
4. Sender and receiver establish a receiver-bound, authenticated, short-lived session using a one-time challenge. The challenge is single-use; a replay, receiver substitution, expired session, revoked capability, or cross-session message fails closed.
5. The sender pins the canonical world identity and version, then sends a read-only snapshot followed by bounded incremental view updates.
6. The receiver applies only messages for its bound receiver/session/world. It never becomes a second canonical world authority.

Presentation API is a secondary adapter only when the browser and target display actually support a Presentation connection and receiver-side messaging. Calling `PresentationRequest.start()` alone is not an accepted casting milestone.

## View synchronization

Every snapshot/update carries the M1 minimum view fields:

- `world.worldId` and `world.worldVersion`
- `presenterId`
- `cameraAuthority` and `cameraMode`
- monotonic `viewRevision`
- `selectedObjectId`

The initial receiver mode is presenter-following and read-only. Independent-view mode owns its own camera authority and must not silently overwrite the presenter's camera. Object mutation is a separate permission and is absent from the preparation fixture's default grant.

The receiver rejects stale revisions, mismatched world identity/version, wrong receiver/session IDs, unrecognized message types and expired/revoked sessions. A reconnect obtains a fresh challenge and new session ID; it does not resurrect the prior capability.

## Security boundary

- No new PC listening port.
- No custom SSDP/mDNS discovery daemon on the PC.
- No exposed Docker daemon or management interface.
- No unauthenticated TV-to-PC WebSocket.
- No Cast traffic routed into Tailscale or private PC services.
- No persistent receiver credentials in JavaScript, receiver storage or public assets.
- No broad LAN firewall exception.
- No receiver-originated arbitrary commands.
- Discovery is platform-managed from the phone to the explicitly selected receiver only.

A receiver may load a public HTTPS application bundle, but it must not gain a network path into Tumbo's PC. If a design requires a PC listener, reject and redesign it.

## Preparation fixtures and tests

`tests/fixtures/cast-transport/messages.v1.json` is synthetic and test-only. The proof string is a placeholder, not a cryptographic implementation or credential. Its schema is not frozen and must be reconciled with M1 before any production adapter is written.

`tests/cast-transport-preparation.test.mjs` checks:

- receiver binding and one-time challenge association;
- pinned canonical world identity/version and read-only default;
- camera authority/mode, selected-object identity and monotonic view revisions;
- disconnect revocation and fresh reconnect;
- rejection fixtures for replay, receiver substitution, cross-session messages, expiry and revocation;
- absence of persistent credential fields and Tailscale routing in fixtures;
- a source guard for future Cast adapter directories against PC listener primitives, custom discovery daemons and PC WebSocket servers.

These are architecture/fixture tests. They do not prove that a Cast sender, receiver, physical television or projector works. That first genuine demonstration remains M3 after Lens Stage integration.
