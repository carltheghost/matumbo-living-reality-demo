# maTumbo QR / projector relay

This is the hosted relay path for browser TVs and projectors. It is a Cloudflare Worker with one Durable Object per short-lived room. Both phone and TV initiate outbound WSS connections; no PC or home-network listener exists.

## Pairing and privacy

1. The authenticated phone creates three independent 256-bit random values locally: presenter credential, TV credential, and E2E encryption key.
2. The phone sends only SHA-256 credential hashes and a random room ID to `POST /v1/rooms`. The Worker verifies the owner's existing maTumbo authentication through the injected `env.AUTH.verify(request)` integration.
3. The QR URL contains the room, TV credential and E2E key in the URL fragment. Fragments are not included in HTTP requests or Referer headers.
4. The TV connects outbound over WSS and authenticates using its one-time credential. The phone connects with its separate presenter credential.
5. Both endpoints derive the same AES-256-GCM key with HKDF from the fragment secret and room ID. The relay forwards opaque ciphertext only; it never receives the E2E key or presentation plaintext.
6. The phone and TV then run Elisa's SessionContract using `endpoint: "presentation-api"` and `binding: { method: "qr-relay", assurance: "ephemeral-key-possession", relayAudience: room }`. The SessionContract pairing secret and all subsequent presentation commands travel only inside the E2E encrypted envelopes.
7. The room expires after ten minutes. A disconnect or expiry requires a fresh QR pairing.

The relay stores credential hashes and expiry only. It does not store the world, ViewContext, QR secret, session pairing secret or presentation messages. Durable Object memory holds only the currently connected sockets. No logs should include credentials, fragments or message bodies.

## Deploy

- Create the Worker and Durable Object namespace using this `wrangler.toml`.
- Bind `ROOMS` to the `PresentationRoom` Durable Object.
- Configure `TV_ORIGIN` to the public maTumbo HTTPS origin.
- Bind the existing maTumbo owner-authentication verifier as `AUTH`, implementing `verify(request) -> { ownerId }`. Do not replace this with a static shared token or anonymous room creation.
- Deploy the Worker to a public HTTPS/WSS hostname and set the same URL in the phone sender and TV Lens Stage receiver.
- Route `/lens/receive` to the canonical maTumbo app entry. The QR route must boot the existing Three.js Lens Stage with the relay transport adapter, not a second renderer.

## Current implementation boundary

The Worker room broker, browser relay client, QR fragment parser, client-generated credentials and AES-GCM/HKDF codec are implemented. The application-level SessionContract bridge and canonical Lens Stage adapter are the remaining M3 integration. No hosted Worker deployment or live phone-to-TV test is claimed by this source change.
