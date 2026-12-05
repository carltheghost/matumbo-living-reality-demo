# Bounded cache update for the reviewed backlog

Base: `02495752200f294be383d93a5b01dcea440737fc`.

Release token: `20261204-reviewed-backlog1`.

## Problem

A new main entry does not change the URLs of its imported modules. Existing
browsers could therefore keep the former seven-form registry, old layout and
timeline rules, old owner implementations, or the old Assembly stylesheet.
Assembly and scene used one registry token while Creator used another. In
addition to omitting the new forms, a cached registry would lack the new named
facet export required by the updated renderer.

## Scope

The update changes **59 explicitly reviewed references across 26 source files**.
It does not introduce a new release architecture or change implementation
logic. Removing the cache query strings from each before/after source produces
identical text.

The 32 form references converge on these existing pure modules or instance
factories:

- Creator descriptor, Ourplace Studio domain and renderer, and Creator Studio
  tools;
- form registry, living surface layout, lens/object presentation engines,
  timeline and workspace;
- native contract organism, Assembly scene and Assembly owner.

Every incoming reference to those 13 targets in the production source now uses
the same release token. This includes the new geometry/tracking/Creator modules'
outgoing imports, without creating unnecessary new entry URLs for those new
modules. The Assembly stylesheet uses the same release token.

The remaining references refresh the documented Rooms/conversation,
Person, Chess, Mascot/presence, City, Feature Navigator, Command Deck, YouTube,
Block World and mobile panel/token-trade paths. Main, universal bridge, Command
Deck and mobile-chrome HTML entries are updated. The universal bridge's feed
import and re-export both use the same new URL for the #65 provenance repair.

After coordination with the economics reviewer, Web+AI's five existing query
imports for compute account, exchange, vault, timeline and policy were refreshed,
along with the Web+AI parent entry. Their identity-bearing maps are local to
factory instances. The current injected economic runtime instances remain in
use; no replacement owner was added.

## Identity boundaries preserved

The verification checked **39 protected production import references** against
the base. Portal session imports, canonical token and token-activity owners,
Creator economy, ViewContext, SessionContract and the geometry artifact store
retain their exact existing URLs. This preserves module-level issuer, session,
custodian and WeakMap identity boundaries. In particular,
`creator-economy.js` remains an unversioned shared owner; only its pure registry
and descriptor dependencies receive the release token.

The phone service-worker cache version is untouched. The parent is integrating
the separate BFCache lifecycle change; this commit changes only the HTML entry
queries and the reviewed module/stylesheet references.

## Verification

- **203 focused tests passed**, covering real Three.js named geometry and
  reading anchors, Creator forms and sessions, Studio, timeline/batch/workspace
  return, portal lifecycle/foreign-session rejection, canonical identity,
  SessionContract, shared economics and Web+AI.
- **3,348 full Node tests passed**, 113 suites, no failures or skips.
- All 32 form imports resolve to the agreed release token.
- All 39 protected imports are unchanged.
- JavaScript syntax and `git diff --check` pass.
- The before/after source comparison confirms cache queries are the only code
  changes.

Session evidence: `evidence/bounded-cache-changes.json`,
`evidence/bounded-cache-graph-verification.json`,
`evidence/bounded-cache-focused.log`, and `evidence/bounded-cache-full-node.log`
in the shared review workspace.

No remote write, provider request or local browser execution is claimed.
Next step: integrate this commit with the parent BFCache change, run the exact
combined build through native browser CI, then verify a returning browser can
open all ten forms and use the existing Creator, workspace and shared owners.
