"""Deterministic identity/binding dispute order: algorithms, then AI, then human.

This module resolves a candidate binding only. Its result is not a permission
grant and must still pass CompartmentPermissionAuthority.
"""
from __future__ import annotations

import inspect
import re
from typing import Any, Callable, Mapping, Sequence

_SHA256 = re.compile(r"^sha256:[0-9a-f]{64}$")
_BINDING_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$")


async def _call(port, *args, **kwargs):
    result = port(*args, **kwargs)
    if inspect.isawaitable(result):
        result = await result
    return result


def _candidate(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or not _BINDING_ID.fullmatch(value):
        raise ValueError("BINDING_DISPUTE_CANDIDATE_INVALID")
    return value


async def adjudicate_binding_conflict(*, evidence_digest: str,
                                      automatic_algorithms: Sequence[Callable],
                                      ai_review: Callable,
                                      human_review: Callable | None = None) -> Mapping[str, Any]:
    """Run every automatic check first; consult AI second; call a human only on disagreement.

    Reviewers receive a digest and candidate IDs, not plaintext, keys, ciphertext,
    or the protected compartment contents. An unresolved result never authorizes
    access; it remains pending for later review.
    """
    if not isinstance(evidence_digest, str) or not _SHA256.fullmatch(evidence_digest):
        raise ValueError("BINDING_DISPUTE_EVIDENCE_DIGEST_REQUIRED")
    if not isinstance(automatic_algorithms, Sequence) or not automatic_algorithms:
        raise ValueError("AUTOMATIC_BINDING_ALGORITHMS_REQUIRED")
    if not callable(ai_review):
        raise TypeError("AI binding reviewer required")
    if any(not callable(check) for check in automatic_algorithms):
        raise TypeError("Every automatic binding check must be callable")

    algorithm_candidates = []
    for check in automatic_algorithms:
        algorithm_candidates.append(_candidate(await _call(check, evidence_digest)))

    non_null = {candidate for candidate in algorithm_candidates if candidate is not None}
    algorithm_result = next(iter(non_null)) if len(non_null) == 1 and all(
        candidate is not None for candidate in algorithm_candidates
    ) else None

    ai_input = {
        "evidence_digest": evidence_digest,
        "algorithm_result": algorithm_result,
        "algorithm_candidates": tuple(algorithm_candidates),
    }
    ai_result = _candidate(await _call(ai_review, ai_input))

    algorithm_stage = {
        "status": "complete" if algorithm_result is not None else "inconclusive",
        "result": algorithm_result,
        "candidates": tuple(algorithm_candidates),
        "evidence_digest": evidence_digest,
    }
    ai_stage = {
        "status": "complete" if ai_result is not None else "inconclusive",
        "result": ai_result,
        "evidence_digest": evidence_digest,
    }

    if algorithm_result is not None and algorithm_result == ai_result:
        return {
            "schema": "matumbo.binding-dispute/1",
            "status": "resolved",
            "resolved_binding_id": algorithm_result,
            "resolution_source": "algorithm-ai-agreement",
            "algorithm_stage": algorithm_stage,
            "ai_stage": ai_stage,
            "human_stage": {"required": False, "status": "not-required", "result": None},
            "permission_granted": False,
        }

    if algorithm_result is None and ai_result is None:
        return {
            "schema": "matumbo.binding-dispute/1",
            "status": "pending",
            "resolved_binding_id": None,
            "resolution_source": None,
            "algorithm_stage": algorithm_stage,
            "ai_stage": ai_stage,
            "human_stage": {"required": False, "status": "not-required", "result": None},
            "permission_granted": False,
        }

    if human_review is None:
        human_result = None
        human_status = "required"
    else:
        human_result = _candidate(await _call(human_review, {
            "evidence_digest": evidence_digest,
            "algorithm_stage": algorithm_stage,
            "ai_stage": ai_stage,
        }))
        human_status = "complete" if human_result is not None else "pending"

    return {
        "schema": "matumbo.binding-dispute/1",
        "status": "resolved" if human_result is not None else "human-review-required",
        "resolved_binding_id": human_result,
        "resolution_source": "human-after-disagreement" if human_result is not None else None,
        "algorithm_stage": algorithm_stage,
        "ai_stage": ai_stage,
        "human_stage": {"required": True, "status": human_status, "result": human_result},
        "permission_granted": False,
    }
