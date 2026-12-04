# ObjectSpace v1 — Public Interface

The public ObjectSpace contract is `src/domains/object-space.js` on main. It binds canonical object identity to an anchor/place and typed information references.

## Connection v1
- `anchorId`: stable place identity.
- `anchorPosition` and `position`: reference and current positions.
- `allowedDrift`: per-axis drift envelope.
- `movePolicy`: fixed, owner, delegated or system.
- `returnDestination`: object, anchor or world.
- `coordinateFrame`: world or object-local.

Validation helpers: `validateObjectConnection`, `isWithinAllowedDrift`, `canMoveObject`.

## Interior content v1
- `evidence`: source-addressed evidence reference.
- `history`: event ID and timestamp.
- `object`: nested canonical object reference.

Content must be bound to the same objectId, have unique item IDs and contain at least one real item. Empty content throws `EMPTY_OBJECT_INTERIOR`.

## Placement extension
Parent-relative permanent placement and revision compare-and-swap are provided separately in `src/domains/object-space-placement.js`: parentObjectId, ownerId, anchorId, anchorPosition, current position, rotation, scale, parentReferenceScale and placementRevision.

Default positional tolerance is 0.05 × parent reference scale per axis. This extension does not silently redefine ObjectSpace v1.

## Authority separation
- ObjectSpace owns canonical object identity, content and placement record.
- ViewContext owns observer/camera state.
- SessionContract authenticates inspect/control commands.
- Movement runtime applies observer changes using the existing renderer.
- Permanent placement changes require owner authorization and CAS. Renderer correction must not silently mutate canonical ownership or placement.