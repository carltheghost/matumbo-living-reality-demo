# Current-parent guard for ObjectSpace entry

## Reproduced problem

On main `108541b29a97601d9ba40fdc24deb90d1e0ec23e`, an open parent's
cached manifest could still enter a child after its canonical `parentObjectId`
changed to another parent or to null. Increasing the child's aggregate revision
did not prevent this: resolution accepted the new child revision without checking
its relationship to the open parent. A second reproduction moved the child while
camera travel was pending; the runtime then committed the older child revision.

The original runtime blob is `35b74ebd758d516d7114b363f648750e3612eae0`.
These are executed runtime counterexamples using the existing movement fixture,
not claims about native browser or physical-device acceptance.

## Change

The existing shared `enterInside` transaction captures its navigation parent.
Ordinary nested entry requires that parent's ID to match the target's current
canonical parent. This covers direct calls from the presentation host and
hierarchy as well as `enterNested`; it is not just a guard on one UI helper.

Parent precedence matches the existing canonical/receiver representations:

| Priority | Declared field |
| --- | --- |
| 1 | `record.parentObjectId` |
| 2 | `record.identity.parentObjectId` |
| 3 | `record.objectSpace.connection.parentObjectId` |
| 4 | `record.connection.parentObjectId` |

An explicit null stops fallback. A detached child cannot regain an older identity
or connection parent through nullish fallback. This does not reinterpret the
separate home-anchor or durable-placement schemas.

The transaction checks the parent during both resolution reads, and rechecks
current parent/revision after staging, after camera travel and after an
asynchronous resource commit. A mismatch uses the existing geometry disposal,
camera rollback and resource-restoration paths. It does not commit a stale child
navigation frame. The expected revision is a captured number, not a mutable
record's later value.

## Gates and rollback

Authorized gates can legitimately cross parent boundaries. Only a closure-private
capability supplied by the existing gate-entry owner obtains that exemption.
Public `viaGate` values and caller-created `gateTransaction` objects do not supply
it. The exemption applies to the parent relationship; nested gate entries still
receive revision and cancellation checks.

If an ancestor gate fails and the runtime restores a previously committed gate
frame, the saved object revision, source revision, session and canonical parent
must still match. Changed frames fail closed. Gate abort is attempted even when
restoration fails. This preserves existing authorized cross-parent gate behavior
without promoting a caller-provided flag into authority.

## Evidence and limits

The added regression family covers moved/detached children through both entry
APIs, identity/connection parent representations, explicit-null precedence,
staging/travel/resource-commit races, revision-only changes, forged gate options,
valid gate travel, changed/unchanged rollback, and entry through a fresh parent.
The original implementation fails 15 of these 16 tests; its unchanged-gate
compatibility case passes. The repaired focused suite passes all 37 tests.

The invariant is conditional on the host's canonical resolver returning current,
correctly versioned records. These checks are not a distributed transaction,
server-side lease or new permission service. No finite regression family proves
every possible asynchronous ordering. A cached child label may remain visible
until the host refreshes its manifest; attempting its old parent route rejects.

The existing renderer, movement owner, ancestors' Back behavior, encryption
primitives and protected-content guard remain the composition boundaries. Full
typed on/inside placement, current-authority integration, pinned live neighboring
surfaces and physical-phone acceptance are separate gates. The missing historical
placement patch was not reconstructed or represented as recovered source.
