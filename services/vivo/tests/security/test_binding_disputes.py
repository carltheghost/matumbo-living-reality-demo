import unittest

from services.vivo.server.binding_disputes import adjudicate_binding_conflict

DIGEST = "sha256:" + "a" * 64


class BindingDisputeTests(unittest.IsolatedAsyncioTestCase):
    async def test_algorithms_run_before_ai_and_agreement_skips_human(self):
        order = []

        async def algorithm_a(digest):
            order.append("algorithm-a")
            return "object-A"

        async def algorithm_b(digest):
            order.append("algorithm-b")
            return "object-A"

        async def ai_review(evidence):
            order.append("ai")
            self.assertEqual(evidence["evidence_digest"], DIGEST)
            self.assertEqual(evidence["algorithm_result"], "object-A")
            return "object-A"

        async def human_review(evidence):
            order.append("human")
            return "object-B"

        result = await adjudicate_binding_conflict(
            evidence_digest=DIGEST,
            automatic_algorithms=[algorithm_a, algorithm_b],
            ai_review=ai_review,
            human_review=human_review,
        )
        self.assertEqual(order, ["algorithm-a", "algorithm-b", "ai"])
        self.assertEqual(result["status"], "resolved")
        self.assertEqual(result["resolution_source"], "algorithm-ai-agreement")
        self.assertFalse(result["permission_granted"])
        self.assertFalse(result["human_stage"]["required"])

    async def test_human_is_called_only_after_algorithm_ai_disagreement(self):
        order = []

        async def algorithm(digest):
            order.append("algorithm")
            return "object-A"

        async def ai_review(evidence):
            order.append("ai")
            return "object-B"

        async def human_review(evidence):
            order.append("human")
            return "object-C"

        result = await adjudicate_binding_conflict(
            evidence_digest=DIGEST,
            automatic_algorithms=[algorithm],
            ai_review=ai_review,
            human_review=human_review,
        )
        self.assertEqual(order, ["algorithm", "ai", "human"])
        self.assertEqual(result["status"], "resolved")
        self.assertEqual(result["resolved_binding_id"], "object-C")
        self.assertEqual(result["resolution_source"], "human-after-disagreement")

    async def test_algorithm_disagreement_then_ai_candidate_requires_human(self):
        called = []

        async def algorithm_a(digest):
            return "object-A"

        async def algorithm_b(digest):
            return "object-B"

        async def ai_review(evidence):
            called.append("ai")
            self.assertIsNone(evidence["algorithm_result"])
            return "object-A"

        async def human_review(evidence):
            called.append("human")
            return None

        result = await adjudicate_binding_conflict(
            evidence_digest=DIGEST,
            automatic_algorithms=[algorithm_a, algorithm_b],
            ai_review=ai_review,
            human_review=human_review,
        )
        self.assertEqual(called, ["ai", "human"])
        self.assertEqual(result["status"], "human-review-required")
        self.assertTrue(result["human_stage"]["required"])

    async def test_both_inconclusive_remain_pending_without_human(self):
        called = []

        async def algorithm(digest):
            return None

        async def ai_review(evidence):
            called.append("ai")
            return None

        async def human_review(evidence):
            called.append("human")
            return "should-not-run"

        result = await adjudicate_binding_conflict(
            evidence_digest=DIGEST,
            automatic_algorithms=[algorithm],
            ai_review=ai_review,
            human_review=human_review,
        )
        self.assertEqual(called, ["ai"])
        self.assertEqual(result["status"], "pending")
        self.assertFalse(result["human_stage"]["required"])

    async def test_missing_human_reviewer_leaves_disagreement_pending(self):
        result = await adjudicate_binding_conflict(
            evidence_digest=DIGEST,
            automatic_algorithms=[lambda digest: "object-A"],
            ai_review=lambda evidence: "object-B",
        )
        self.assertEqual(result["status"], "human-review-required")
        self.assertEqual(result["human_stage"]["status"], "required")

    async def test_bad_evidence_digest_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "EVIDENCE_DIGEST"):
            await adjudicate_binding_conflict(
                evidence_digest="plaintext-is-not-a-digest",
                automatic_algorithms=[lambda digest: "object-A"],
                ai_review=lambda evidence: "object-A",
            )


if __name__ == "__main__":
    unittest.main()
