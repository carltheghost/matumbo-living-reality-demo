# Information-bearing interiors and home-anchor capability matrix

Date: 2026-12-04  
Base: `8c1a09d61e065e1e4f78eed375a270b65cf9c68e`

## Product rule

An object's interior is its information space, not an empty navigable room. Entering an object must reveal the information actually bound to that object: canonical identity, evidence regions, attached content, provenance, history/receipts, and nested child objects. Missing data must be visibly identified as missing; it must never be fabricated to make an interior appear populated.

Object placement is a separate invariant. Each canonical object may have an owner-defined home anchor. Drift is detected by comparing its current transform position with the anchor; returning it home is a permissioned, revision-checked mutation, never an automatic client-side teleport.

## Information that must appear inside an object

| Interior region | Canonical source | Acceptance condition |
|---|---|---|
| Identity | `identity`, `revision`, `transform` | Stable object/lineage IDs and current transform visible |
| Six evidence regions | `semanticSurface.regions` + `information.evidence.sixLenses` | Six owner-bound region IDs; actual region/evidence values shown |
| Attached information | `information.content` | Every attached content record shown with its ID and content |
| History | `information.transformations`, `information.forecastHistory` | Actual transformations and receipts shown, ordered and attributable |
| Provenance | `information.provenance` | Source references shown without inventing sources |
| Nested objects | Related canonical records with `identity.parentObjectId === parent.identity.objectId` | Child IDs and kinds shown; entering child opens its own information |

A region with an absent binding is `missing-binding`; a valid region with no value is `empty`. Neither is silently populated with placeholder evidence.

## Home-anchor verification

Anchor data is supplied as an explicit collection keyed by canonical `objectId`, with an owner-defined `anchorId` and finite world position.

| State | Meaning | Required behavior |
|---|---|---|
| `at-home` | Distance ≤ configured tolerance | No correction |
| `misplaced` | Distance exceeds tolerance | Show drift and revision-bound correction proposal |
| `missing-anchor` | No anchor for object | Report unanchored; do not invent a home |
| invalid | Non-finite transform/anchor or invalid tolerance | Fail closed |

A correction proposal preserves rotation and scale and includes the current transform revision. Applying it requires the canonical owner/authority's permission and compare-and-swap against that revision. This PR does not apply corrections or claim integration with Eli/Elias's anchor authority.

## Device acceptance matrix

| Device | Required inside-information test | Placement test | Status |
|---|---|---|---|
| Phone | Enter actual coin; render six evidence regions, attached content/history and nested objects; exit to same exterior camera | Detect drift; request owner-authorized return; verify canonical revision | Not physically tested |
| Desktop | Same content regions; keyboard/mouse traversal and nested return | Same drift/correction contract | Automated data tests only |
| TV browser / QR relay | Same object ID/version and information regions; reduced tier must preserve evidence text and nested-object access | Read-only drift display; no unauthorized correction | Not implemented/tested |
| Cast TV | Same receiver application and data snapshot; no empty-room placeholder | Same home anchor identity across session | Not implemented/tested |
| Projector | Legible information regions and nested-object labels at projected scale | Same canonical placement evidence | Not implemented/tested |
| Quest VR | Point/select evidence region, open nested object, exit to prior object/view | Display drift; correction remains authority-gated | Not physically tested |
| AR | Anchored object identity and information overlay; world-anchor drift separated from home-anchor drift | Physical placement acceptance | Deferred |

## Edge cases

- Missing evidence section, malformed contentKey, wrong region owner, duplicate region ID.
- Empty content array and no nested children: show an explicit empty-information state, never an empty decorative room.
- Nested cycles, duplicate child IDs, orphan children and excessive nesting depth.
- Large evidence payloads: paginate/virtualize while retaining counts and source references.
- Sensitive/private content: enforce object visibility and viewer permission before materializing inside.
- Misplaced object with no home anchor: report missing anchor; do not guess.
- Stale anchor revision: correction rejected; re-read canonical state.
- Non-finite positions and extreme distances: fail closed.
- Weak TV: preserve semantic evidence and nested navigation while reducing geometry/effects.
- Camera clipping and tiny interiors: navigation bounds cannot obscure or discard the information surfaces.
- Disconnect while inside: preserve canonical object state; re-entry reloads latest authorized snapshot.

## Evidence levels

- SOURCE: data bindings and identity relationships inspected.
- AUTOMATED: deterministic fixture tests for evidence, nesting, missing data and anchor drift.
- EMULATED: browser viewport/receiver emulator.
- PHYSICAL: exact device/model/browser tested.
- LIVE-HOSTED: exact deployed build and authorized data source tested.

No physical phone, TV, projector, Quest or AR result is claimed by this document.
