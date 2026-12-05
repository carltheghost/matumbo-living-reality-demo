# Converged ObjectSpace — Runtime Interface Map

Base: current main checkpoint `22480b6b07e2da117855ae0b2b81e14207373341`.

## Canonical ownership

| Responsibility | Canonical implementation | Boundary |
|---|---|---|
| Object identity, placement connection and typed content | `src/domains/object-space.js` | Public ObjectSpace validation; no camera ownership |
| Observer movement and camera | `src/render/world-movement.js` (#205) | Sole camera authority on the existing Three.js renderer |
| Public runtime facade | `src/render/object-space-runtime.js` | Enter, move, content, region, nested travel, gates, exit, snapshots |
| Hierarchy/content navigation | `src/render/object-interior-hierarchy.js` | Pure hierarchy adapter; no camera, zoom, float or reverse state machine |
| Local-space safety | `src/render/interior-navigation-safety.js` | Bounds, collision/clearance and restoration primitives from #208 |
| Generic information projection | `src/render/object-space-information.js` (#215) | Six evidence lenses, history and canonical nested references |
| Object-One 3.1 projection | `src/domains/object-interior-content-contract.js` (#217) | Identity, six lenses, history/deeds, nested contents and integrity |
| Original Seal authority | `src/domains/original-seal.js` (#211) | Exact canonical implementation and authenticated four-region snapshot |
| Interior Gate authorization | `src/domains/interior-gates.js` (#217) | Verified relationship plus exact destination inspect authorization |
| Home anchors | `src/domains/home-anchor.js` | Authored/owner-approved anchor, revision CAS, recovery lease |
| Durable anchor authority | `services/vivo/server/app.py` | Authenticated SQLite anchor records and append-only deeds |
| Multi-endpoint presentation | `src/presentation/object-space-presentation.js` (#215) | ViewContext-bound read-only endpoint envelope and content parity |

## Non-negotiable rules

1. #205 owns the only camera and movement runtime.
2. ObjectSpace is the public object/place/content interface.
3. #209 contributes hierarchy semantics only; its independent navigator is retired.
4. #208 contributes safety tests/primitives only; its independent controller is retired.
5. #210 remains deprecated until equivalent restoration/bounds tests pass.
6. #211 is the sole Original Seal authority; #217 must not replace its domain file.
7. #212 content and placement requirements are absorbed into the canonical ObjectSpace and home-anchor paths.
8. #213 remains closed.
9. #218's adapter is represented by the single #219 runtime facade; no second public adapter is added.
10. Missing information remains explicitly missing. Renderer geometry is a read-only projection, never a source of evidence.

## Home-anchor policy

- Schema: `matumbo.home-anchor/v1`.
- Coordinate frame: parent-local.
- Default radial drift: `Dmax = 0.05 × max(abs(localScale.x), abs(localScale.y), abs(localScale.z))`.
- Authored canonical and owner-approved anchors are authoritative.
- Renderer-observed poses are temporary diagnostics only.
- Missing anchors remain unanchored until owner registration.
- Permanent relocation: authenticated owner + expected revision CAS + movement deed.
- Temporary recovery: explicit system-recovery policy + short-lived revision-bound lease + recovery deed; permanent anchor does not change.
- SQLite remote service is the authority. Browser localStorage is cache only.
- Phone and receiver poll the same world/version/object record. Independent per-device anchor stores are forbidden.

## Integration sequence

Canonical record → ObjectSpace validation → content manifest → region selection → geometry staging → #205 movement → hierarchy commit → snapshot/presentation publish.

On any failure before commit: abort the pending transition, restore the prior observer pose, dispose staged geometry, and leave the hierarchy unchanged.

## Release boundary

A branch or PR is not deployed. Acceptance requires completed green CI, Tumbo-approved merge, GitHub Pages publish, live build identity verification, and physical phone/headset/TV/projector tests.
