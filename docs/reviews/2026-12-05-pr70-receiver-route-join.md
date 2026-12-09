# PR #70 / #225 receiver and ordinary navigation join

## Starting source

This review uses local integration `a05ff7e8`, which joins current main
`f234025daffdf9075ed58be0e00fe11453806267` into the existing PR #70 branch and
includes the startup-completion correction. It preserves both histories,
#70's native navigation and source provenance, and #225's authenticated
receiver, renderer, camera and deployment gates.

## Failure reproduced before the guard

The joined startup called the real `realityLensNavigation.restoreSpace()` after
the authenticated receiver branch had deliberately left Assembly inactive.
A valid receiver URL containing an ordinary `space` parameter reopened
Assembly. The same ordinary `popstate` callback could reopen Assembly and
change the ordinary feature selection during receiver operation.

Two added regressions failed before the fix, one for each transport. The
actual navigation adapter reopened Assembly nine times across the first cold
route plus eight history routes. This was a production integration defect,
not merely a missing mock variable.

## Correction and preserved behavior

Authenticated receiver startup skips ordinary space restoration; its history
handler returns before ordinary route processing. The existing validated
receiver session predicate remains the authority for this decision. A URL flag
or incomplete session still cannot select the receiver path.

Ordinary root, ordinary explicit features, valid and rejected space routes,
Person cold navigation, sports evidence history and native group behavior
retain their original owners. Existing isolated test contexts now declare
their ordinary receiver state explicitly. Reality Lens overview expects the
intentional #70 `featureId: null`, while retaining the assertion that its
existing Assembly surface opens.

## Executed evidence

The joined command passed **39 tests**, zero failures/skips:

```sh
node --test tests/receiver-world-input.test.mjs \
  tests/reality-lens-navigation.test.mjs \
  tests/universal-startup-completion.test.mjs \
  tests/universal-feature-feeds.test.mjs \
  tests/universal-feed-provenance.test.mjs
node --check src/main.js
```

The new real-navigation regression explores eight cold routes and eight
subsequent history routes for each of Cast and Presentation (128 history
transitions, 16 cold starts). Those routes include all six current groups,
an unknown group and duplicate space parameters. This bounded exploration
does not establish correctness for every browser event or physical device.
Feed regressions preserve simulation/local boundaries and remove credential
and unrelated private-record fields before canonical rendering.

The browser workflow now also watches the startup helper and its regression
file, so edits to either require the exact-bundle browser gate.

## Remaining release gate

Run the complete joined suite and exact staged desktop/phone receiver journeys
before merging or publication. Preserve the separate Foundry deployment
receipt; a Pages proof does not establish Foundry runtime admission.
