# Reality Lens portable delivery review — December 4, 2026

Source: PR #70 at `706e6b5d12801d4cf7649aa67f6ac5609702f2a1`. This lane preserves the current public Pages pipeline and optional local memory launcher while adapting the portable delivery work.

## Decisions

- The new Python static builder includes current `services/vivo/web`, phone service worker, root browser routes, local vision assets, and the existing canonical source/Three.js vendor tree. It keeps the current Pages preflight, exact-bundle browser check, deployment access, and live proof stages. It writes the source revision to `build.txt`; no old alternate renderer is inserted.
- Build and package outputs must be separate from runtime sources and fresh. Hidden files, symbolic links, arbitrary root JavaScript/configuration, and server scripts are excluded. The existing public credential scanner runs before a package can succeed. ZIP entries use stable timestamps and a per-file SHA-256 manifest; the package does not deploy or contain provider credentials.
- `npm run dev` uses the existing loopback-only static preview with live revisions. PR #70's Vite wrapper and its old dependency lock are superseded by that equivalent local workflow; no new bundler is needed for the current import-map application. The preview now serves the current root/phone/model assets, includes vision files in revision changes, and retains read-only, path, and symlink boundaries.
- Existing `run_local.bat` behavior and its optional memory API are retained. `run_local.bat provider` adds PR #70's verified provider bridge launch, with a separate process ownership record; `run_local.bat stop-provider` stops only that verified instance. The provider bridge must already exist in the composed Rooms/My GPT lane. It reports read-only status without attempting authentication or inference. `scripts/package-portable-demo.ps1` exposes the new portable packager while retaining the original package command.
- Original generic launcher file names are intentionally mapped to provider-specific commands to avoid replacing the previously working memory launcher. Current feature count is discovered, not pinned to an old catalog count.
- Original one-off QA pages and verification scripts are historical evidence in the preserved source branch. Current browser workflows exercise the native owners instead of those old semantic-surface fixtures.

## Verification

At this lane checkpoint: 10 focused Node tests passed, including real HTTP allowlist/revision/symlink checks and both launcher contracts; two executable Python build tests passed; five existing remote-boundary tests passed. Full actual-package byte reproducibility runs after composition with the model assets. Windows launch/reuse/guarded-stop is a dedicated Windows CI gate; no Windows process success is claimed from Linux.

Next: compose tracking assets and provider bridge, run the exact package tests and the current browser/Windows checks, then publish the exact tested commit through the existing PR and Pages pipeline.
