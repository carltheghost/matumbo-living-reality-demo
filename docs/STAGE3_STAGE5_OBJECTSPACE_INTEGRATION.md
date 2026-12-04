# Stage 3 + Stage 5 revision — ObjectSpace information host and endpoint parity

Base: `22480b6b07e2da117855ae0b2b81e14207373341`  
Runtime dependency: Eli's #219 `ObjectSpaceRuntime` and #205 `world-movement.js`  
Public domain: existing main `src/domains/object-space.js`  
PR owner: Elia. PR-only; Tumbo merges.

## Implemented in this revision

### 1. Production bootstrap handoff
- `src/main.js` installs `installObjectSpacePresentationBootstrap` against the existing Three.js scene.
- The bootstrap intercepts the exact `window.__TUMBO_OBJECT_SPACE__` publication made by #219, then resolves the canonical movement runtime and records from the existing `__SIMFABRIC_PROJECTION__`.
- It publishes `__TUMBO_OPEN_OBJECT_INFORMATION__`, `__TUMBO_ENTER_NESTED_INFORMATION__`, `__TUMBO_INSPECT_INFORMATION__`, and `__TUMBO_EXIT_INFORMATION__`.
- Spatial artifacts are staged before movement, reparented into the matching `object-interior:<id>/interior-content:<id>` group after #219 creates it, and registered with the same canonical raycast target array. They are removed from that array and disposed on exit.
- The pointer path opens source-addressed artifact information through the presentation host.

### 2. Transactional entry and nested travel
- All source records, content references and artifact geometry are validated/prepared before calling #219.
- If scene mounting, #219 entry, interior reparenting, target registration or endpoint publication fails, the host asks #219 to exit and waits for the corresponding movement completion event before releasing resources.
- If #219 began a movement transition but failed before adding its own stack frame, the host uses the same #205 movement controller's rollback method for that exact target.
- Nested entry calls #219's public `enterInside(childId)`, which uses #205's nested camera stack. It deliberately does not call the parent hierarchy's `enterNested()` wrapper, avoiding a duplicate parent breadcrumb.
- Parent artifacts stay mounted while a child is active; child exit restores the parent presentation mount and the runtime's parent camera pose.

### 3. Canonical information and missing evidence
- Six evidence states always exist in the information directory with stable IDs and source paths:
  `lens:writers`, `lens:h2h`, `lens:form`, `lens:transitive`, `lens:own-read`, `lens:possession`.
- Missing values have `present:false`, `value:null`, and remain visibly identifiable. They are not dropped or filled with invented values.
- History, nested objects, provenance, integrity, settlement commitments, genesis, and transformations retain source paths and source revisions.
- Typed resource references are preserved as `document`, `media`, `deed`, `provenance`, `settlement-commitment`, `integrity-commitment`, `nested-object`, `link`, and `record`. They are not flattened into generic evidence.
- Artifact `userData` carries original kind, source ID, source path, source revision, present/missing state, media type, URI, object reference and metadata.

### 4. Original Seal
- The projection consumes Elisa's canonical four-region snapshot and preserves the four region IDs and typed source content.
- The host can accept a real `resolveSealSnapshot(record)` provider.
- The current #219 bootstrap does not expose a verified live Original Seal domain instance or physical coin mesh to this host. Therefore the production Seal record/mesh hookup remains explicitly incomplete. No Seal viewer completion is claimed until that resolver and mesh are supplied by the canonical bootstrap.

### 5. Endpoint parity and integrity
- Presentation schema v2 includes a canonical digest over the complete validated ObjectSpace content and interior payload.
- After endpoint binding, the publisher independently verifies the endpoint session/receiver identity, digest, full object-space items, full interior content, and normalized ViewContext including camera/selection.
- A receiver cannot replace content while keeping the same object/region/revision IDs.
- `publishUpdate()` accepts only a full next-revision canonical snapshot, rechecks endpoint binding and exact content, and rejects partial deltas, stale revisions and changed endpoint sessions.
- Disconnect/reconnect obtains a new endpoint binding and republishes the last complete snapshot. Partial endpoint failure is reported per receiver.

### 6. Platform adapters
- Google Cast sender adapter uses the Cast SDK session, one selected receiver, receiver application ID and custom message namespace.
- `cast-receiver.html` + `cast-receiver-entry.js` are a separately hosted Web Receiver page that validates the complete snapshot and renders the actual source-addressed information independently of the phone.
- Presentation API sender and receiver adapters provide the browser-to-browser display path for compatible TV/projector browsers.
- XR adapter applies the same snapshot to the existing local immersive renderer when the bootstrap supplies its session and snapshot adapter; it does not create a second Three.js world.
- A one-tap control attempts Cast, then Presentation API, then an injected QR relay client. If no endpoint connects, the phone remains the controller and no mirroring/casting success is claimed.

## Explicitly not complete / not verified

1. **QR hosted relay:** there is no relay service/backend in the current repository. `createQrRelayEndpointAdapter` intentionally fails closed unless supplied with a hosted client implementing one-time pairing, authenticated connect, snapshot/update, binding verification and disconnect. No QR URL or pairing code is fabricated.
2. **Cast registration:** the Web Receiver application must be registered in the Google Cast developer console and the resulting application ID configured for the sender. No credentials or receiver registration are included in this repository.
3. **Full 3D receiver world:** the Cast receiver page currently independently renders canonical information and interior content. It does not yet boot the complete Reality Lens Three.js world on the TV. Full 3D receiver-scene parity remains an integration step.
4. **Original Seal:** the live canonical Seal resolver and production coin mesh are not exposed by #219's current bootstrap. Four-region projection logic exists, but live Seal wiring is not verified.
5. **Physical devices:** no phone-to-Cast-TV, QR TV, projector or Quest device test is claimed. Browser/platform adapters and unit fixtures do not prove hardware acceptance.
6. **#219 event compatibility:** the bootstrap intercepts #219's current `window.__TUMBO_OBJECT_SPACE__ = objectSpaceRuntime` publication. If that assignment changes, the event bridge must be updated.
7. **Hosted deployment:** no merge, Pages publish or live verification is claimed.

## Tests added

- Six explicit evidence states including missing values.
- Typed document/media/deed/provenance/integrity/settlement references and source metadata.
- Four Original Seal regions and explicit missing evidence.
- Content digest and malicious same-ID substitution rejection.
- Per-endpoint partial delivery failure.
- Full update validation and stale revision rejection.
- Disconnect/reconnect and fresh endpoint handshake.
- Nested entry/exit and parent breadcrumb restoration using a #219 runtime fixture.
- Artifact mount failure before movement.
- Failure after movement begins with camera rollback and disposal.
- Actual browser bootstrap property-publication hook.
- End-to-end host journey from canonical record to independently bound receiver snapshot.
- Cast sender/receiver SDK adapter tests.
- Presentation API sender test.
- QR relay absence is explicitly tested as unavailable rather than simulated.

## Release gate

Focused CI must complete green, then full repository regression and browser acceptance must complete. Tumbo approves merge. GitHub Pages must publish the merged main build; live artifact identity and the actual phone-to-receiver journey must be verified. Physical phone, TV/projector and headset acceptance remain separate required gates.
