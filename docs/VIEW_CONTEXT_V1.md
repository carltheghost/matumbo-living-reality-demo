# ViewContext v1 and world movement

## Scope

`matumbo.view-context/v1` is an immutable presentation snapshot for one pinned world version and one local presentation session. It carries no authentication credential and grants no domain mutation authority. The authenticated receiver handshake, replay protection at the transport boundary, expiry and revocation remain the responsibility of SessionContract v1.

## Snapshot

Required identity fields:

- `worldId`, `worldVersion`
- `sessionId`, `presenterId`, optional `receiverId`
- `cameraAuthority`, `cameraMode`
- `viewRevision`
- `camera.position`, `camera.quaternion`, `camera.target`
- `selectedObjectId`

Presenter mode requires the presenter to own camera authority. Independent mode requires the bound receiver to own camera authority. Authority and identity changes are not view updates; they require a newly authorized snapshot/session transition.

A selected object must exist in an object index whose `worldVersion` exactly matches the snapshot. An object ID discovered only in a newer local draft cannot be inserted into an older pinned view.

## Ordered updates

An update carries the pinned world/session/presenter identity, actor, `baseRevision`, and next `viewRevision`. A receiver applies only an update whose base revision equals its current revision and whose new revision is exactly current + 1. Duplicate, replayed, skipped, cross-session, cross-world and authority-mismatched updates fail closed.

`createViewContextUpdate` creates the next update. `applyViewContextUpdate` applies one update. `applyViewContextUpdates` applies a batch in order.

## Permissions

- `view:read` permits reading a snapshot.
- `view:control` permits camera and selection updates.
- Neither permission grants object editing, agent execution, account access, or any other world mutation.

These helpers enforce the ViewContext command boundary. SessionContract must authenticate the sender and supply trusted grants before a receiver uses them.

## Canonical movement adapter

`src/render/world-movement.js` receives the existing Three.js camera, scene-owned OrbitControls, renderer canvas, pinned world identity and canonical object index. It does not create a second scene or renderer.

Supported modes:

- `orbit`: leaves existing OrbitControls enabled.
- `walk`: horizontal locomotion at the configured floor height.
- `fly`: three-axis locomotion.

Controls include WASD/arrows, Q/E vertical movement in fly mode, V to cycle modes, an on-screen mobile mode switch and movement pad. Teleport accepts coordinates or a canonical object ID plus a host-owned position resolver. Collision checks are bounded swept-ray queries over the host's explicit solid set.

The adapter publishes an initial ViewContext snapshot to subscribers, then ordered ViewContext updates. Camera movement notifications are coalesced to at most 12.5 Hz; mode, teleport and selection transitions publish immediately. `subscribeLens(lensId, callback)` gives each lens an independent read-only subscription.

`syncFromRenderer` folds existing camera tweens/gesture motion into the same view context. `getLivePose` reads the current local pose; `getSnapshot` returns the latest published context.

## Security and limitations

- Local movement session IDs are identifiers, not bearer credentials.
- No PC listener, discovery daemon, network transport, Cast endpoint, Docker exposure, or receiver credential is created here.
- The movement collision set is host-provided. The current main-world adapter uses spatial organ roots plus explicitly tagged solid meshes; it is not a full capsule/physics engine.
- Walking currently uses a configured floor plane and fixed-height movement; gravity, stairs, ramps and a visible avatar mesh remain later refinements.
- Six-lens adapters must subscribe to context updates and fetch/compute only relevant data; no per-render-frame network polling is permitted.
- Physical phone, TV, projector and headset acceptance is not implied by these source-level contracts.

## Separation from the sports prediction engine

The TumboAgent sports-prediction six-lens pipeline is a separate analytical system. ViewContext does not feed camera coordinates into sports-model features or change predictions. This movement adapter supplies independent read-only presentation subscriptions; domain-specific adapters must explicitly decide which existing evidence belongs in the current view. The six presentation subscriptions are not a claim that the six sports-model consumers have already been wired.
