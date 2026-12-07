# PR #243: protected inspection in the existing renderer

Checkpoint: 2026-12-06 (America/New_York). Base commit:
`24bdd37011c67d2076b1360ba5b1b468c7023d00`.

**Initial checkpoint: implemented and component-verified. Combined native-browser
acceptance was blocked in the authoring workspace.** That initial checkpoint
performed no merge, push, deployment or external message. The continuation uses
the isolated `codex/pr243-protected-renderer-acceptance-20261206` test branch to
run the supplied read-only GitHub acceptance job; subsequent native results must
be read from its exact commit receipt. PR #243's branch is preserved. This patch
does not activate protected routes in `src/main.js` or the hosted Foundry.

The starting [PR #243](https://github.com/carltheghost/matumbo-living-reality-demo/pull/243)
has 21 successful pull-request workflows on that exact SHA, verified through the
GitHub API. Those results belong to the starting commit and do not establish a
pass for the continuation's new combined workflow.

## What connects the two paths

`src/render/protected-objectspace-renderer.js` composes the existing
ObjectSpace runtime, protected inspection adapter and Reality Assembly surface
owner. It neither creates a second navigation stack nor replaces the renderer,
camera or crypto implementation.

The test fixture imports the real `createRealityAssembly`, vendored Three.js,
OrbitControls, `createWorldMovement`, `createObjectSpaceRuntime` and
`createObjectInteriorScene`. A single WebGL renderer and the Assembly's existing
CSS3D surfaces own the page. Camera travel remains in WorldMovement. The fixture
uses the existing reading-frame calculations for its declared chambers and
adjusts the existing orbit range on real arrival events; Back retains the
existing observer-pose restoration.

The data boundary is explicit:

1. The fixture authority publishes synthetic **public navigation shells**:
   object ID, parent, revision, public label and geometry metadata.
2. The original runtime navigates those shells and enforces current parent and
   revision checks. Real records marked protected still fail its original
   `PROTECTED_OBJECT_SPACE_REQUIRES_AUTHENTICATED_INSPECTION` guard. This patch
   does not strip protection flags or authorize disclosure of sealed topology.
3. The bridge derives its context from the committed runtime path and the host's
   session/authorization epoch, then checks the current public canonical chain
   and an authenticated server context.
4. The existing protected client fetches an opaque manifest. Only its validated
   handles, coarse labels and kinds reach the interior geometry.
5. The existing gateway verifies the native encrypted record, verifies its
   signatures, decrypts it and confirms current authorization. Only the selected
   object's exact private detail element receives the authorized value, through
   `textContent`. The inspection method returns an opaque receipt.

Protected values do not use the runtime's ordinary `openContent`/`loadContent`
pipeline, public projection publishers, scene `userData`, diagnostic globals,
localStorage or sessionStorage. The new geometry guard also removes the
ordinary artifact `value` and `sourcePath` properties for protected indices.

## Repaired navigation and lifecycle defects

### Canonical child references

Object-One stores child references in region content arrays. The original
runtime and hierarchy searched node/scalar content references, so an authorized
canonical child could be present in `object:contents` but fail entry with
`NESTED_OBJECT_NOT_IN_CANONICAL_INTERIOR`.

A shared bounded lookup now recognizes available, typed array references
(`object` or `nested-object`) and preserves the existing node/scalar forms.
Evidence payloads with an `objectId`, `objectRef` or `childObjectId` do not become
new array-based routes. Parent and revision revalidation remain in the existing
entry transaction. Three behavioral tests fail against the exact base and pass
with this patch.

### Detail invalidation and exact ownership

The runtime adds `subscribeInvalidation(listener)`. It synchronously invalidates
before entry, region changes, Back, gate travel and destruction, including
direct runtime callers. All listeners run even if one fails; cleanup failures
cannot permanently lock navigation. Destruction completes its cleanup before
reporting an invalidation error.

The bridge also invalidates on the exact panel's detach event and exposes
`invalidate()` and `sync()` for the host's session, canonical-update, selection
and workspace events. Pending fetches and asynchronous JSON decoding are tied
to the current operation, preventing late delivery after Back, close,
revocation, disposal, repeated inspection or an identical context returning.

The physical surface lease captures immutable owner and DOM references. It is
rechecked before mounting after an asynchronous authority lookup. This prevents
an old lookup from stealing a panel reassigned to another feature or attaching
into another workspace. The expected lease cannot change when a host mutates
its own view record in place. Pending authority reads also track panel detachment and closure before an active detail mount exists, so they cannot reopen a closed panel.

Independent review found the reassigned-panel race and a cleanup-exception
navigation lock during implementation. Their failing reproductions were kept;
the final regressions pass. No neighboring panel is globally closed by this
bridge. Only its exact current owner can be explicitly released.

## Verified results

| Check | Observed result | Scope |
| --- | --- | --- |
| Full Node project glob | **3,669 passed; 0 failed; 0 skipped** | Final production candidate, `--test-concurrency=4`; approximately 21.02 seconds in this runner. |
| New route/renderer regressions | **36 passed**, included in the full glob | Actual ObjectSpace, WorldMovement and vendored Three.js; DOM/Assembly attachment ports adapted. |
| Joined native encrypted gateway tests | **5 passed; 0 failed; 0 skipped** | Actual Python production crypto gateway joined to the JS controller, navigation, movement and geometry through a test-only process-pipe adapter. Approximately 1.6 seconds. |
| New Python fixture regressions | **13 passed** | Native encryption, exact object binding, moves/revisions, revocation, pause/final-confirmation races, bounded static assets and JSONL adapter. |
| Existing Python crypto/gateway/harness suites | **66 passed** | Verified before editing; their production crypto/client/inspection sources remain byte-identical and pinned. Includes native hybrid-TLS primitive checks. |
| Original canonical-array reproduction | **3 failed on base; 3 passed with repair** | Executed against the exact original runtime/hierarchy in a detached base worktree. |
| Combined HTTPS/browser fixture | **BLOCKED before HTTP** | Gateway Unix listener creation raises `PermissionError: [Errno 1] Operation not permitted`; HTTP and browser statuses remain `NOT_RUN`. |
| Chromium availability | **BLOCKED** | Playwright's bundled browser and CI Chrome path are absent; the installed Chromium launcher exits 127 because its target binary is missing. No page rendered. |
| Native mouse/keyboard/mobile driver | **Syntax/compile checked; NOT RUN** | Native input runner supplied for a compatible disposable Linux runner. |

The first full Node invocation had two test-file setup failures because
`fake-indexeddb` was missing. Installing the repository's existing CI pin
`fake-indexeddb@6.2.4` resolved that setup problem without changing package files.
The failed setup run and final passing run are both retained in the evidence
bundle. No browser sandbox, certificate-validation, socket or machine-policy
restriction was weakened.

The five joined native encrypted tests cover parent and nested-child detail,
old-parent and stale-handle rejection followed by current-parent recovery, Back
during a paused encrypted read, revocation during a read, and a canonical child
move during a read. The gateway performs real production decryption/signature
checks in those tests. Their adapted transport is **not HTTP or TLS**, their DOM
is adapted, and their Assembly attachment port is adapted. The real Assembly
native-input journey is the separately supplied, unexecuted browser gate.

The existing retained-neighbor production lifecycle and Three.js tests also run
in the full Node glob. Their independent success must not be relabeled as a
passing combined rendered-browser journey.

## Run the patch

Apply only to a clean checkout of the stated base. From the extracted bundle:

```bash
git -C /path/to/matumbo checkout --detach 24bdd37011c67d2076b1360ba5b1b468c7023d00
git -C /path/to/matumbo switch -c codex/protected-renderer-acceptance-243
git -C /path/to/matumbo apply --check /path/to/matumbo-pr243-protected-renderer.patch
git -C /path/to/matumbo apply /path/to/matumbo-pr243-protected-renderer.patch
```

Use Node 24 and a Python environment with native cryptography support:

```bash
python -m pip install aiohttp==3.14.5 cryptography==50.0.0 playwright==1.62.0
npm install --no-save --package-lock=false --ignore-scripts --no-audit --no-fund fake-indexeddb@6.2.4
node --test --test-concurrency=4 tests/*.test.mjs
node --test --test-concurrency=1 tests/acceptance/protected-renderer/native_gateway.test.mjs
python -m unittest discover -s tests/acceptance/protected-renderer -p test_harness.py -v
```

On a compatible non-root **disposable** Linux runner, with NSS `certutil` and a
working sandboxed installed Chromium/Chrome, run the real network/browser gate:

```bash
MATUMBO_DISPOSABLE_BROWSER_RUNNER=1 \
MATUMBO_CHROMIUM_EXECUTABLE=/opt/google/chrome/chrome \
python tests/acceptance/protected-renderer/run.py \
  --mode all --output browser-evidence/protected-renderer
```

The output directory must be new or empty. The runner refuses to overwrite prior
evidence. It records hashes for the actual production and fixture files, partial
progress, per-mode receipts and synthetic screenshots. It does not convert a
preflight, blocked launch, emulated input or syntax check into a browser pass.
The new workflow is `.github/workflows/protected-renderer-browser.yml`.

Large vendored Three.js modules are Brotli-compressed by the test-only static
server. The unchanged TLS terminator still bounds each wire response to 256 KiB.
Tests decompress the assets and compare exact bytes; the uncompressed source is
bounded at 2 MiB. Crypto payload and transport limits are unchanged.

## Host integration contract and remaining gates

- Supply current public canonical navigation records without rewriting or
  unsealing protected records. The fixture intentionally gives shell and
  encrypted-source revisions the same value; production must supply compatible
  authenticated bindings and must not overwrite revisions to force agreement.
- `getSessionContext()` is synchronous current host state and includes
  `sessionId` plus `authorizationEpoch`. `resolveContext()` obtains the exact
  authenticated object/region/revision binding. These callbacks are ports, not
  new authentication authority.
- `getSurface(objectId)` returns the existing feature ID, physical panel and
  object-local entries/detail/status elements. `mountIndex()` is a synchronous
  disposable projection of the strictly validated opaque index. It cannot
  receive decrypted values.
- Route private-content actions through the bridge. Call `invalidate()` before
  logout, revocation, authority-epoch changes and canonical route update events;
  call `sync()` on assembly ownership/selection/workspace changes. The fixture
  uses native Refresh access to observe server revocation. No production push
  channel is implemented by this patch.
- Canonical route checks assume a current, correctly versioned resolver. The
  gateway's final confirmation binds the selected encrypted object, not an
  atomic lease over every ancestor. A whole-chain move during a descendant read
  requires host route-update invalidation or a stronger server-side path lease.
  This patch does not claim that broader distributed guarantee.
- The browser driver performs a runner-controlled synthetic canonical move.
  It does not prove a durable placement mutation initiated by a second real
  browser/account. Production authority, key custody and hosted mounting remain
  separate work.
- Run and review the supplied native journey for mouse, keyboard and 390×844
  touch with reduced motion. A physical phone and measured phone performance
  remain separate acceptance gates. No 100× performance or mathematical
  cryptographic-security claim is made from these component timings.

**Next step:** execute the exact patched candidate's new workflow on a supported
runner, review all three native receipts/screenshots and any camera/control
reachability failures, then retain their source hashes. Production host or
Foundry activation requires its own real authority/custody integration and live
verification; this patch leaves both unmodified.

The `.tumbo/continuity/*` files referenced by the repository's AGENTS.md are
absent at the base. This checkpoint continues the exact PR body,
`OBJECTSPACE_CURRENT_PARENT_GUARD.md`, `OBJECTSPACE_AUTHENTICATED_BROWSER_GATE.md`
and the existing runtime interfaces. It does not claim to recover the missing
historical placement checkpoint.
