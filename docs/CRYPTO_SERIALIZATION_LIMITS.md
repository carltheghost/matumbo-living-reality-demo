# Production crypto serialization boundary repair — 2026-12-05

## Scope and inspected checkpoints

This repair addresses the writer/reader size mismatch in PR #230 at
`f2be8913a763702eaf0054063ab747d637cbbf20` and PR #229 at
`4bc7af372ed1c767ab1a5e8abd2427a7950c46e6`.

The same targeted production-code changes and regression module apply to both
branches. PR #229 retains its earlier signature-envelope revision imported from
`9348782028f070ccd8f66972101d3fbd0c31bc2d`; this repair does not migrate signature
formats, mount protected services, merge, or deploy anything.

The applicable checkpoints are `crypto_lab/README.md` and, on integration,
`docs/QUANTUM_INTEGRATION_HANDOFF.md`. The legacy `.tumbo/continuity/STATE.md`,
`OWNERSHIP.md`, and `INTERFACES.md` referenced by AGENTS.md are absent at these
inspected heads. The owner explicitly assigned this repair across both PRs.

## Reproduction and corrected bound

Both original branches pass their existing 17 crypto tests while rejecting their
own valid maximum-size payload envelopes:

| Purpose | Plaintext bytes | Ciphertext Base64URL characters | Envelope bytes | Original decrypt |
| --- | ---: | ---: | ---: | --- |
| `object-content` | 51,995 | 69,348 | 69,632 | Pass |
| `object-content` | 51,996 | 69,350 | 69,634 | Size rejection |
| `object-content` | 65,536 | 87,403 | 87,687 | Size rejection |
| 96 quotes or 96 backslashes | 65,536 | 87,403 | 87,865 | Size rejection |

The former parser budget was `MAX_PAYLOAD_BYTES + 4096 = 69,632`. It incorrectly
budgeted raw plaintext bytes for an encoded JSON packet.

For nonnegative byte count `n`, unpadded Base64URL occupies `(4*n + 2)//3` ASCII
characters. At the unchanged plaintext ceiling, `n = 65,536 + 16` includes the
AES-GCM authentication tag and gives 87,403 characters.

The complete metadata budget is 462 bytes. All envelope fields have fixed size
except the purpose and ciphertext. The 96-character purpose permits printable
ASCII only; quotes/backslashes are the worst JSON case at two bytes each. The
binding is transmitted as a fixed 64-character SHA-256 digest, even when the
trusted binding itself contains large Unicode strings. The nonce is 12 bytes,
encoded as 16 ASCII characters.

Thus the exact current v1 maximum is **462 + 87,403 = 87,865 bytes**. A single
`_encode_payload_envelope` helper now supplies the writer and the maximum metadata
template, so the field layout is not duplicated. The template contains no
ciphertext allocation; its byte count is combined with the arithmetic bound once
at module import. `decrypt_payload` rejects above this cap before JSON parsing.

The Base64URL preflight uses the exact unpadded bound and checks string length
before alphabet scanning or decoding. The decoded-length and canonical-reencoding
checks remain in place.

## Preserved authentication and resource limits

| Boundary | Limit / behavior after repair |
| --- | --- |
| Plaintext | 65,536 bytes; 65,537 rejected before AES encryption |
| Decoded payload ciphertext including tag | 65,552 bytes maximum; 16 bytes minimum |
| Payload envelope | 87,865 bytes maximum, before JSON parsing |
| AES key / nonce / tag | 32 / 12 / 16 bytes |
| Purpose | 1–96 printable nonspace ASCII characters |
| Binding text / revisions | Existing 256-character fields and safe-integer bounds |
| Complete signed statement | 1,048,576 encoded UTF-8 bytes |
| JSON nesting | Existing reader depth cap of 32 |
| Signature context / envelope | 255 bytes / 32,768 encoded bytes |
| Share / share packet | 32 bytes / 8,192 encoded bytes |

Suite, schema, algorithm, exact field set, binding digest, purpose, AES-GCM AAD,
canonical JSON, duplicate-key rejection, safe-integer checks, float rejection,
signature verification and share authentication retain their existing behavior.
No cryptographic algorithm, key derivation, nonce generation, domain, or accepted
wire format changes.

The adjacent audit found one additional producer/consumer mismatch: signed
statement bodies were validated at depth zero, while the reader validates the
whole statement with the body at depth one. A field containing 31 nested lists
could be encoded but could not be signed. The writer now validates the body at
depth one. Thirty nested lists remain signable/verifiable; 31 are rejected at
encoding. The reader limit remains 32.

## Regression coverage and actual verification

The new `crypto_lab/test_serialization_limits.py` contains 23 test methods with
adversarial subcases. It exercises zero/minimum payloads, both former cutoff
neighborhoods, all Base64 residues near 64 KiB, 32 deterministic generated
payload/purpose cases (seed `0x230229`), and all 94 allowed printable ASCII
characters repeated to the maximum purpose length.

The tests distinguish the new outer wire cap from the retained inner payload
cap: a real, correctly authenticated AES-GCM ciphertext over 65,537 plaintext
bytes fits the new JSON budget with a short purpose, yet production decryption
rejects it before constructing its AES cipher. A packet one byte over the outer
cap fails before JSON parsing. Oversized Base64 fields fail before alphabet
scanning/decoding. Maximum-size wrong keys, nonce/ciphertext/tag alterations,
rewritten purposes, and rewritten digests for every binding dimension still
fail authentication. Malformed, noncanonical, duplicate-key, overnested,
wrong-field-set, padded and noncanonical-pad-bit encodings are rejected.

Adjacent boundary tests perform real signing/verifying of an exactly 1 MiB UTF-8
statement with a 255-byte context, reject one byte over each cap, wrap/unwrap all
three share indices, and preserve signature/share envelope preparse caps. The
independent audit measured share packets at 1,959 bytes and native maximum-context
signature envelopes at approximately 5.3 KiB; neither neighboring cap needs
expansion. ECDSA DER lengths can vary slightly between signatures.

Verification environment:

- Python 3.12.16; cryptography 50.0.0 (within declared `>=50,<52`).
- Native `cryptography` ML-KEM-768 and ML-DSA-65 APIs, using bundled OpenSSL 4.0.1.
- System OpenSSL 3.5.9 for the two live loopback TLS tests.
- No CLI PQC test adapter was selected; no tests skipped.

| Verification | PR #230 | PR #229 |
| --- | --- | --- |
| Existing suite before repair | 17 passed | 17 passed |
| New regressions on original production code | Fail as expected: 12 failures, 125 subtest errors | Same |
| Full crypto suite after repair | 40 passed, 0 skipped | 40 passed, 0 skipped |
| Existing/fixed workflow crypto selection | 40 passed | 30 passed |
| Legacy local Music authority | Not part of core slice | 11 passed |
| Music search | Not part of core slice | 7 passed |

The pre-repair failure/error totals are subtest reports, not 137 separate test
methods. Failure includes the original payload defect, early-rejection guards,
and the adjacent statement-depth mismatch. Patched runs pass all 23 methods.

Commands from either repository checkout:

```sh
python -m pip install 'cryptography>=50,<52'
python -m unittest discover -s crypto_lab -t . -p 'test_*.py' -v
```

PR #230's existing workflow discovers the new module automatically. PR #229's
Converged ObjectSpace workflow now explicitly includes it after its existing
native PQC import/key-generation gate:

```sh
python -m unittest crypto_lab.test_production_crypto crypto_lab.test_serialization_limits -v
python tests/music-space-authority_test.py -v
python tests/music_search_server_test.py -v
```

## Release boundary and next step

This is a focused serialization repair. Existing accepted envelope bytes remain
compatible. No frontend paths, hosted settings, permission policy, or experimental
Omega code are changed. The integration module remains an unmounted candidate;
its legacy Music serializer is a different format and does not need a payload
wire-cap change for this patch.

Local verification is not a substitute for GitHub Actions on the updated heads.
Review the exact resulting commits and their CI before any separately authorized
merge or deployment. Reconciliation of PR #229's older signature-envelope revision
with the newer core design remains a separate integration task.
