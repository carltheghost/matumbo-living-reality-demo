# Object-One browser geometry artifact storage

## Browser persistence

`src/domains/geometry-artifact-indexeddb.js` implements the same `put(uri, bytes)`
and `get(uri)` CAS boundary as the Node filesystem adapter. It uses a dedicated
IndexedDB database and immutable `cas://sha256/<digest>` keys. A read/write
transaction checks an existing key before adding bytes; an existing different
payload is rejected and never overwritten. The backend verifies the URI digest
before writes. `GeometryArtifactStore` then reads the artifact back and verifies
the exact SHA-256 digest and byte length before exposing a descriptor.

There is deliberately no localStorage, in-memory, or Node fallback in the browser
bridge. If IndexedDB is unavailable, geometry preparation fails closed.

## Renderer preparation boundary

`prepareCanonicalGeometryRecord()` is the asynchronous canonical Object-One
preparation operation. The universal renderer exposes
`prepareUniversalEntityGeometry()` for the renderer's 18 supported families.
The Reality Lens bridge awaits that preparation and only then calls the
synchronous `createPrepared()` / `upsertPrepared()` methods.

Prepared renderer records are module-branded; an arbitrary object cannot be
passed to `createPrepared()`. The prepared record carries the verified
descriptor and read-back bytes. The entity's original family is preserved.

## Eighteen-family coverage

The renderer registers one immutable generator ID per existing family:
`matumbo.geometry.universal.<family>`. Each generator extracts the actual
Three.js BufferGeometry position, normal, and index buffers from the same
`createGeometryForFamily()` implementation used by rendering. The generated
GLB therefore represents the existing family mesh rather than an approximation.
The renderer does not replace folded, spire, crystal, irregular, or other
specialized geometry with a sphere.

## Verification

The IndexedDB tests use `fake-indexeddb` only as a deterministic test runtime.
They cover put/get persistence across backend instances, URI digest mismatch,
tampered-key collision rejection without overwrite, missing artifact behavior,
and verified store read-back. The universal renderer tests prepare and create
all 18 geometry families and compare actual rendered vertex counts with the
stored GLB descriptors. CI runs these targeted tests and the complete
`npm test` repository suite.
