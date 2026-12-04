# TV receiver: full Reality Lens world

## Receiver boot path

The Cast and Presentation API receiver pages keep the existing information renderer as a fallback. After a platform transport authenticates its sender/connection and a valid presentation snapshot arrives, the page starts an iframe pointing at the production index.html application in receiver mode. The iframe loads the same src/main.js application and its production Three.js scene; it does not create a second renderer.

The iframe requests its receiver session from the same-origin parent before importing src/main.js. The parent returns only the transport-bound session established by the Cast receiver or Presentation API connection. The receiver runtime uses that session ID and presenter ID; it does not mint a local identity or infer a principal. Receiver sessions are read-only.

## Snapshot application

object-space-world-receiver.js waits for the production ObjectSpace runtime-ready event and requires the actual WebGLRenderer canvas, production world camera, OrbitControls, canonical object records, movement controller, and ObjectSpace runtime. It validates the received snapshot against the receiver's local world ID/version and canonical object index, derives object ancestry from local parent links, recomputes the sender's presentation projection from local canonical records, enters through the actual runtime, and applies the camera pose through the production camera and OrbitControls.

The parent hides the information fallback only after the child confirms that the exact snapshot revision and digest were applied. Boot, authentication, world-version, object-path, canonical-projection, content-parity, or camera failure leaves the information fallback visible.

## Interaction and mutation boundary

Pointer selection, double-click/Enter entry, and Escape exit operate on production world objects and the ObjectSpace runtime. TransformControls is attached to the selected canonical scene object but remains locked unless both a verified object:transform grant and a canonical transform-commit adapter exist. A Cast sender ID or Presentation connection ID is not treated as owner write authority.

## Known integration dependency

The branch starts at PR #215 head. That head's src/main.js does not yet publish the production receiver globals required by this module: __TUMBO_WORLD_RENDERER__, __TUMBO_WORLD_CAMERA__, __TUMBO_WORLD_CONTROLS__, __TUMBO_WORLD__, __TUMBO_CANONICAL_OBJECT_RECORDS__, and __TUMBO_OBJECT_SPACE__. PR #219 is the runtime-spine dependency that adds these surfaces. Until the #219 runtime is integrated with #215, the receiver intentionally stays on its information fallback and reports the missing runtime rather than claiming full-world playback.

The receiver preserves an existing maTumbo app-session provider only when it returns an authenticated, unexpired principal and session. If no such provider is present, the receiver uses only its platform transport session and supplies no principal; protected Original Seal reads therefore remain subject to the production runtime's existing authorization check and may stay on the information fallback. This branch does not manufacture a principal. Remote object transforms remain disabled until a real authorization grant and canonical commit adapter are installed.

A hosted QR relay is not fabricated. Cast and Presentation API are the supported transports in this implementation.
