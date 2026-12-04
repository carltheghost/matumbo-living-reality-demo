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

## Transport-neutral endpoint contract: QR relay and Google Cast

Both approved delivery paths use the same ViewContext v1 schema and the same snapshot/update semantics. Transport is deliberately not a ViewContext field. A QR/browser receiver and a Cast receiver differ in how they are discovered, paired, authenticated, and delivered messages; they do not describe a different world or camera.

### Shared view state

Both endpoints receive the same logical fields: pinned `worldId`/`worldVersion`, `sessionId`, presenter and receiver identities, `cameraAuthority`, `cameraMode`, `viewRevision`, camera pose, and selected object. The phone remains the presenter and camera authority in presenter mode. Both receiver types default to `view:read`; neither gains control or world-mutation permission by appearing on a display.

A receiver must obtain an authenticated SessionContract binding before accepting the snapshot. It validates the pinned world version and initial snapshot, then accepts only ordered updates with matching session/world identity and the exact next revision. The same validation runs regardless of whether bytes arrived over the Cast channel or the hosted relay. Do not fork the schema, reset revisions on transport reconnect, or let transport arrival order replace `baseRevision` checks.

### What changes by transport

- **QR / hosted relay:** the QR code bootstraps a short-lived pairing attempt and identifies the hosted Lens Stage rendezvous. The TV browser opens its own Lens Stage page and establishes its own outbound TLS connection to the relay. The phone also connects outbound. The relay routes session-scoped messages; it is not a world database or authority. The QR payload must not contain a long-lived credential. Pairing codes are short-lived, single-use and rate-limited; the authenticated handshake binds the receiver to the session. Reconnect resumes only after re-authentication and a fresh snapshot or an explicitly validated revision checkpoint.
- **Google Cast:** the phone discovers/selects a platform-managed Cast receiver and starts its receiver application. The Cast channel is a different transport adapter, but it presents the same SessionContract and ViewContext interface to the Lens Stage. Receiver identity is bound during the authenticated session handshake, not trusted solely from a Cast device label.

The relay may need transport envelope metadata (message ID, delivery attempt, transport kind, expiry, acknowledgement cursor). Keep that metadata outside ViewContext in the SessionContract/transport envelope. It must not change camera authority, world identity, selection semantics or the meaning of `viewRevision`.

### Dual-path operation

Each paired endpoint gets its own authenticated `sessionId` and `receiverId`, while sharing the same pinned world identity and presenter. If the phone actively drives two endpoints, it publishes the same logical camera/selection state into each session's ordered stream; revisions are monotonic within each session, not a single global counter shared across unrelated sessions. A reconnect never reuses an expired session or trusts an old QR code.

### Architecture decision

Implement both. **Google Cast is the primary one-tap TV path** where a supported receiver is available. **QR + hosted relay is the universal browser path and the projector path**, including TVs without Cast support. The browser path is not a fallback with reduced view semantics: it renders the same canonical world through the same Lens Stage.

Security boundaries remain unchanged: no PC listener, no custom PC discovery daemon, no exposed Docker, no unauthenticated TV-to-PC WebSocket, no persistent credentials in receiver JavaScript, and no Cast traffic routed into Tailscale. The relay is hosted and both clients connect out; relay deployment, access controls, message confidentiality/integrity, abuse controls and retention need their own reviewed implementation and acceptance tests before claiming it is secure or production-ready.

## Object interiors and inside-navigation

`src/domains/object-interior.js` defines transport-independent interior descriptors. A canonical record opts in with `interior.archetype` and may override `interior.geometry` and `interior.navigation`. The renderer derives disposable geometry from that descriptor; it never writes geometry back to the canonical object record.

### Seal / collectible coin reference geometry

No canonical seal/coin record or title-viewer implementation was found in the inspected demo repository at the time this extension was added. The following is therefore a proposed geometry specification, not a claim that the collectible already exists:

- Two concentric toroidal rings, outer radius 2.40 / tube 0.24 and inner radius 1.62 / tube 0.18.
- A translucent inner cylindrical chamber, radius 1.38 and depth 1.15.
- A central entry aperture aligned with the Z axis (entry radius 0.46).
- Twelve inset inner details around the inner ring.
- A central relief disk, offset into the chamber.
- Camera entry through the open center, never through the solid torus sections.

Elisa should attach this descriptor to the eventual canonical seal record, including its stable object ID and pinned world version. The proposed renderer can also create interiors for canonical room, relic and arena records using their declared archetype and geometry overrides.

### Navigation contract

- `enterInterior` requires an object ID in the exact pinned world index, a validated entry point, an inside camera pose and a collision-solid set.
- Entry and chamber segments are swept against the declared solid geometry before the transition starts.
- A smooth eased camera transition enters the interior; reduced-motion mode shortens the transition.
- Interior camera orbit uses a bounded distance range and rechecks every camera movement against the solid set. A blocked movement is rolled back.
- Exterior walking, flying and teleportation are disabled while inside.
- `exitInterior` validates the route back to the saved exterior pose. If a solid blocks the route, the viewer remains inside.
- Successful exit restores the previous camera target, movement mode and OrbitControls distance limits.
- Interior geometry is disposed after exit or page teardown.

The current collision model uses swept point/sphere approximations around ring and wall segments, not a complete triangle-mesh physics engine. Real-device camera clipping and every canonical object's custom geometry still require acceptance tests.

## Canonical home anchors and placement recovery

`src/domains/home-anchor.js` defines `matumbo.home-anchor/v1` and `matumbo.placement-report/v1`.

Each anchored canonical record has a stable object ID, world ID/version, home position, rotation, scale and drift tolerance. `createHomeAnchorRegistry` captures an initial pose once per object ID (unless explicit canonical `homeAnchor`/`anchor` metadata exists), then compares observed renderer poses against that anchor. It reports drifted, missing, unanchored and unknown objects separately. `restoreHomeAnchors` invokes a host renderer callback for missing/drifted entries; it never edits canonical records.

The main renderer seeds anchors for canonical entities/evidence/capabilities that resolve to a live scene object and audits them at a bounded one-second cadence. Drifted renderer objects are returned to their captured home transform. Missing or unanchored records remain visible in `window.__TUMBO_PLACEMENT_REPORT__`; an absent scene object cannot be recreated by a position correction alone.

**Important boundary:** When a canonical record supplies an explicit home anchor, that is the intended placement. When it does not, the current adapter captures its first resolvable renderer pose as a runtime fallback. This makes drift recoverable during that runtime, but is not yet a persisted canonical anchor for future sessions. The long-term source of truth should be explicit home-anchor metadata in each canonical object record.

## Interior content is the object's information

`createInteriorContentIndex(record)` maps the record's own `information`/`description`/`metadata`, `evidence`/`evidenceRecords`, `history`/`events`/`revisions`, and `contents`/`children`/`nestedObjects` into four interior regions. The renderer presents four spatial region markers and an in-place content panel with region counts and the actual source entries. Selecting a region displays its canonical entries read-only. Empty regions say that no canonical records are attached; no placeholder evidence or invented history is fabricated.

Elisa's canonical-record/content contract should supply stable child IDs and explicit evidence/history references. Eli's interior renderer consumes those fields without changing their authority or persistence. Nested objects can themselves be entered by passing their canonical record to the same interior adapter; each level retains its own identity and content index.
