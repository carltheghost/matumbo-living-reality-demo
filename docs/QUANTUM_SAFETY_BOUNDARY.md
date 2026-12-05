# maTumbo quantum-work safety boundary

**Status:** safety implementation proposal; PR-only until reviewed and merged.  
**Scope:** compartment authorization, Ω-never-the-production-lock policy, binding disputes, and honest security boundaries.  
**Not included:** cryptographic primitive implementation, ObjectSpace/presentation-host integration, key management or recovery, Music, Lens changes, deployment, or certification.

## The honest line

This work must not be advertised as **"quantum encryption"**. It does not create or certify a proven quantum-proof cipher. The recovered design document is a restatement of prior work, not a security certification or proof of live deployment.

Morphogenic Cipher Ω / Ω-Graph / Ω-Shield are experimental research. The custom graph has no established post-quantum security level. Reversibility, bijectivity, diffusion measurements, geometry, object coordinates, hidden rooms, or a large state space do not establish cryptographic security. Ω receives no production confidentiality, integrity, signature, sealing, identity, or authorization credit.

The production crypto policy accepts only standard primitives for their specific roles: ML-KEM-768 for key encapsulation, AES-256-GCM for payload encryption, ML-DSA-65 plus ECDSA-P256 over the same versioned statement for the documented hybrid signature, and SLH-DSA as an optional additional NIST signature. X25519 is permitted only as the documented classical component of an authenticated, reviewed hybrid key-establishment protocol. HKDF-SHA256 and SHA-256 are supporting derivation/hash roles. ECDSA-P256 is a classical companion, not a post-quantum algorithm; its use does not make the hybrid signature quantum-resistant by itself. NIST FIPS 186-5 specifies ECDSA for digital signatures, while NIST notes classical signature algorithms in that standard are not expected to resist large-scale quantum attacks ([NIST FIPS 186-5](https://csrc.nist.gov/pubs/fips/186/5/final)). This policy module does not implement those primitives or prove their correct implementation.

The production suite selection must be authenticated by the host's trusted verifier. A missing verifier, invalid signature, unknown primitive, incomplete suite, or unreviewed hybrid selection fails closed. There is no classical-only fallback and no Ω fallback. The safety helper also requires both the ML-DSA-65 and ECDSA-P256 verification results to be exactly true for the same versioned statement; it does not perform either signature verification itself. The optional SLH-DSA component is separately allowlisted and does not replace the required pair.

## Compartment authorization contract

`services/vivo/server/compartment_permissions.py` is a server-side policy gate. A grant is bound to:

- recipient principal and device;
- world and world version;
- canonical object and compartment, with the gateway region ID bound separately;
- resource class and requested action;
- audience;
- object revision, source revision, and policy epoch;
- active/revoked state and validity window.

The supported resource classes are public appearance, personal content, shared workspace, executable behavior, and sealed history. The supported actions are view, edit, run, share, transfer control, and seal. A visible door, object ID, region ID, coordinate, portal, source reference, or renderer selection is not a grant.

The host supplies trusted session, canonical-compartment, grant, and pending-record adapters. The module reads the current session, canonical scope, and grant twice before issuing a process-local one-use permit. The gateway's `authorization_epoch` is passed into the permission authority and must match the current server-resolved session on both checks and the final release check. The permit has a 30-second lifetime measured with a monotonic process clock (separate from wall-clock grant/session validity), is consumed atomically before the asynchronous final authority recheck so concurrent replay cannot succeed twice, is not a credential, and keeps its random token out of its printable identifier. Expired permits are rejected and converted into pending-binding records. The outstanding permit table is bounded; capacity exhaustion fails sealed. `PermissionEnforcingCanonicalAuthority` implements the existing `CanonicalAuthority.list_allowed()` / `read_allowed()` method signatures. Its trusted `request_for_scope` callback maps the gateway's exact world/version/object/revision/region to a separate canonical compartment ID and supplies the canonical resource class and audience. Both the gateway region ID and canonical compartment ID are independently bound into the grant; the adapter does not assume they are the same identifier. It checks the compartment grant before calling the canonical repository and rechecks the grant after the repository has produced manifest refs or a protected value but before returning them. This adapter supports the gateway's read-only `view` action; edit/run/share/transfer/seal must use their own action services. The host must not fetch or decrypt protected content before the wrapped authority call. The permit is not a credential and must never be serialized to a browser, logged, persisted, or treated as a key.

Delegation is disabled by default. It is accepted only when the canonical compartment policy explicitly allows it and the grant names the authorizing principal. Session view permission and navigation permission do not substitute for a compartment grant. The module never grants agent execution, network, messaging, financial, or spending authority by virtue of opening an object.

### Fail-sealed pending bindings

Every authorization mismatch, missing grant, stale revision, stale policy epoch, expired/revoked session, recipient/device mismatch, or failed final release recheck produces a `matumbo.pending-binding/1` record. The record contains only bounded scope metadata and a generic reason code; it never contains plaintext, ciphertext, keys, private values, or source payloads. The durable store is owner-authority-visible and supports retry/resolution.

If pending-record persistence itself fails, the operation raises `PendingBindingPersistenceError`; no permit is issued and content remains sealed. The caller must not convert this failure into plaintext fallback, deletion, or an untracked discard. The repository currently contains only the storage protocol and an in-memory test double: a production durable store, owner-scoped listing/inspection, and owner-authorized resolution API are not implemented in this PR.

The parallel `quantum/objectspace` branch adds the `contextual_content.py` gateway and defines this exact `CanonicalAuthority` interface, but its own handoff says the production canonical authorization/session resolver is not yet available. This safety PR adds a compatible wrapper, not that missing authority. No durable pending-binding adapter is currently present on `main`. Until the host supplies the real canonical database, authenticated session resolver, grant lookup, and durable owner-visible pending store and wires them into this wrapper, the policy is not an end-to-end deployed content boundary. Synthetic tests prove the wrapper contract only; they do not connect a running public service.

## Ω-never-the-lock enforcement

`services/vivo/server/production_crypto_policy.py` provides:

- purpose-specific primitive allowlists;
- an authenticated, versioned suite-selection check;
- a reviewed-protocol requirement for X25519 hybrid use, with experimental Ω references rejected;
- an operation guard that rejects Ω for sign, seal, and authorize paths;
- a canonical-compartment-ACL requirement for production authorization.

The module is deliberately separate from `crypto_lab` research code. It is a callable policy library, not an interposition layer or sandbox: no production crypto call site in this PR imports it, and it cannot stop a separate implementation from bypassing it. The production crypto implementation must import and call the guard before every production operation and must pass the exact suite selection through the host's trusted verifier. This safety-only PR therefore does not establish repository-wide Ω exclusion by itself. The guard's unit tests prove the guard's own behavior, not integration with a production crypto implementation.

## Identity and binding dispute chain

`services/vivo/server/binding_disputes.py` enforces the requested order:

1. Run all automatic identity/binding checks first.
2. Send the resulting candidates and an evidence digest to AI review.
3. Resolve automatically only when the automatic result and AI result agree.
4. Invoke a human reviewer only when the automatic result and AI result disagree.
5. If both stages are inconclusive, leave the dispute pending; do not invent a binding.

The dispute result has `permission_granted: false` in every case. A resolved identity/binding is not an access grant; it must still pass the compartment authorization contract. Review callbacks receive a digest and candidate IDs, not plaintext, keys, ciphertext, or protected compartment contents.

## Threat model

The implemented policy is intended to reject:

- inspection, editing, execution, sharing, transfer-control, or sealing without an exact current grant;
- cross-world, cross-version, cross-object, cross-compartment, cross-audience, cross-recipient, or cross-device substitution;
- stale object/source revisions and stale policy epochs;
- expired, revoked, inactive, malformed, or replayed grants and permits;
- default or implicit delegation;
- authorization races between the initial check and final release check;
- unknown, downgraded, or experimental cryptographic algorithm selections;
- use of Morphogenic Cipher Ω as a production signer, sealer, or authorization mechanism;
- silent resolution of identity conflicts when algorithms and AI disagree.

## Explicit non-claims and remaining boundaries

This patch does **not** prove or provide:

- post-quantum security for Morphogenic Cipher Ω, Ω-Graph, or Ω-Shield;
- end-to-end integration of the compartment gate into the existing ObjectSpace presentation host or every content-release route;
- a production identity provider, recipient certificate enrollment, hardware-backed custody, independent organizations for share custody, or a KMS/HSM implementation;
- distributed atomic revocation across multiple services, trusted rollback protection, or safe recovery from restoring obsolete authority and keys;
- erasure of plaintext or keys already delivered or copied by an authorized recipient;
- a complete execution sandbox for agent runtime, memory, output, network destinations, recursion, concurrency, or spending;
- truth of signed source claims, legal ownership, license transfer, settlement, or financial finality;
- side-channel resistance, compromised-host resistance, or availability against denial of service;
- browser, physical phone, headset, TV, projector, or live hosted acceptance;
- a live deployment, security certification, or external cryptographic review.

The source document's section 14 also records unfinished full-round independent cryptanalysis, authenticated production recipient identities, independently administered share/key custody, coordinated distributed revocation, trusted rollback protection, protected bootstrap, real renderer integration, and live device acceptance. Historical checkpoint test counts in that document were not rerun by this PR and are not evidence for these new files.

## Acceptance checklist

- [x] Exact grant binding includes recipient/device, object/compartment, action, audience, policy epoch, revisions, and validity window.
- [x] A `CanonicalAuthority` adapter wraps manifest listing and item reads, checking the compartment grant before and after the canonical repository call.
- [x] The gateway authorization epoch and region ID are independently bound; a region-to-compartment mapping does not collapse the two identifiers.
- [x] Missing/invalid authorization produces a recoverable pending-binding record without content or key material.
- [x] Pending-store failure remains fail-closed and issues no permit.
- [x] Delegation is denied unless both canonical policy and the grant explicitly allow it.
- [x] A one-use permit is rechecked immediately before release and fails after revocation or epoch/revision change.
- [x] Ω names and unknown primitives are rejected by the safety policy for production sign/seal/authorize operations.
- [x] Production suite selection requires the host's trusted verifier; missing or failed authentication is rejected.
- [x] Automatic checks precede AI; human review is called only on algorithm/AI disagreement.
- [ ] Eli wires the production crypto module to the policy guard and demonstrates both required signature verifications.
- [ ] Elia wires the compartment authority into the canonical content fetch/decrypt/release path without changing ObjectSpace ownership.
- [ ] The host supplies durable owner-visible pending-binding storage and current canonical/session/grant adapters; the `quantum/objectspace` branch supplies the gateway interface but not those production authorities.
- [ ] Independent custody, coordinated revocation, rollback protection, protected bootstrap, and live device acceptance are verified.
- [ ] Tumbo reviews and merges the PR; deployment is separately published and verified on the live demo URL.

## Section map to the recovered design

| Implementation/documentation | Source location |
|---|---|
| `compartment_permissions.py` | Section 10, “Compartments and enforced permission”; grant binding, default-deny, current authority checks, pending binding |
| `binding_disputes.py` | Section 2's `disputeResolution` policy (`algorithms-then-ai-then-human-on-disagreement`) and Section 10 identity/permission boundaries |
| `production_crypto_policy.py` | Opening lines 13–18; Section 5's research-only boundary; Section 9's standardized primitive roles and authenticated hybrid selection |
| Threat model, honest wording, and remaining boundaries | Opening lines 13–18; Sections 5, 9, 10, and 14 |
| Tests | Section 14 acceptance evidence for the new safety contract only; they do not rerun or replace historical checkpoint tests |
