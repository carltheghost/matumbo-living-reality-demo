# Object-One Stage 1 geometry artifacts

The geometry artifact boundary is implemented by:

- `src/domains/geometry-artifact-store.js`
- `src/domains/geometry-artifact-fs-store.node.js`
- `src/domains/living-object-integrity.js`

## Generator registry

Generator identity is the immutable pair `(id, version)`. Duplicate registration is
rejected. Built-ins currently provide box, UV sphere, and torus meshes. Generator
parameters are explicit `{ value, unit }` records; the registry checks their names,
units, and integer count semantics before generating vertices and triangle indices.

## GLB and content-addressed storage

The encoder emits a binary glTF 2.0 file with actual vertex, normal, and index
buffers. The artifact store hashes the exact GLB byte sequence with SHA-256, writes
those bytes to `cas://sha256/<digest>`, reads them back, and verifies digest and
byte length before returning a descriptor. The descriptor reports actual vertex
and triangle counts, GLB media type, meter coordinate units, and the positive
world-units-per-meter conversion.

`MemoryGeometryArtifactBackend` is a deterministic test backend and is volatile.
For durable local storage, use `FileSystemGeometryArtifactBackend` from the
Node-only adapter. It writes immutable digest-named GLB files and verifies existing
content rather than overwriting it. A production shared artifact service is not
claimed by this local repository adapter.

## Identity integration

`createObjectWithGeometry(objectRecord, artifactStore, request)` is the identity
adapter entry point. It asks the store to generate and persist the GLB bytes, then
attaches the verified artifact descriptor to the same object identity. It never
changes objectId or lineageId.

## Six-region layout boundary

The semantic IDs and canonical order are fixed:
`lens:writers`, `lens:h2h`, `lens:form`, `lens:transitive`,
`lens:own-read`, `lens:possession`.

The round-5 source states that Elia owns geometry-specific placement; the schema
fixes semantic order and IDs, not placement. Therefore this implementation emits
the `topology-ranked-six-section` layout with `status: unresolved`, pending anchors,
and no fabricated region-to-triangle mapping. The shared 0.16R / 25-degree
correspondence tolerance remains a working candidate and must be independently
validated by Elia before any anchor is marked resolved.
