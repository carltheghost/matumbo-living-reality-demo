# QR + hosted relay presentation path

## Purpose

This is the browser-compatible presentation path for televisions and projectors that can open a modern HTTPS browser page but do not support Google Cast. The phone remains the controller. The TV loads its own Lens Stage page and receives read-only ViewContext updates through a hosted relay.

Both phone and TV initiate outbound WSS connections. Neither device accepts inbound connections. The design creates no PC listener, no LAN discovery service and no Tailscale route.

## Flow

1. Phone user selects **Show QR** in the Lens Stage.
2. Phone opens a WSS connection to the configured hosted relay and sends `room.create` with canonical world ID/version, presenter ID, requested `world.read` permission and a bounded TTL.
3. Relay creates a random room and issues distinct short-lived sender and receiver capabilities. It returns `room.created`.
4. Phone constructs a TV HTTPS Lens Stage URL with pairing data in the URL fragment, not the query string. The fragment is not sent in the HTTP request or Referer header. The QR code encodes this URL.
5. TV browser opens the HTTPS Lens Stage page, reads and validates the fragment locally, removes the fragment from browser history with `history.replaceState`, then connects outbound to the same WSS relay using its receiver capability.
6. Relay binds the receiver to the room/world/version and sends `receiver.joined` to the phone.
7. Phone publishes one read-only world snapshot followed by incremental updates with increasing `viewRevision`, camera authority/mode and selected object.
8. TV renders the canonical Lens Stage against the same world identity/version. It does not become a second world authority.
9. Disconnect, expiry, revocation or either participant leaving destroys the room capability. Reconnection creates a fresh room and QR code.

The QR fragment contains a short-lived bearer capability. It must be consumed once, removed from browser history immediately, never logged, never included in analytics, and invalidated after receiver binding or expiry. Do not screenshot/store it as a persistent credential.

## Relay service contract — required hosted component

This repository change implements the browser-side WSS client, not the hosted relay backend. A relay service must be deployed before the QR path can work.

Required server behavior:

- Accept WSS only; no plaintext WS.
- Enforce origin allowlists for the registered phone and receiver web origins.
- Create cryptographically random room IDs and independent sender/receiver capabilities.
- Bind each capability to exactly one room, role, canonical world ID/version and expiry.
- Require sender authorization for room creation and receiver authorization for joining.
- Consume receiver capability atomically on first successful join; reject replay.
- Permit at most one active receiver per room unless a future explicit multi-view contract is approved.
- Forward only allowlisted protocol messages: room create/join/leave, receiver joined, world snapshot/update, revoke/expired/error.
- Enforce strict JSON schemas, 64 KiB maximum message size, bounded rates, bounded concurrent rooms and short TTL (maximum 10 minutes).
- Reject world identity/version changes, stale/duplicate revisions, role-confused messages, unauthorized writes and unknown message types.
- Never accept arbitrary URLs, commands, file paths, credentials or PC/Tailscale routing instructions from either endpoint.
- Do not log capability values, QR fragments, complete pairing URLs or world payloads containing private object data.
- Support immediate room revocation and automatic expiry; delete room state after expiry.
- Keep no durable room state or credentials beyond the documented TTL; operational metrics must be non-sensitive.
- Provide abuse controls, connection quotas and denial-of-service protection.

The relay is a message broker, not a renderer, world authority, general-purpose tunnel or remote desktop.

## Security comparison

The relay path avoids local network discovery entirely. Both endpoints make outbound TLS connections to a hosted service. This is operationally cleaner for arbitrary browser TVs and avoids any PC inbound port.

It introduces a new hosted trust boundary: the relay can observe metadata and relay payloads unless end-to-end payload encryption is added. The service must therefore be minimal, authenticated, rate-limited, short-lived and privacy-conscious. A future E2E encryption layer should use an ephemeral session key established by the phone and delivered to the TV through the QR fragment, with the relay forwarding ciphertext only. That cryptographic upgrade is not implemented here and must receive a separate review; TLS alone does not hide payloads from the relay operator.

Google Cast remains preferable where available because device discovery, receiver launch and session transport are platform-managed. QR relay is the universal browser fallback, not a replacement for Cast.

## Current implementation

- `src/render/qr-relay-transport.js`: outbound-only WSS sender/receiver client, room lifecycle, pairing URL construction, world-pinned ViewContext updates, expiry and revocation handling.
- QR pairing data is placed in the URL fragment, not query parameters.
- `parseQrRelayPairingFragment()` validates required fields. The Lens Stage bootstrap must remove the fragment from history immediately after parsing.
- A QR encoder, Lens Stage UI integration, hosted relay backend and real TV/projector acceptance are not yet implemented by this client-only change.

## Acceptance

The path is not complete until:
- Hosted relay backend passes its security and protocol tests.
- Phone creates a room and produces a QR code.
- A separate TV browser joins from the QR URL.
- TV independently renders the canonical Lens Stage.
- Phone camera/view/selection updates arrive with monotonic revisions.
- TV cannot mutate world state under read-only permission.
- Replay, expired token, second receiver, cross-room message and revoked session are rejected.
- Network inspection confirms both endpoints connect outbound only to the hosted relay; no PC listener or LAN discovery is used.
