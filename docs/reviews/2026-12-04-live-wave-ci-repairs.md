# Exact integration CI repair checkpoint

Base: `4073d84caee00ec3ea62b3131f3813afc30c6379`.

## Original source runner import failure

The existing `services/vivo/scripts/test.sh` changes its working directory to `services/vivo`. The newly added home-anchor API test imported `services.vivo.server.objectspace_routes`, so discovery failed with `ModuleNotFoundError: services`. This was reproduced using the exact original script, not an alternate invocation.

The test now adds the repository root to its own import path and keeps the same package identity when run from either supported working directory. No original imported source or runner was modified.

Validation: the exact original script passes 104 runtime tests, 26 numerical tests, both original Node checks and web JavaScript syntax checks. The standalone root API invocation passes 7 tests. The source verifier confirms all 140 original runtime/research members remain exact.

## ObjectSpace browser candidate failure

The current default projection contains 102 canonical semantic blocks, including existing owner-bound `contents` records. The ObjectSpace information adapter and smoke candidate predicate ignored `contents`, checking only generic `content`, evidence, history and child links. Thus the real boot supplied no eligible interior candidate even though the existing Block World had useful local contents.

The adapter now exposes each existing `semantic-block-content` as an inert, source-addressed record only when its `ownerBlockId` matches the current canonical block. Its original value, ID, fixture/source description, simulation and non-executable labels are preserved. Foreign-owner and unrecognized-kind entries fail closed. Empty blocks remain empty, missing six-lens evidence stays missing, and local fixture contents are not promoted to verified evidence. No content, identity, session, gate or publication authority is fabricated.

The browser smoke now inspects an actual `contents[index]` entry after entry, checks that its owner matches the selected canonical object and verifies that its simulation label survives. It no longer opens the first missing lens placeholder as acceptance content.

Validation: 3 targeted tests pass, including a complete entry/read/exit through the actual WorldMovement runtime and real Three.js interior geometry using the current world projection. The 91-test ObjectSpace/content group passed before that final integrated regression was added. The full Node suite passes as recorded in the session evidence log. The hosted GitHub browser workflow must rerun against this commit to confirm its real Chromium desktop/mobile path; no local browser result is claimed.

Session evidence: `evidence/live-wave-ci/python-before.log`, `python-after.log`, `python-api-root.log`, `frozen-source-integrity.log`, `node-focused.log`, `node-full.log`.
