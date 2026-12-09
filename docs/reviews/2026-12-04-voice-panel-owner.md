# Voice panel ownership reconciliation — December 4, 2026

PR #70 excludes the Voice controller and its descendants from the generic floating-panel collectors. The earlier integration retained only the Tracking exclusion, so the desktop grip manager or mobile dock/keeper could take over the dedicated Voice aside.

A small shared ancestry predicate now excludes both current Voice and Tracking owners from all three collectors: centered surfaces, mobile panels and the tab registry. This also covers nested asides, explicitly floating descendants and non-aside overlay entries. Their own focus, visibility and capture lifecycle stays authoritative. Ordinary floating feature windows and the explicitly registered View toolbar retain their current controls and dock behavior.

The focused desktop/mobile/voice suite passes **110/110**, with no failures or skips. New tests mount the actual centered manager and tab dock, preserve a voice parent and nested controls, keep mobile voice media open when another feature opens, and verify that ordinary panels and the existing View registration still work. Fresh full browser CI remains part of the composed candidate gate.
