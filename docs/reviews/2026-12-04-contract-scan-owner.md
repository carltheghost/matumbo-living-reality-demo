# Contract scan owner reconciliation — December 4, 2026

The final 517-path PR #70 audit found that the earlier port had retained the older automatic public-feed scan from main (`72333034`) and omitted PR #70's explicit-action boundary test. This was a substantive gap, not a cache-query difference.

The integration restores #70's visible Scan and Refresh evidence entry points through one shared in-flight promise. Mount, timer, online, pageshow and visibility events no longer issue public contract-feed requests. Existing local contract ticks, persisted proposal queues, approval, grading, settlement, the exact-unit house-pool owner and current workbench remain intact. A completed scan republishes graded results through those same owners. A failed scan remains observable and a later explicit action can retry.

The original boundary regression is retained. Two additional tests execute the production scan-owner block to prove that mount makes no request, concurrent explicit actions share one result, grading updates the existing presentation once, and a provider failure remains visible without blocking a later request. The existing mounted Scan button and canonical flow tests remain part of the focused gate.

This change makes the older main scan policy subordinate to the later reviewed PR #70 explicit-action boundary; it does not replace the canonical contract domain or create another ledger.
