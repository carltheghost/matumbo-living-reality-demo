# Protected ObjectSpace encrypted browser acceptance

## Scope and source

This test-only gate continues the saved authenticated-inspection checkpoint against
main `108541b29a97601d9ba40fdc24deb90d1e0ec23e`. It imports the existing gateway,
production crypto policy and primitive implementation, client, inspection adapter,
and shared interior contract. It changes no production module or renderer.

The old fixture returned plaintext and lacked final canonical confirmation. The
current gateway rejects its construction with `TypeError: current encrypted
canonical authorization provider required`. Merely updating source hashes would
not repair that contract mismatch.

The replacement fixture creates synthetic records encrypted with the production
AES-256-GCM implementation and signed with native ML-DSA-65 plus ECDSA-P256. The
production gateway verifies both signatures, decrypts under the exact object,
region, content and revision binding, then confirms the same record is current.
Synthetic session and custody fixtures are confined to this test process.

## Real transport and its trust boundary

`transport.mjs` uses the public Node HTTPS/TLS APIs. The only TCP listener binds
127.0.0.1 and permits TLS 1.3 with exactly X25519MLKEM768. Session caching/tickets
are disabled; any resumed session is rejected before a request is forwarded.
The Python gateway listens only on a Unix socket in a mode-0700 temporary
directory. Every forwarded request replaces reserved metadata headers and carries
a per-run bridge token; the gateway validates that token. Client-supplied headers
cannot choose the asserted protocol or group.

There are two distinct sources of transport evidence:

| Evidence | Meaning |
| --- | --- |
| Node HTTP clients call `getEphemeralKeyInfo()` | Direct observation of their own negotiated X25519MLKEM768 group, TLS 1.3, certificate verification and fresh handshake. |
| Browser requests through the terminator | Group follows from a successful fresh handshake under the server's single-group policy. This is explicitly labeled `single-group-server-policy`, not a server-side negotiated-group getter. |
| Classical-only client | Must fail during TLS negotiation, before HTTP; a generic network error does not count as this pass. |

This boundary assumes Node/OpenSSL enforces its configured group list and the
private Unix channel and bridge token remain trusted. No forwarded client claim
is accepted as TLS evidence. The ephemeral test certificates use RSA-2048/SHA-256:
this proves neither post-quantum certificate authentication nor resistance of the
whole browser application to an active quantum attacker. The gateway verifies the
record signatures; the browser adapter does not independently verify them.

## Checks

The HTTP gate exercises session/Origin denial; opaque manifests; no-store detail;
cross-session/object/region and stale-revision rejection; plaintext-provider,
signature, AES-key, pinned-key, source-revision, content-kind and purpose failures;
record replacement during final confirmation; broker-only and complete-session
revocation during a paused read; and the exact hybrid transport above.

The broker-only case deliberately leaves the canonical session authorized while
revoking its gateway handle. An in-memory mutation removing the gateway's final
handle check releases the synthetic value; the new case detects that mutation.
The earlier combined logout case alone did not isolate this final barrier.

The Node gate runs the exact inspection adapter over those real HTTPS routes. It
checks opaque discovery, detail-only delivery, invalidation, session isolation,
a late response after Back, and a region change.

The browser gate exercises native mouse, keyboard Tab/Enter/Escape, and emulated
390-by-844 touch with reduced-motion preference. It checks visible selected detail,
Back/focus, stale revisions, logout, delayed delivery, reload clearing, reachable
width, trusted input events and page errors. The motion check establishes the
requested media preference; it is not an animation/performance assessment.

## Run and evidence

The dedicated GitHub Actions workflow checks out the exact PR head, installs
Node 24 and native cryptography 50, and runs fixture regression properties,
existing gateway/permission composition tests, real HTTPS preflight and browser
acceptance. It uploads separate receipts and synthetic screenshots even on failure.

On a compatible Unix runner, from the repository root:

```bash
python -m unittest discover -s tests/acceptance/protected-objectspace -p test_harness.py -v
python tests/acceptance/protected-objectspace/run.py --mode http --output browser-evidence/protected-objectspace/preflight
```

The browser mode additionally requires an explicitly disposable, non-root runner
with `MATUMBO_DISPOSABLE_BROWSER_RUNNER=1`. It installs one uniquely named temporary
CA in that runner's existing user NSS database and removes only that entry after
the browser closes. It does not repurpose HOME, disable the Chromium sandbox,
ignore certificate errors or alter browser policy.

The first hosted run passed all 23 HTTP and 7 Node checks, then the downloaded
Chromium failed to start its sandbox under Ubuntu's existing user-namespace
policy. CI uses the runner's installed `/opt/google/chrome/chrome`, whose path
already has Ubuntu's Chrome policy, with `chromium_sandbox=True`. No AppArmor,
sysctl or sandbox-disabling workaround is used.

Every evidence directory must be empty. Earlier receipts/screenshots are never
overwritten. The receipt records the checkout commit, exact production source
blobs, phase statuses and transport scope. HTTP-only completion is
`PREFLIGHT_PASS`; it never changes browser status from `NOT_RUN`.

## Verified before the remote run

On the current source, the local native crypto suite passed 71 tests (including
real hybrid TLS negotiation and classical-only rejection), the gateway suite
passed 9, the permission/gateway composition suite passed 11, and the new fixture
regression suite passed 6. Separate direct Node client probes passed 6 transport
checks. These are separate suite results, not a complete application acceptance.

This workspace refused creation of the Unix backend listener with EPERM. Full
proxy and native browser acceptance must therefore be established by the remote
workflow. The prior local browser administrator restriction remains respected.
No local listener-path workaround or browser retry is a substitute for that run.

## Remaining application gates

- Mount protected routes only with real canonical sessions/grants, authorized key
  custody, durable pending storage and trusted production TLS termination. This
  fixture is never a production authority.
- Recover the original c2effd5 placement checkpoint or reconcile its changes with
  current main explicitly. It is absent from the current repository.
- Run the actual renderer journey: objects on/inside objects, second-session move,
  old-parent route denial, current-route entry, Back/reload, and separately pinned
  and open neighboring objects. This HTML inspection fixture cannot close it.
- Exercise a physical phone and measure input/performance. Emulation cannot close
  that gate.
- Experimental Omega mathematics remains a research claim. These tests provide
  no proof of its post-quantum security. Only an authorized exact tested build may
  be published; this feature branch does not merge or deploy itself.
