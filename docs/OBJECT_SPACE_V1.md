# ObjectSpace v1 — Public Interface

The public contract is `src/domains/object-space.js`. It binds canonical object identity to an authored place and typed, source-addressed information.

## Canonical content

Supported kinds:
- `evidence`: source ID/path, label, optional summary and explicit `present` state.
- `history`: event ID and timestamp.
- `object`: stable canonical nested-object reference.

Content is bound to one `objectId`; duplicate IDs and empty content are rejected. Missing six-lens sources remain explicit unavailable records when a six-lens contract exists.

## Placement extension

The separate `matumbo.home-anchor/v1` record uses:
- `worldId`, `worldVersion`, `objectId`, `ownerId`;
- `parentObjectId` and `coordinateFrame: parent-local`;
- `localTransform.position/rotation/scale`;
- `toleranceFraction: 0.05`, `dmax`;
- `revision` / `placementRevision`;
- provenance and movement policy.

`Dmax = 0.05 × max(abs(localScale))` is a radial Euclidean displacement bound in the parent-local frame. The canonical home scale is authoritative; observed renderer scale cannot enlarge the tolerance.

## Authority

- Temporary observer movement is owned by #205's world-movement runtime.
- Permanent relocation requires the authenticated canonical owner and compare-and-swap.
- System recovery requires an explicit recovery capability, current revision and short-lived lease. It never changes the permanent home transform.
- The durable VIVO SQLite API is authoritative across devices. Browser localStorage is only a cache.

## Interiors

Interior content is a projection of canonical ObjectSpace/Object-One/Original Seal records. Region IDs, object revision, world version and session identity are bound together. Missing source values remain unavailable; no generated filler is permitted.
