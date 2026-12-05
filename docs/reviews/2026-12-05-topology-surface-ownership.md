# Topology surface ownership repair

## Checkpoint and scope

This local candidate starts at `85f1d5989769aa9adabea53af6e7267532bf2783`, after the PR #70/current-main CI join corrections. It preserves the established landing, receiver startup, existing renderer, native geometry, identity/artifact guards, accessibility subscriptions and financial simulation boundary. It does not edit `src/main.js`, CSS, workflows or runtime authority contracts.

The requested continuity directory is still absent at this checkpoint. Existing AGENTS/coordination material and the current PR #70 receipts were read; the sole integrator assigned this isolated surface/topology worktree. This is a local patch and evidence handoff, not a merge or publication.

## Reproduced gap

The shared topology module still wrapped UV endpoint `1` to `0`, assigned several meanings to the same cell and discarded source face indices after filtering degenerate triangles. The renderer selected the first matching face without checking the meaning's UV partition or material slot. Consequently a test could find region metadata while actual geometry had collapsed atlas triangles or unreachable meanings.

Ten regression groups failed on the unchanged base. These also caught face-order-dependent ridge signs, empty/nonmanifold closed shells, stale meanings after same-family upserts and recursive freezing of caller-owned source/content records.

## Repair and preserved behavior

- Keep ClampToEdge UV coordinates and original source face indices. Derive ridge/valley sign from an oriented half-edge. Exclude unused vertices from shells and reject nonmanifold closed-shell claims.
- Clip original UV triangles into complementary partitions when several meanings share a material chart. Preserve source face, topology cell and material ownership. Hit testing checks the actual triangle UV and slot. Text stays clipped inside its assigned area.
- Reconcile same-family content in one `setContent` operation. Keep the existing mesh, canonical owner and valid focus; refresh the existing skin state and accessibility subscribers once. The canonical identity and geometry-artifact mismatch checks remain before mutation.
- Freeze detached JSON-like source/content/accent copies while leaving caller-owned records mutable.
- Retain the current surface renderer's linear roughness map, compact-detail content, owned-geometry disposal, accessibility subscription and interaction semantics. The domain SSF module already had its UV endpoint repair and is not replaced.

The existing topology hit fixture now uses a consistent triangle centroid and original face index. Its earlier arbitrary UV was not a raycaster intersection on that triangle.

## Evidence

The bounded properties cover 1–8 leading degenerate faces; 1–10 unused vertices; 2, 3, 5, 7 and 12 meanings on one chart; all 18 geometry families with seven reachable meanings each; all six grouped cube material slots; repeated schema additions/removals; preserved mesh/focus; and one accessibility notification after a complete update.

Focused surface/topology/canonical-identity checks passed **44 tests**. The complete Node command `node --test --test-reporter=tap tests/*.test.mjs` then passed **3,436 tests in 113 suites**, with zero failures or skips. All five changed production modules passed syntax checks, and Git whitespace verification passed. No tests of actual browser painting, physical touch, camera, XR or phone GPU performance are implied by those results.

The identical pure semantic placement repair was measured with a radius-one 32 × 24 segment sphere, 1,472 faces and seven meanings: median Node placement time improved from 12.42 ms to 5.16 ms across 20 measured iterations after five warmups. One atlas pass visits 1,656 triangles instead of 10,304. This is CPU placement and eliminated painting work, not a frame-rate or 100× speed claim. Correctness helpers increase maintained code; the patch does not claim a 50% code reduction.

Next: the sole integrator cherry-picks this local commit, retains the exact source tree in the existing candidate, and uses fresh browser CI to verify its real native surfaces. Physical-device acceptance remains a separate unresolved gate.
