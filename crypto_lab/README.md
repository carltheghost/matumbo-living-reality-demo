# Core crypto and isolated Ω research lab

## Production lock

`production_crypto.py` is the production-facing cryptographic slice. It uses only established primitives:

- ML-KEM-768 for per-recipient share wrapping.
- TLS 1.3 `X25519MLKEM768` for the network-session hybrid key exchange (RFC 10024).
- ML-DSA-65 plus NIST P-256 ECDSA for dual signatures over the same versioned statement. This is a maTumbo application envelope around two standard signature primitives, not a claim of an X.509 composite-signature profile.
- AES-256-GCM for payload and share encryption with associated data.
- HKDF-SHA256 for share-wrapping key derivation.

The host TLS terminator must provide trusted metadata for the negotiated TLS version and group. `validate_tls13_hybrid_metadata` rejects anything other than TLS 1.3 and `X25519MLKEM768`. The live loopback test starts an OpenSSL server configured with only that group and verifies that a classical-only X25519 offer fails.

The module does not manage long-term keys, authenticate recipient enrollment, store/recover custody shares, coordinate revocation, or implement ObjectSpace authorization. Those authorities must be provided by the host. A public-key fingerprint is a key pin, not proof of human identity or certificate trust.

The repository already pins `cryptography>=50,<52` in `requirements-gpt.txt`. On that supported production dependency, the module uses the native ML-KEM-768 and ML-DSA-65 APIs. `openssl_cli_provider.py` is a test-only compatibility adapter for older local Python environments; it does not replace the production dependency or provide key custody.

## Key lifecycle, recovery and relic history

See KEY_RECOVERY.md for the Eliana slice: active/retired/revoked key versions, independently authorized two-of-three Shamir recovery, ML-KEM share wrapping, dual-signed accepted relic history, trusted checkpoint recovery and Frozen Relics.

The key/recovery layer requires host-provided KMS/HSM custody, three separately administered share custodians and an external monotonic checkpoint authority. Keypairs must be generated inside those custody services; private material must not be generated in the application and imported afterward. In-memory test adapters declare TEST_ONLY and are rejected by default; tests must opt in explicitly with allow_test_adapters=True. Production adapters must declare PRODUCTION_READY=True, which is an integration assertion rather than proof of independent administration. The recovery API requires a separate custodian-scoped grant for each service; each service must verify the grant and current policy independently.

## Experimental boundary

`omega_graph.py`, `omega_graph_v2.py`, and `omega_shield.py` are retained verbatim from the recovered appendix as research-only implementations. They are not imported by `production_crypto.py`. The graph is an unauthenticated reversible permutation and receives no security credit. AES-256-GCM supplies the confidentiality and integrity in Ω-Shield's experimental envelope.

`test_omega_shield_mlkem.py` exercises the recovered share-transport AAD domain exactly:

`maTumbo/OmegaShield/ML-KEM-768/share-lab/v1`

It uses the native OpenSSL-backed ML-KEM API when available and the test-only OpenSSL CLI adapter otherwise. It is a transport experiment, not production recipient onboarding, sender authentication, network protocol, or custody.

## Install and run

```sh
python -m pip install -r requirements-gpt.txt
python -m unittest discover -s . -p 'test_*.py' -v
```

The TLS handshake test skips only when the system OpenSSL does not expose `X25519MLKEM768`. A skipped test is not a verified hybrid handshake. Production deployments must configure their TLS terminator to require the exact group and must not offer a classical-only fallback.
