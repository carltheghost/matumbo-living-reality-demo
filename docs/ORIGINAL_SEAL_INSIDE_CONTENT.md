# Original Seal — interior-content contract v1

## Rule

An interior is an information address, not an empty navigable volume. Every region in the Original Seal snapshot MUST carry at least one source-addressed content item. Navigation returns that content with the region snapshot. Empty regions are invalid.

The extension is bound to one fully validated `matumbo.living-object/3.1` record by `objectId`. It does not modify the closed Object-One 3.1 schema or create a second world authority. Evidence, provenance, transformations, nested content, integrity and settlement commitments remain sourced from the canonical Object-One record. The Original Seal extension adds title/holder/deed lifecycle and region-to-content addressing.

## Content item shape

Each region content item has:

- `contentId`: stable identifier within the region;
- `kind` and `label`: typed presentation metadata;
- `value`: the actual canonical value or a structured reference;
- `sourcePath`: path into Object-One or Original Seal extension;
- `ownerObjectId`: canonical parent object identity;
- `present`: whether the source value exists.

The public schema requires each region to contain at least one item and fixes `empty=false`.

## Original Seal region map

| Region | Canonical content |
|---|---|
| Outer Ring | Collectible title/edition/creator/genesis date; Object-One identity; deed/provenance index; current lifecycle and holder state |
| Inner Ring | Six canonical evidence regions: `lens:writers`, `lens:h2h`, `lens:form`, `lens:transitive`, `lens:own-read`, `lens:possession`. Each value comes from `information.evidence.sixLenses` with semanticSurface region fallback |
| Seal Chamber | Append-only ownership and transfer history; nested object/content references from `information.content`; transformation deeds; provenance deeds |
| Original Core | Immutable Original Seal genesis; Object-One integrity commitment; settlement/deed commitments from `settlementCapsule`; interior directory |

If a canonical source is genuinely absent, its item remains present as a typed missing-value record with `present=false` and `value=null`. This is an explicit data gap, not a silently empty room. It must never be replaced by fabricated evidence.

## Navigation and permissions

Interior entry requires an authenticated SessionContract `view.inspect` command scoped to the exact session, canonical object ID and region ID. The returned ViewContext snapshot includes the selected region's actual `content` and `contentCount`. It is a presentation projection; it cannot mutate canonical world state.

The existing `inspect` permission is sufficient. SessionContract continues to decide who may inspect; ViewContext describes the region and content currently presented. No new authority or permission bit is introduced.

## Verification

Focused tests assert:
- all four regions are present and non-empty;
- all six evidence IDs are represented in canonical order;
- evidence values are sourced from Object-One;
- outer ring contains title, identity and deeds;
- chamber contains ownership events and nested object references;
- core contains genesis, integrity and settlement commitments;
- content is embedded in the seal snapshot and returned on authorized interior entry;
- object/session/region mismatches fail closed.

This is a domain/data contract. It does not by itself implement the renderer's camera clipping, geometric traversal or visible 3D nested-object mounting.
