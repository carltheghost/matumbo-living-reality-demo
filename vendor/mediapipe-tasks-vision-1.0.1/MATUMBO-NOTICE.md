# maTumbo local vision modification

The upstream MediaPipe Tasks Vision 1.0.1 package includes automatic usage and
performance telemetry. This app promises local-only tracking, so its metrics
transport constructor is disabled in `vision_bundle.mjs` before any logger can
queue events, start its timer, construct a transport, or send a request.

The original module's SHA-256 is recorded in the model provenance manifest.
`scripts/provision_vision.py` verifies that exact upstream module, replaces one
constructor, and adds a modification banner. The task implementations, model
bytes and WASM bytes are unchanged. The upstream README is preserved verbatim
and describes the unmodified package. Its telemetry paragraph does not describe
this modified local build. The Apache-2.0 license and attribution are retained.

Modified by the maTumbo project, 2026-12-04. This is not an upstream build.
