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

Local TLS tests may skip when the OpenSSL executable or required group is unavailable. The dedicated CI gate sets `MATUMBO_REQUIRE_HYBRID_TLS=1`, requires native ML-KEM/ML-DSA imports, and requires the real loopback handshake and classical-only rejection to execute. The positive loopback test verifies the local certificate and hostname; the negative test requires a fatal handshake alert rather than accepting arbitrary connection failures. Production deployments must independently configure and verify their TLS terminator to require the exact group and reject classical-only fallback. This does not prove deployed TLS, post-quantum certificate authentication, or a complete release.

The application verifies both signatures over the same domain-separated statement and expects a trusted pair of public keys. The host must compare the signed offer against its own original offer/session and enforce freshness and peer identity; the signed statement alone is not a complete network negotiation transcript. Share transport authenticates ciphertext and binding, not the sender's identity. Enforce authenticated enrollment and recovery authorization at the host. AES-GCM uses random 96-bit nonces; key custody must enforce rotation and a conservative per-key encryption budget. Native production operations enforce the declared PQ key types. Older-wheel CLI adapters remain for local testing only. Historical Ω source wording about production candidates is not a production security endorsement.
