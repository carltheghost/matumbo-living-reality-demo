# Elia — MATUMBO-QUANTUM-IMPLEMENT-2026-12-05

Base: f52b64b9ee295498da175681c7dc35d067731fec. PR only, not deployed.

## Implemented

- Recover the documented contextual-content gateway and client from Appendix 17 and 19 (Section 13 dependencies) verbatim, not the experimental cipher.
- Add an object-local protected inspection adapter using the existing gateway wire contract. Opaque handles only in the region index; exact world/version/object/revision/region/session binding; no fallback; abort and clear on invalidation. No new camera or navigation runtime.
- Guard the existing raw runtime and presentation host against explicitly marked protected records. This is a secondary defense, not a complete classification mechanism. Strict Object-One 3.1 remains unchanged; protected markers belong to bootstrap projections, not added fields on canonical 3.1 records.
- Correct generic and Original Seal projection of absent evidence and source paths. Preserve the four Seal addresses and the local-simulation boundary.
- Retain ObjectSpace, home-anchor and ViewContext policies.

## Required composition (not yet enabled)

The repository did not expose Eli's production crypto module or a quantum crypto branch at the time of checking. Do not guess an import path or introduce a substitute. Existing services/vivo/server/app.py is a room service; no verified production canonical authorization/session resolver was found for this protected route.

Use the documented CanonicalAuthority.list_allowed/read_allowed contract. The real host must implement it over the current canonical repository, Eli's actual authenticated open/verify API and Eliana's independently authorized custody. Authentication, current revision and per-item ACL precede crypto; authenticated suite, signatures and ciphertext/context must pass; current grant/epoch and exact envelope must be rechecked before release. Never connect the synthetic test authority to a running public service.

Mount ContentGateway and install_contextual_content_routes only with the production authority and real authenticated session resolver, exact HTTPS origins, rate limits and logout/revocation integration. Until then do not register the protected routes. A generic authority satisfying the structural interface does NOT prove cryptographic checks happened.

Wire the protected inspection adapter into the existing ObjectSpace scene and object-local detail renderer only after the host can supply safe bootstrap descriptors and authenticated active context. A protected object must not carry raw source IDs or values in bootstrap, cached public projections, meshes, scene metadata, diagnostics, or shared endpoint publications. On every path/session/epoch change and logout/revocation call invalidate before switching. The existing public projection path must not be used for protected content. Empty allowed manifests stay unavailable rather than constructing fake artifacts. No new object identity, camera, renderer or duplicate canonical store. No claims that existing records have been securely classified.

## Verification, actually run in isolated checkout

Node 22.16.0:
- node --experimental-default-type=module --test tests/protected-objectspace-inspection.test.mjs tests/objectspace-protected-continuity.test.mjs : 16 passed, 0 failed.
- Original Seal pure projection: one passed using a local ESM loader that replaces two unused imports with throwing stubs because the full checkout was unavailable. This is not a Seal creation/hash/signature test.

Python 3.13.5 / aiohttp 3.13.3:
- python -m unittest discover -s tests -p test_protected_objectspace_gateway.py -v : 6 passed, 0 failed. Synthetic authority, real local aiohttp route tests. No cryptographic acceptance.

Total: 23 isolated tests, including the one stub-isolated Seal projection. Recovered dependency source blob hashes and tested changed source/test blob hashes match the branch. The two existing renderer guard edits were read back, not executed in the full renderer. Full repository, CI, physical phone/keyboard/reduced motion, protected bootstrap, actual provider, genuine tamper/downgrade/replay rejection and real world rendering remain unverified.

Full checkout commands (not run here):

    node --test tests/protected-objectspace-inspection.test.mjs tests/objectspace-protected-continuity.test.mjs tests/objectspace-protected-seal.test.mjs
    python -m unittest discover -s tests -p test_protected_objectspace_gateway.py -v
    npm test

## Section map

Sections 1–2 / Appendix 2, 5, 7, 12: same canonical identity and content on placement changes; strict 3.1 preserved.
Section 3 / Appendix 4, 6, 9–11: owner/CAS anchors, source-backed interior, ordered view context, existing runtime; secondary raw-projection guard and protected inspection adapter.
Section 4 / Appendix 8: four Original Seal regions, source paths and explicit absence; simulation only.
Section 13: documented protected content gateway/client as integration dependency; crypto implementation and custody remain separate.
No use of Morphogenic Cipher Omega. It is research with no established post-quantum security level. No deployment or quantum-proof claim.

## Release gate

Keep this PR draft. Eli and Eliana must provide their actual APIs; Muse connects authoritative bootstrap, protected geometry and private detail, runs the full real journey and independent review, then Tumbo alone decides merge. Do not touch the Lens link. No main or deployment change authorized from this PR.
