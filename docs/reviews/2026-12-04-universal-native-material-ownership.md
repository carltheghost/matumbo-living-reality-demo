# Universal bridge: native material ownership

Integration source: `5e5f2161`. The PR #70/#65 reconciliation retains the default canonical artifact/feed bridge and its current object counts. The native feature continues to own its body, geometry, root transform and materials; the bridge owns only its child group and canonical rendered children.

## Corrected behavior

The former `softenLegacySurface` matched the current `${featureId}/spatial-tab/${shape}` names, so it dimmed real native materials to opacity `0.12`, enabled transparency and disabled depth writes. Its material snapshot was later restored on removal/destroy, overwriting edits made by the native owner while the bridge was mounted. Shared materials could affect neighboring objects as well.

The patch removes both material mutation/restoration helpers, their two mount/update calls, the restoration call and the per-record snapshot map. Canonical validation, read-only feeds, durable artifact preparation, rendered child counts, Block World preservation and bridge lifecycle remain in place. Assembly and geometry implementation files are untouched.

## Regression evidence

Four new regressions in the existing real-Three.js bridge fixture failed against the original source: both `sync` and `setFeatureEntities` dimmed native materials, and both destroy/removal restored stale values after native edits and body/root replacement.

The repaired implementation passes **39/39 focused tests**, with no skips:

```sh
node --test tests/universal-reality-bridge.test.mjs \
  tests/universal-feature-feeds.test.mjs \
  tests/universal-contract-automation.test.mjs \
  tests/object-interior-content-contract.test.mjs \
  tests/object-one-universal-identity.test.mjs
```

The new tests verify material values and update versions, shared neighbor materials, unchanged native mesh/geometry references, root transform values, successful creation of three canonical children, replacement bodies, owner edits, record removal and final disposal of only bridge-owned resources. The quaternion assertion compares its four rotation values rather than Three.js's private change callback.

Evidence: `evidence/legacy/universal-native-owner-before.log` records the four original failures; `evidence/legacy/universal-native-owner-focused.log` records the 39 passing tests. Whitespace validation passes. This is focused local behavior evidence; it makes no new browser or deployment claim. Control Tower owns combined-head verification and publication.
