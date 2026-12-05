# Music owner/listener browser acceptance — 2026-12-05

## Checkpoint and scope

This continues PR #237 (`quantum/review-integration`), based on the verified
`eed3d283870e3a639fa36c2d0e720627e54534db` checkpoint. It incorporates integration
head `d5ef502be397060e48c486ab30e61f633466d7c5`. The imported crypto files, focused
workflow, and serialization checkpoint match core PR #230 at
`e45b93c01ae8396654b127f31694ecfd5f10f257` exactly. The ObjectSpace import is retained.

The executable candidate is `aadbf2cf60191e2069404acccafde6d51192872b`, Git tree
`37d9ca2293ef1745d34a5de7e02d85deed565119`. Local candidate
`bd1de4388c3a04089ee51b48134e4e893a31b054` has the same complete tree. The connected
GitHub write path verified every changed blob and the complete tree before moving
the review branch. No main merge, hosted edit, deployment, or Lens URL change is
part of this checkpoint.

Music continues to use the existing `youtube` feature, `youtube-player-console`
surface, Three.js renderer, camera, controls, and object roots. Its authority is
the existing PC-local Python service. Protected production ObjectSpace routes
remain unmounted. The independently stored Music object/lineage is not evidence
that the canonical protected ObjectSpace binding has been activated.

## Failures found through the real path

| Counterexample | Repair | Regression boundary |
| --- | --- | --- |
| The actual owner launcher and invitation emit `?feature=music`, but initial navigation accepts only the registered `youtube` identity. The app boots without attaching Music. | Resolve the public alias to the existing feature at initial navigation, selection, and history restoration. | Actual emitted launch/invitation URLs; route-family tests retain every existing feature and reject unknown identities. |
| The main entry supplies no search adapter, so configuring the local server cannot make in-object search reach its existing endpoint. | Wire `createAuthorizedYouTubeSearch`, which uses the same-origin authorized endpoint only after an explicit search. | Browser observes the real server's honest 503 with an empty fixture key. Existing provider tests cover normalization and endpoint boundaries. |
| Owner Studio text and the signed private relic appear in the public Music diagnostic snapshot, while browser storage excludes both and backups exclude Studio text. | Provide a positive metadata-only diagnostic projection. The private client view remains available to the authorized interior renderer. | Browser checks diagnostic/storage exclusion and Studio exclusion from backups; generated role/payload-size cases exclude protected values, capabilities, raw errors, and unknown private fields. |
| A more-specific Assembly grid rule redisplays the search form for a read-only listener. | Apply the compact search layout only outside listener mode. | Rendered visibility assertions for search, audio import, export, and all owner library tabs. |
| A fresh owner link opened in the existing tab after authority restart returns to the home feature and does not claim its ticket. | Reuse alias resolution during history navigation and reconnect when an already mounted Music surface receives a fresh ticket. | Authority restart, same-tab fresh launcher link, preserved object/lineage/Studio/relic, and revoked invitation replay. |
| A fresh ticket arriving during an earlier connection is coalesced away, leaving the fragment present and making zero claims. | Remove the fresh fragment, invalidate the stale private read, and serialize its claim after the active connection. Keep the explicit active-mutation guard. | Both owner and listener outcomes; one claim, clear-before-claim ordering, no ticket in observable state. |
| The wave contour clips the phone Back button. Chromium reports that the Three canvas intercepts the tap. | Retain canonical shape/profile padding and reserve a safe vertical inset for Music's non-profiled wave surface. | Real touch activation, Back hit testing and target size, plus shared-reference hit testing. No forced clicks, silhouette replacement, or renderer replacement. |

The phone Back failure was also reproduced in GitHub Actions run
[47573900590](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47573900590)
on the preceding candidate. That run passed the desktop restart journey before
failing the phone tap; it is a retained counterexample, not final acceptance.

## What the browser test actually does

`tests/music-browser-server.py` starts the real `serve_music.make_server` with
native cryptography and a temporary state directory outside the document root.
Owner tickets are minted through the existing OS-local method and travel only
over the child process's private pipe. No HTTP ticket-mint endpoint, fake session,
provider credential, or crypto adapter is introduced.

`tests/browser-music-owner-listener.mjs` opens the full main application in isolated
owner and listener browser contexts. Desktop controls receive keyboard activation;
phone controls receive touch taps. The phone context is 390 × 844 with reduced
motion. Each journey checks:

1. The real launcher URL opens Music and removes its ticket fragment. The session
   cookie is HttpOnly, SameSite Strict, and restricted to the Music API path.
2. Explicit search reaches the local server; an unconfigured provider stays
   unavailable. Pasted provider references still build the queue.
3. Studio edits receive real accepted receipts. Escape and Back move from Studio
   to the interior and then to the queue, one level at a time.
4. A queue, favorite, and named playlist persist. Sharing copies the playlist
   references into the authority's protected view.
5. The service seals and verifies a real ML-DSA-65 relic. Later live Studio edits
   leave the previously sealed payload and signature unchanged.
6. Studio text is absent from browser object backups. Studio text and signed
   relic bytes are absent from global diagnostics and local storage.
7. The exact emitted invitation opens the listener's bound object and lineage.
   Its response has the exact shared-view field allowlist. Owner controls remain
   hidden, Studio access is disabled, and a forged owner command returns 403.
8. The shared provider reference has a real reachable point inside the rendered
   object. The test does not open the external provider or claim playback.
9. Revoking the invitation and refreshing access clears the displayed playlist.
   A protected read fails, and reload cannot restore the disclosed view.
10. Owner reload preserves identity, queue, favorite, playlist, and Studio.
    Authority restart locks the old session; a fresh owner launch restores the
    same persisted state and relic. The revoked invitation remains rejected.
11. Music navigation preserves the existing renderer, camera, controls, Music
    owner/panel/root, every neighboring object record, and every neighboring
    Three object root.

The fixture records only synthetic test content. Public reports contain bounded
measurements and booleans. Ticket strings are redacted from error stacks; failure
screenshots mask Studio and invitation fields. The authority's database and keys
are never included in browser artifacts.

## Verification

Final browser CI passed on the exact executable candidate `aadbf2cf60191e2069404acccafde6d51192872b`:
[Music owner/listener run 47574587074](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47574587074),
job `145844888184`. Both the desktop keyboard journey and the phone touch /
reduced-motion journey completed every assertion with no page errors. The
machine-readable [evidence checkpoint](evidence/music-browser-2026-12-05.json)
preserves the exact report, source/tree identity, workflow results, and limitations.
The [browser artifact](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47574587074/artifacts/15955289587)
contains the screenshots and raw report; GitHub retains that artifact for seven days.
Exact copies of the CI screenshots are preserved with this checkpoint:
[desktop listener](evidence/music-browser-desktop-2026-12-05.png) and
[phone listener](evidence/music-browser-phone-2026-12-05.png). Their SHA-256 hashes
are recorded in the JSON evidence.

| Measured browser path | Desktop | Phone emulation, touch and reduced motion |
| --- | ---: | ---: |
| Owner opens | 10,325 ms | 6,510 ms |
| Studio save | 5,176 ms | 4,461 ms |
| Listener opens | 15,079 ms | 9,040 ms |
| Refresh after revocation | 7,372 ms | 5,929 ms |
| Back target, width × height | 65.61 × 49.16 px | 64.70 × 48.58 px |
| Back and shared-reference hit tests | Passed | Passed |
| Reload, authority restart, revoked-ticket replay | Passed | Passed |
| Existing renderer / camera / controls / neighbor roots | Preserved | Preserved |

These are observed UI-automation durations, not a device performance budget or
comparative speedup measurement.

The same source revision also passed:

- [Converged ObjectSpace run 47574586893](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47574586893):
  3,524 Node tests with zero failures/skips; 7 authenticated anchor API tests;
  30 native production crypto/serialization tests; 11 Music authority tests; and
  7 Music search tests, with the native gates on cryptography 50.0.0.
- [Portable run 47574587013](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47574587013):
  3,524 Node tests on Ubuntu and 3,525 on Windows, zero failures/skips; 98 Python
  contract/package/launch tests on each platform.
- [Focused crypto run 47574586950](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47574586950):
  38 tests ran successfully on cryptography 51.0.1. The TLS class was skipped
  because the runner's system OpenSSL lacks `X25519MLKEM768`; this CI job does not
  establish a real hybrid handshake.

All 19 workflows on the executable candidate ultimately completed successfully.
The first attempt passed 18 of 19: Creator Economics' `local-owners` job
`145844888271` timed out selecting `nft-atelier` on desktop, with focus on `BODY`
and no page errors. Its separate browser job passed. A single targeted retry,
job `145848472267`, passed without any source change. The original
[failure artifact](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47574586945/artifacts/15955897092)
and [passing retry artifact](https://github.com/carltheghost/matumbo-living-reality-demo/actions/runs/47574586945/artifacts/15955269527)
are retained. The affected economic-owner test, navigation handler, and Assembly
renderer match an earlier passing revision. Intermittent keyboard/attachment
focus loss is an inference, not a confirmed root cause; repeated failures should
be instrumented at that existing handoff. No gate or assertion was disabled.

Local verification already completed during this slice:

- Focused Music suite: 46 passed, zero failures/skips, including the pending-ticket
  regression.
- Full Node suite before the final history/ordering additions: 3,522 passed, zero
  failures/skips. The added history and ordering cases also pass independently.
- Real Music authority: 11 passed; local search server: 7 passed.
- Core crypto: 40 passed, zero failures/skips, including two real loopback hybrid
  TLS tests. Environment: Python 3.12.16, cryptography 50.0.0, OpenSSL 3.5.9.
- The complete local phone-emulated journey passed after the wave-inset repair,
  including restart and revoked-ticket replay. This exploratory run preceded the
  final extra hit-target assertions; final exact-revision acceptance is the CI run.
- The final local desktop journey also passed every assertion on the complete
  source tree identified above, including the explicit Back/reference hit checks.

Reproduce the regular gates from the repository root:

```sh
python -m pip install -r requirements-music.txt
npm install --no-save --package-lock=false fake-indexeddb@6.2.4 playwright@1.57.0
npx playwright install chromium
npm test
npm run test:music
python tests/music-space-authority_test.py
python tests/music_search_server_test.py
npm run test:music:browser
```

For an installed browser/runtime, the harness supports `MATUMBO_CHROMIUM_EXECUTABLE`,
`MATUMBO_NODE_DEPENDENCIES`, and `MATUMBO_PYTHON`. Set
`MATUMBO_MUSIC_BROWSER_EVIDENCE` to an output directory for the report and screenshots.
`MATUMBO_MUSIC_BROWSER_DEVICE` can select `desktop` or `phone-touch-reduced-motion`
for a targeted reproduction; the CI workflow runs both by default.

## Engineering decisions and remaining boundary

The change reuses the existing renderer, local authority, provider adapter, and
navigation owners. It does not duplicate those systems. Diagnostics no longer
need to clone the protected payload merely to expose status. No 100× whole-app
speedup or half-code reduction is claimed. Browser timings include UI rendering
and automation on software Chromium; they do not establish physical-phone GPU
performance.

The tested neighbor baseline preserves records and object roots. It does not
establish a separately pinned/open non-Music panel; that requires a dedicated
journey through the existing inspector lock toggle. The current Assembly has one
mounted live feature surface. Existing pinned-object unit contracts remain in the
full suite.

The next software acceptance gap is an explicitly pinned/open non-Music neighbor
exercised through
the existing inspector lock toggle. Physical-device acceptance and actual provider
playback on the intended authorized host are subsequent release evidence. Production custody/recovery, authorization,
canonical protected binding, host TLS, and the legacy local-format migration remain
separate release gates. Revocation is enforced on the next read/refresh; there is
no claim that already disclosed information can be erased remotely. This remains
a draft candidate for owner review, with no live deployment claim.
