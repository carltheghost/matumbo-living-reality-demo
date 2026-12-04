# ObjectSpace v1 — Connection and Interior Content Contract

ObjectSpace is a canonical record attached to one canonical object ID. It binds the object to its authored place, defines who may move it and how far it may drift, defines where navigation returns, and carries the information shown when entering it.

## Connection record

```json
{
  "schema": "matumbo.object-space/1",
  "anchorId": "anchor:seal-display",
  "anchorPosition": [10, 2, -4],
  "position": [10.2, 2, -4],
  "allowedDrift": [0.5, 0.25, 0.5],
  "movePolicy": {
    "mode": "delegated",
    "mayMove": ["owner", "placement-agent"]
  },
  "returnDestination": {
    "kind": "anchor",
    "id": "anchor:seal-display"
  },
  "coordinateFrame": "world"
}
```

- `anchorId`: stable identity of the authored place/anchor.
- `anchorPosition`: canonical reference position.
- `position`: current accepted position.
- `allowedDrift`: per-axis maximum absolute displacement from anchorPosition. Negative or non-finite values are invalid.
- `movePolicy`: one of fixed, owner, delegated or system. Delegated mode requires explicit principal IDs.
- `returnDestination`: object, anchor or world destination.
- `coordinateFrame`: world or object-local; producers must not mix frames.

This contract is descriptive and validated here. Eli's placement enforcement must check both `canMoveObject` and `isWithinAllowedDrift` on every proposed move, including restore, import, drag, physics and agent-driven movement. Denial must leave canonical position unchanged and emit an auditable reason. Proximity to an anchor is not authority.

## Interior content record

```json
{
  "schema": "matumbo.object-space-content/1",
  "objectId": "seal-coin",
  "items": [
    {"kind":"evidence","id":"mint-proof","sourceId":"source:mint-record","label":"Mint record"},
    {"kind":"history","id":"created","eventId":"event:created","occurredAt":"2026-12-04T00:00:00Z","label":"Created"},
    {"kind":"object","id":"inscription","objectRef":"seal-inscription","label":"Inscription"}
  ]
}
```

Allowed content kinds:
- `evidence`: references an actual canonical source/evidence record.
- `history`: references an actual event with timestamp.
- `object`: references another canonical object by ID.

The content record's objectId must equal the parent ObjectSpace objectId. IDs must be unique. Empty arrays, unknown item kinds, dangling required fields and duplicate IDs fail validation.

**Product rule:** entering an object must materialize its canonical content. A geometric interior with no evidence, history or nested objects is a defect, not a valid empty room. Never invent content to satisfy the rule; migrate real canonical records or keep entry unavailable with a clear diagnostic.

## Navigation semantics

Entering an object stores the outside observer state and resolves its ObjectSpace record. The interior view uses the object's coordinate frame and presents its canonical content. Nested object entry pushes another ObjectSpace context. Exit pops to the parent object's saved observer state; exiting the outermost object returns to the declared returnDestination.

The camera is an observer. It does not own or mutate the object's canonical position, anchor or content.

## Enforcement / acceptance

- Validate schema, object ID, coordinate frame, anchor and return destination.
- Check mover principal and drift envelope on every placement mutation.
- Denied movement does not modify canonical state.
- Enter rejects missing or empty interior content.
- Evidence/history/object references resolve to canonical records.
- Nested entry/exit restores exact parent observer context.
- Pagehide, XR session end and world replacement restore or invalidate navigation safely.
- All failure reasons are recorded without leaking private evidence payloads.
