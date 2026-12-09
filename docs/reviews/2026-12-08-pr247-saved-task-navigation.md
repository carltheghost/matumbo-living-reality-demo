# PR #247 — saved task navigation continuation

## Baseline and scope
- Parent: `805b826b4552df216e6b889c27dd25cee845bdf2`. PR #247 remained draft/open at inspection.
- Exact-head Actions: 14 successful workflows, one failed Vivo phone stage (run 48005946193).
- Mounted-source job 147272063101 and static-build job 147272063105 both timed out at browser_mission_graph.py:23 on Refresh saved tasks. Prior handoff browser journey passed.
- The existing account component intentionally defaults its native Advanced memory & agent tasks details element to closed at <=700px or coarse pointer. The shared open_agent_panel helper opens the outer panel and leaves this separate disclosure unchanged. Graph, planner and recovery callers were not updated for the compact navigation. Recovery has multiple subsequent reload/world entries.
- No app/runtime, shell cache, storage, grants, identity, permissions or deployment changes. General agent navigation retains its existing behavior. New helper expands only the existing disclosure using click, touch or keyboard and asserts visibility; it does not refresh automatically or change access. Handoff retains the default-hidden assertion.

## Verification
- Local Chromium 5/5 disclosure fixture cases: desktop, compact mouse, compact keyboard, compact touch, wide coarse-pointer. Tested compact default, real native activation, accessible visible refresh button, idempotent open, close/reopen and no automatic refresh. Fixture reconstructs only the inspected native disclosure and exact media rule; it does not verify mounted runtime, mission receipts or IndexedDB.
- Graph test retains prerequisite rejection, explicit prerequisite completion, receipt evidence, reload/resume, no automatic grant, stale recommendation rejection and explicit reassignment. Extends acceptance to dependent completion through the existing owner controls and final UI refresh after reload, exact branch and task/receipt retention, no attachments or recall grants, and no replay. Graph mobile context exercises touch; post-reload navigation uses keyboard.
- Planner and recovery now explicitly open the advanced controls whenever using them, including recovery reentry. Existing mission completion and persisted-state assertions remain.
- Required next gate: exact new-head Vivo phone stage, both mounted-source and static-build jobs; inspect mission graph/planner/recovery JSON and downstream jobs. Until those run, full runtime and persistence acceptance is pending. Local clone failed DNS; no physical Android or deployment claim.
- Do not merge, publish, deploy or rerun unmodified failed jobs. Preserve original PR draft and existing site access.
