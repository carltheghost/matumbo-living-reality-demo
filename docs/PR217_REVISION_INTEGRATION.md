# PR #217 revision — ownership, gate durability and anchor consolidation

## Canonical Original Seal

This PR deliberately contains no `src/domains/original-seal.js`, no duplicate Seal schema, and no duplicate Original Seal test suite. The authoritative blob is the exact #211 implementation, blob SHA `b5382e994185eddb1b44f803a893215cd8a079af`, also carried by #219. The divergent #217 copy (old blob `b674fa60...`) is removed by rebuilding this branch from current-main baseline `22480b6b07e2da117855ae0b2b81e14207373341`. Consumers import the canonical #219/#211 Seal module after #219 is integrated.

## Home anchors

This PR no longer defines a home-anchor registry or a second placement revision. `canonical-home-anchor-operations.js` is an adapter over Eli's `createHomeAnchorRegistry` API. It uses the registry's single `revision`/placementRevision and owner-only `relocate` CAS operation. The adapter serializes concurrent operations per object and requires a durable transactional store to commit anchor and movement deed together.

The #219 registry's localStorage persistence is only a browser cache. The durable store interface is intentionally mandatory and fails closed if absent. A production server-backed implementation of that interface remains a deployment dependency; this PR does not claim cross-device persistence exists until that adapter is connected to the hosted canonical record service.

Return-to-home commits the authoritative anchor revision and movement deed in one durable transaction before changing the renderer. If deed append fails, the transaction must roll back and the renderer is untouched. If renderer application fails after durable commit, the adapter attempts to restore the previous renderer pose and emits `HOME_ANCHOR_RENDER_RECOVERY_REQUIRED` for reconciliation.

## Interior Gates

`interior-gates.js` persists gate bindings through an injected durable repository, not an in-memory Map. A gate pins world ID/version and the source relationship revision. Every entry re-resolves source and destination, checks deletion/region existence, revalidates the exact relationship revision/type/target and reauthorizes destination `view.inspect`.

Return history is obtained only from the authenticated session-history adapter. The public API accepts no returnPath argument. Gate entry serializes per session and writes a new history sequence. Revocation deletes the durable gate only when the pinned relationship revision still matches. Gate graph registration rejects cycles.

`object-space-gate-handler.js` is the adapter for #219's actual `createObjectInteriorHierarchy({ onEnterGate })` callback. It obtains the authenticated session from a trusted provider, calls the durable gate registry, resolves destination geometry, then delegates camera movement to #219's `worldMovement.enterNestedInterior`. It does not own a camera. The #219 host must pass this handler as `onEnterGate`; this PR cannot claim that the separate #219 branch has already wired the callback.

## Content availability states

`interior-content-status.js` distinguishes `present`, `missing-binding`, `empty`, `unavailable` and `verified`. Only `verified` items with a valid source binding satisfy evidence acceptance. An unavailable source never counts as evidence.

## Remaining integration dependencies

- #219 must be merged/integrated before this PR's adapter can import its canonical home-anchor registry and movement runtime in production.
- A hosted durable repository implementation must satisfy the gate repository, authenticated session history and transactional home-anchor store interfaces. In-memory test doubles are not production persistence.
- #219's hierarchy host must pass `createObjectSpaceGateHandler(...)` as its `onEnterGate` callback.
- #215 must consume the canonical #211/#219 Seal snapshot and content status classifier.

No Seal authority duplication, camera controller, or placement registry is introduced by this PR.
