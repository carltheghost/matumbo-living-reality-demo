# Engineering Failure Ledger

Append-only findings for ObjectSpace, movement, interiors and connected presentation.

## FL-001 — Unified interior navigation absent
Resolution: #205 world-movement is the sole camera owner; hierarchy is a subordinate adapter.

## FL-002 — XR production call-site finding was inaccurate
Source-level call sites are mapped; physical headset acceptance remains unverified.

## FL-003 — Reality Assembly DOM/layout work is a performance candidate
No profiler baseline or speedup claim is accepted without comparable device traces.

## FL-004 — createSideReality() may be dead code
Deletion requires dynamic-reference and side-effect audit.

## FL-005 — Transport does not equal rendered physical TV experience
Open until a real receiver renders the canonical Lens view and phone control is verified.

## FL-006 — Lyra license boundaries
Code, weights and dataset require separate provenance/license checks.

## FL-007 — Prior ObjectSpace schema drift
Resolution: keep main's ObjectSpace v1 contract and add versioned placement/presentation extensions instead of silently changing incompatible fields.

## FL-008 — Competing camera authorities
Failure: #208/#209/#210 and earlier integrations can each hold navigation/camera state.
Resolution: #205 world-movement is the only runtime owner. #209 becomes a pure hierarchy adapter; #208 contributes safety primitives; #210 is retired only after equivalent restoration/bounds tests. CI must reject duplicate camera controllers.

## FL-009 — Renderer restoration bypasses owner CAS
Failure: automatic return can be confused with permanent relocation and overwrite a newer owner-approved home.
Resolution: every correction carries the canonical anchor revision. System recovery requires a separate policy and a short-lived SQLite lease; owner CAS is blocked while the lease is active. Completion records a recovery deed without changing the permanent anchor. Expired/stale leases fail closed and the client re-reads the latest anchor.


## FL-010 — Gate authorization had a camera-only and legacy commit bypass
Failure: the gate handler accepted a direct `enterNestedInterior()` acknowledgement as if movement/resources had completed, and the registry's `enter()` convenience committed without a coordinated transition callback. The unmerged #215 presentation host still calls that legacy convenience directly.
Resolution: the handler now requires the #219 destination callback, requires a finite prepared destination target, and accepts exactly one commit only after the runtime completes camera movement, staged resource commit and local navigation staging. The registry convenience now fails closed without a transition callback. The old #215 direct call therefore cannot advance durable history; that host must be rebased to the #219 runtime's `enterGate()` path before its gate UI is enabled.

## FL-011 — XR presentation observer was not connected to the immersive session
Failure: #215 bootstrap referenced an undefined `__TUMBO_APPLY_XR_PRESENTATION_SNAPSHOT__` callback. The XR adapter did not bind receiver identity on the ViewContext, lacked the complete update adapter contract, and could start WebXR from a non-gesture asynchronous path.
Resolution: the #219 presentation publisher now supports dynamic endpoint registration and includes a local XR observer. It binds the same session/view revision to a local receiver, queues snapshots until the immersive session is active, and applies them through the session's read-only snapshot API. The session's `start(mode)` invokes WebXR requestSession before any await, then connects the observer after successful entry. Automated entry/exit coverage is required; physical headset acceptance remains unverified.

## FL-012 — Gate presentation publication was fire-and-forget
Failure: the runtime could return from a gate transition without awaiting the presentation publisher, and intermediate ancestor exits could publish partial navigation snapshots before durable gate history committed.
Resolution: gate transitions suppress intermediate endpoint publication and await one final snapshot attempt after durable history and local navigation commit. Endpoint delivery failures are reported without pretending a remote receiver accepted the snapshot; they do not roll back a durable history append after commit.


## FL-013 — XR observer binding verification incorrectly required an active session
Failure: the publisher's endpoint verification was coupled to the immersive session already being active. That made it impossible to queue a presentation snapshot before XR entry, even though queuing is required to bridge the user's gesture-driven start.
Resolution: receiver, session and ViewContext identity are verified independently of XR active/connected state. Delivery remains queued until the immersive session is active; then the observer applies the latest bound snapshot.


## FL-014 — Region-only gates lack a camera/resource transition adapter
Failure: same-object and ancestor gate routes could select a new region and commit gate history without a dedicated camera/resource transition. The nested cross-object route is fully staged, but the region-only path does not yet have an explicit movement adapter or region-specific geometry.
Resolution: those routes now fail closed before gate-history commit with `INTERIOR_GATE_REGION_MOVEMENT_ADAPTER_REQUIRED`. They remain unavailable until the runtime receives a transactional region movement adapter with prepare, move, resource staging, rollback and commit semantics.

## FL-014 — Stage 3/5 gate host still bypasses ObjectSpaceRuntime
Failure: the unmerged #215 object-space-presentation-host.js calls gateRegistry.enter() and then separately invokes its own nested-entry path. It does not use #219's runtime.enterGate() transaction callback.
Resolution: gateRegistry.enter() now fails closed with INTERIOR_GATE_COORDINATED_TRANSITION_REQUIRED. Rebase #215 and route gate activation through the canonical #219 runtime before enabling gate controls. Until then, the old host's gate action is intentionally unavailable rather than unsafe.

## FL-015 — Stage 3/5 XR adapter is a separate pre-transaction implementation
Failure: #215's bootstrap imports its XR observer from platform-endpoint-adapters.js; that adapter predates the canonical immersive-session observer, queued snapshot contract and gesture-preserving session start added here.
Resolution: rebase #215 onto this branch and use the shared createXrObserverAdapter from object-space-presentation.js, __TUMBO_APPLY_XR_PRESENTATION_SNAPSHOT__, and the canonical __TUMBO_IMMERSIVE_SESSION__. Keep XR receiver state local/read-only. Browser fixture coverage is not physical headset acceptance.
