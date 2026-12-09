# TV receiver: full Reality Lens world

## Receiver boot path

The Cast and Presentation API receiver pages keep the existing information renderer as a fallback. After a platform transport authenticates its sender/connection and a valid presentation snapshot arrives, the page starts an iframe pointing at the production index.html application in receiver mode. The iframe loads the same src/main.js application and its production Three.js scene; it does not create a second renderer.

The iframe requests its receiver session from the same-origin parent before importing src/main.js. The parent returns only the transport-bound session established by the Cast receiver or Presentation API connection. The receiver runtime uses that session ID and presenter ID; it does not mint a local identity or infer a principal. Receiver sessions are read-only.

## Snapshot application

object-space-world-receiver.js waits for the production ObjectSpace runtime-ready event and requires the actual WebGLRenderer canvas, production world camera, OrbitControls, canonical object records, movement controller, and ObjectSpace runtime. It validates the received snapshot against the receiver's local world ID/version and canonical object index, derives object ancestry from local parent links, recomputes the sender's presentation projection from local canonical records, enters through the actual runtime, and applies the camera pose through the production camera and OrbitControls.

The parent hides the information fallback only after the child confirms that the exact snapshot revision and digest were applied. Boot, authentication, world-version, object-path, canonical-projection, content-parity, or camera failure leaves the information fallback visible.

The parent snapshot envelope is `{ type: "matumbo:receiver-snapshot", receiverId, sessionId, session, snapshot }`. Its top-level `sessionId` must match the authenticated nested session and the snapshot. Testing the frame and snapshot applier separately does not verify this boundary; the frame must deliver through the installed receiver's actual message listener.

## Interaction and mutation boundary

Pointer selection, double-click/Enter entry, and Escape exit operate on production world objects and the ObjectSpace runtime. TransformControls is attached to the selected canonical scene object but remains locked unless both a verified object:transform grant and a canonical transform-commit adapter exist. A Cast sender ID or Presentation connection ID is not treated as owner write authority.

Authenticated receiver startup retains the existing Assembly owner without opening its ordinary landing card over the presented world. Normal application landing and feature routes retain their existing behavior. The existing world canvas owns focus after a primary pointer interaction and supports keyboard entry/exit; editable controls and native buttons or links keep their own keyboard actions.

Clearing the interior detaches and locks the transform control. An earlier asynchronous grant cannot restore a removed authorization provider or replace a newer authorization decision.

## Integrated runtime dependency

The initial receiver branch started at PR #215, which lacked the production globals supplied by PR #219. That dependency is integrated in main commit `31b90619516ae9427ab1890a10b457bad26b7865`, whose tree matches PR #224 head `5eb8ad6522d4cd28cb1b9720a4f2133dd5d76180`. All three PR heads are ancestors of that main commit. The integrated `src/main.js` publishes `__TUMBO_WORLD_RENDERER__`, `__TUMBO_WORLD_CAMERA__`, `__TUMBO_WORLD_CONTROLS__`, `__TUMBO_WORLD__`, `__TUMBO_CANONICAL_OBJECT_RECORDS__`, `__TUMBO_WORLD_MOVEMENT__`, and `__TUMBO_OBJECT_SPACE__`. The receiver still fails closed if a deployment lacks any of these interfaces.

The composition order is shared canonical content/presentation contracts, #219's single movement and ObjectSpace runtime, #215's transactional host, then #224's transport-bound receiver. Continue from the merged union; replaying old branch files can restore incompatible imports or presentation schema versions.

The receiver preserves an existing maTumbo app-session provider only when it returns an authenticated, unexpired principal and session. If no such provider is present, the receiver uses only its platform transport session and supplies no principal; protected Original Seal reads therefore remain subject to the production runtime's existing authorization check and may stay on the information fallback. This branch does not manufacture a principal. Remote object transforms remain disabled until a real authorization grant and canonical commit adapter are installed.

A hosted QR relay is not fabricated. Cast and Presentation API are the supported transports in this implementation.

## Acceptance and release evidence

`tests/object-space-world-receiver.test.mjs` joins the real frame and installed receiver for both transports, including exact acknowledgements, foreign/stale/tampered messages, recovery, clear, and transform-grant lifecycle. `tests/object-space-cross-branch-integration.test.mjs` joins the real movement controller, Three.js geometry, runtime, host and receiver to check nested regions, return selection, canonical content and rollback.

`tests/browser-objectspace-receiver.mjs` opens the production sender, receiver page and production iframe. Only the platform connection is a labeled fixture. It exercises desktop and phone reduced-motion modes, verifies the same renderer/camera and canonical records, observes actual digest acknowledgements, and checks input and exit. It explicitly does not certify physical Cast/TV hardware.

Both browser proof and Pages deployment build through `scripts/build_static_site.py`; it checks the local module closure of all three HTML entrypoints and includes the root `mobile-chrome.js`. Deployment preserves the existing public URL and must pass the exact live `build.txt`, desktop/phone, and receiver-page checks before being reported complete. Physical Cast registration/discovery, actual Presentation API devices, protected Original Seal providers, and TV performance require their own receipts.
