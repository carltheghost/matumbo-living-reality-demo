# TriBrain status publication checkpoint

Owner order: publish verified PR #64 status and tell matumbo to pull Foundry;
demo/draft only, no merge to main, no production deployment.

## Existing destination and source

- Repository: `carltheghost/matumbo-living-reality-demo`.
- Existing URL, from repository metadata and README: https://carltheghost.github.io/matumbo-living-reality-demo/
- Demo parent: `9dd53f2e558b9415b1ed02f5b1e151706e8b2506`.
- TriBrain evidence: [PR #64](https://github.com/carltheghost/matumbo-living-reality/pull/64), `928aaf058499473e34f9439744756e91868ca348`, 37 files.
- Foundry is a separate Sites deployment, described by the engine's
  `docs/FOUNDRY-POCKET-WORLD-MIGRATION.md` at PR #35.

## Changed surface

`tribrain-status.html` is a self-contained, script-free, responsive status page.
`public/status/tribrain-2026-12-14.json` contains the same public aggregate facts.
`STATUS.md` publishes the readable status and preserves prior history under an
explicit historical heading; README links it. The root world, renderer, controls,
models, grants, storage and existing workflows are unchanged.

The existing `scripts/build_static_site.py` includes root HTML and `public/` files.
It excludes STATUS.md/docs from the deployed bundle, which is why the page and
JSON are supplied separately. This task does not claim to rebuild the complete
2,453-entry world checkout or rerun its full browser/CI suite.

## Exact publication blocker

At the pinned demo parent, `.github/workflows/deploy-pages.yml` supports manual
dispatch/build on a non-main ref, but its deploy job explicitly requires
`github.ref == 'refs/heads/main'`. The README says Pages serves deployed main.
No separate draft publisher was found. The workflow is preserved. Main is not
merged, advanced or force-pushed. The existing Pages site therefore does not yet
contain this status. A later publication needs an explicitly authorized route.

## Foundry handoff

**matumbo: pull Foundry.** Pull the latest verified Foundry source into an isolated review workspace using the existing source/import path. Preserve the current world and its backup. Review TriBrain draft PR #64 at the pinned commit below. Record the exact Foundry revision and report whether the pull succeeded. Do not merge main, activate candidates, or deploy production Foundry. This is a posted instruction; acknowledgment and execution have not been verified.

The existing durable crew channel is the [PR #35 conversation](https://github.com/carltheghost/matumbo-living-reality/pull/35),
as defined by `docs/TRIBRAIN-33-COORDINATION.md`. A posted comment proves only
publication, not a matumbo acknowledgment or completed pull.

## Verification and remaining scope

See the adjacent `2026-12-14-tribrain-status-verification.json`. It records evidence parity, HTML checks and local HTTP routes. Browser rendering
was attempted but blocked by the unavailable Chromium executable; no desktop,
touch, keyboard or reduced-motion runtime acceptance is claimed.
The original 39 test-method and benchmark results remain pinned to PR #64; this
status edit does not relabel them as a new Windows, GPU or live-demo test.

The referenced `.tumbo/continuity` files are absent from the inspected tree;
available AGENTS, coordination packet, interfaces and ownership were read. The
task modifies no runtime-owned or explicitly forbidden path.
