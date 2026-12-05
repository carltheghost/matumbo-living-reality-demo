# Original Seal, Interior Gates and Home Anchors

## Original Seal
The exact #211 `src/domains/original-seal.js`, schema and regression suite remain authoritative. #217's divergent copy is not used. Authenticated snapshots are projected into four visible regions: outer ring, inner ring, chamber and core. The inner ring contains six canonical evidence addresses. Every content item is bound to the same Object-One ID and source path.

## Interior Gates
#217's `src/domains/interior-gates.js` is integrated into the #219 runtime. A gate is registered only from a real canonical relationship with resolvable source/destination regions. Entry revalidates that relationship and calls the destination `view.inspect` authorizer for the exact session, principal, object and region before travel. The gate returns a route; #205 performs all camera movement.

## Home Anchors
The single #219 `home-anchor.js` registry owns anchor records. #217's separate in-memory authority is not imported. Durable records and append-only movement/recovery deeds are stored by the VIVO SQLite API. Owner relocation is CAS; system recovery is a revision-bound lease. Browser cache is never authority.

## Acceptance boundary
The source adapters and regression tests are committed in PR #219. Remote service configuration, authenticated JWT issuance, actual Original Seal viewer source wiring and physical-device tests remain explicit acceptance dependencies.
