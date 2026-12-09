# Projection continuation: hand cancellation and Cast application receipts

## Source and scope

Continues draft PR #249, branch `codex/projection-crew-20261209`, from verified parent `ae7dbdac08e827fe9bd4eb2e30a4387b0acb665f` (tree `78253c46b7b8b50d22e13ff76fc52552cabcc97e`). Main remains `7dc65d699f902db17b5ea8a494febb665c22795b` at preparation. The previous 23 passing workflows belong to the parent; the follow-up requires its own exact-head receipts.

Root is the single integration editor. Three independent specialists reviewed hand/receiver behavior, sender/hand-path verification, and ownership/publisher/controls joins. Seven workstreams remain coordinated; seven external ChatGPT sessions were not launched. Current host policy denies observing the ChatGPT origin, and LocalCommander previously exhausted its allowance. No alternative execution path, quota bypass, new provider, receiver registration, spending, merge or deployment is part of this change.

The original hourly hand-cancellation report was treated as a lead. Its transient archive was unavailable here; the defects were independently reproduced from the exact parent and the integrated repair extends through the existing arbiter, controller, host and publisher.

## Changes

- Recheck the hand activation epoch and parent navigation path before queued actions, after reentrant status callbacks, and after awaited inspection. An already accepted child entry remains accepted if cancellation arrives afterward.
- Use the actual final release point through the existing tracking arbiter, retaining the original gaze anchor and clamped hand displacement. A release outside the existing movement tolerance cannot open the earlier target when intermediate frames were dropped; malformed release data cancels the hold.
- Report a false host result as navigation blocked, not completed.
- Make Cast delivery wait for an exact application receipt matching session, receiver, presenter, revision and digest. Platform send completion alone cannot mark the world synchronized. Preserve real SDK session state, explicit connection, bounded failure, subscription cleanup and truthful Stop retry.
- Serialize authenticated Cast receiver validation/application, retain its original sender/session pin, and direct application receipts only to that authenticated sender. The installed entry awaits the existing full-world frame bridge. No renderer or canonical mutation authority is replaced.
- Fence a still-pending controls activation when the controls are destroyed, including queued publisher work and outstanding application receipts. Preserve an already completed connection for the existing runtime handoff owner.
- Strengthen browser proofs to exercise recognized hand-event fixtures through the production arbiter and actual controller/raycast/host, and require actual receiver-to-platform receipts after the production child renders. Transport, sensor events, CAF and application gates are explicitly labeled fixtures where used.

## Recovery invariants

The child world receiver retains one successfully applied full-envelope receipt. It re-acknowledges an exact retry only while the authenticated session, latest/applied revisions, canonical path/region, selections and local view revision still match. It never reapplies that view. A newer or failed application and disposal invalidate the receipt; a fresh child must apply again. This avoids a parent cache that could outlive an iframe reload.

An independent test using actual vendored OrbitControls found approximately 8.887e-16 of idle camera roundoff. Only the finite local camera-component comparison permits `min(1e-12, 8 * Number.EPSILON * max(1, abs(a), abs(b)))`; the complete incoming envelope and noncamera identity stay exact. Real 1e-8 movement still rejects replay. The browser test retains actual rendered frames before its retry assertion.

Canceled chooser cleanup captures the SDK event's original session and refuses a later replacement. An unidentified canceled session stays unconfirmed without ending an unknown current session. No source test or UI path substitutes transmission success for receiver application.

## Validation at preparation

The first combined revision (`bd6238a`) passed `npm test`: **3,736/3,736**, and `npm run test:projection`: **430/430**, with zero failures, skips or cancellations. The focused command includes all four new Cast suites. Browser scripts parse and staged diff checks pass.

Targeted and independent evidence includes 45 hand/controller/arbiter cases; 19 sender boundaries; 16 receiver/installed-entry cases; seven real publisher/controls joins; 12 joined world-retry cases (including real OrbitControls); and an independent nine-case replay review. These sets overlap the broad runs and are not summed as unique coverage. Original failures and the intermediate canceled-session, disposal, stale-retry and camera-roundoff counterexamples are retained in the continuation evidence.

The new browser cases are configured but not yet executed. The local Chromium wrapper still has no working binary; the prior supported official installation returned HTTP 403. Hosted CI is the supported rendered gate. Working-tree build evidence must not be labeled an exact new-commit or live deployment result.

## Ownership and release boundaries

The absent `.tumbo/continuity` files are recorded in `coordination/vivo/BASELINE.md`. Current task/ownership records were reconciled. Narrow changes to the sole tracking arbiter serve the explicit projection-hand task; they do not globally unfreeze other domain owners. Chat3 input directories, canonical authority, existing renderer and private/live access remain under their existing owners.

PR #243 overlaps package.json and Assembly, and PR #247 overlaps Assembly/service-worker files already included by the broader PR. The hand controller and dedicated hand tests have no current competing open-PR owner. Do not claim blanket non-overlap; reconcile overlapping files before any later authorized merge.

The user identifies both phone and TV as Samsung; exact models and firmware remain pending. Samsung Smart View mirrors a compatible phone, while an independent Cast world requires actual model support, the real sender SDK and a registered custom receiver. Browser Presentation needs an actual supported PresentationRequest route; QR needs the existing authenticated hosted provider. Configuration consumers are not proof that those services are configured.

Physical acceptance still requires a foreground, explicitly connected Vivo world, explicit camera start, recognized hand interaction on an existing object, exact applied state on an authenticated physical TV, and tested Stop/recovery. Both saved Vivo links were offline at the last current check. Camera inference, native display capability, physical XR/phone performance, and authoritative remote object translation/rotation/scaling are not established by these tests. The current presentation receiver is read-only; camera orbit/zoom does not establish object transformation. Production AR remains unsupported.

Keep the PR draft. The saved projection-task restriction requires explicit release authorization before merge/deployment, followed by exact-build publication to the existing link and live acceptance. This source checkpoint alone is not a live fix.

## Primary platform references

- [Google CastSession](https://developers.google.com/cast/docs/reference/web_sender/cast.framework.CastSession): `sendMessage` completion and namespace/message listeners.
- [Google CastReceiverContext](https://developers.google.com/cast/docs/reference/web_receiver/cast.framework.CastReceiverContext): directed `sendCustomMessage(namespace, senderId, data)` and exact listener removal.
- [Google SessionStateEventData](https://developers.google.com/cast/docs/reference/web_sender/cast.framework.SessionStateEventData): event session identity and state.
- [Samsung Smart View](https://www.samsung.com/us/support/answer/ANS10001896/): model-dependent screen mirroring. [Samsung's 2026 lineup announcement](https://news.samsung.com/uk/samsung-launches-full-2026-tv-lineup-today) identifies selected models with Google Cast; do not generalize support across all Samsung TVs.

## Hosted retry failure and movement-owner follow-up

The first published head `bd6238aae24fd523fcc5e9ca4067ed3479ec6a47` failed the exact retry in [Universal run 48277029129](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/48277029129). Its desktop Cast case rendered the real canonical interior and acknowledged the original application, then rejected the identical retry as stale. The other three receiver cases and the clear/local-input tail were not reached. The separate desktop/phone projection-controls journeys both passed the newly recognized-hand fixture path, native controls, camera privacy and complete Assembly retention. Artifact `16269113872` has verified SHA-256 `cd996a8daacb87b9d167114781d8b08d9674f32162cd4f35fbcf8f2211845fbb`.

A joined reproduction using the actual `createWorldMovement` and vendored OrbitControls identified the cause: camera application could leave a view publication queued in the movement owner's 80 ms coalescing window. A subsequent idle frame advanced the local revision, correctly invalidating the retained receipt even though the final view had not changed.

The normal receiver path now applies/synchronizes the camera before its existing final selection publication, consuming that queued update before receipt capture. Clear retains the original silent pre-clear and adds a silent final publication. Production's selection callback performs an idempotent assignment; both clear callbacks assign null. Real-movement regressions cover immediate and 160 ms delayed application followed by a 96 ms idle frame: no deferred event/revision change, no stale clear view notification, and an applied exact retry. No replay, session, digest, camera-authority, canonical-content or transform guard is relaxed. Two independent rejection checks restore the previous camera/path and preserve canonical records; clear's original silent callback remains, and its added final publication is not reached on failure.

The follow-up passes **3,738/3,738 root tests** and **432/432 focused projection tests**, with zero failures, skips or cancellations. The portable world-retry suite now has 14 cases. This follow-up still requires its own exact-head hosted receiver/browser result; the earlier failed receipt is retained and must not be described as a passing full receiver gate. No merge or deployment occurred.
