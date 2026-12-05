# Reality .25 local model

The existing browser bridge imports this pinned maTumbo model from the same
site. Raw GitHub serves JavaScript source as `text/plain`, so it cannot supply
the bridge's native browser module import.

- Upstream repository: https://github.com/carltheghost/matumbo-living-reality-25
- Exact commit: `910ffb9120d9ab434e5fcbf02003d632712b1070`
- Upstream package version: `0.25.1`
- Entry: `reality-field.js`
- Complete model dependency closure: `reality-lattice.js`, `reality-expansion.js`

These three files are unchanged upstream Git blobs, totaling 20,783 bytes.
`source-manifest.json` records each Git blob, SHA-256 digest and byte length.
The root project's static builders already copy `vendor/`, so these modules
travel with the tested application build. Updating the pin requires refreshing
all three source files and their manifest together.

The bridge mounts these controls on the existing Reality Lens object's reading
surface after an explicit open. It allocates no canvas, renderer or animation
loop. Fold, pulse, step, trace and direction selection use this model's actual
receipts. State is retained for this page session across close and reopen.
The upstream scene, controller, server and unrelated experiments are not
runtime dependencies of this model.

The pinned upstream repository has no license file or package license field.
Its source comments and provenance are preserved without adding a license claim.
