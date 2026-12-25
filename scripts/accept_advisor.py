#!/usr/bin/env python3
"""Prove scientific review runs end to end in one workspace, and print the three verdicts.

Every stage of a Core request consults the configured advisor. Without `[advisor]` in
`<workspace>/.bioharness/config.toml` — which the desktop shell writes before it starts the
Receptor — Core records `UNREVIEWED` and the delivery state is never reached. This script drives
one small EXPLAIN request through plan → submit → deliver on that same configuration, so a
release can be checked with one command instead of a click-through.

Run it with the same Python that owns the packages (the payload is frozen, so use a dev venv):

    BH_ADVISOR_WORKSPACE=/path/to/workspace \
    python scripts/accept_advisor.py --workspace /path/to/workspace

It needs `bioharness`, `bioharness_host`, `bioharness_model_api` and
`bioharness_modules.scientific_review` importable, and a workspace whose config already names
the advisor (a real model route is called: expect a few model round trips).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

QUESTION = "Explain in one line what a workspace reachability check proves."

PLAN = {
    "question_type": "EXPLAIN",
    "objective": "Explain what a workspace reachability check proves, in one line.",
    "requirements": ["R1: explain in one line what the check proves"],
    "steps": [{
        "id": "explain",
        "kind": "KNOWLEDGE",
        "objective": "State what a successful reachability check does and does not prove.",
        "serves": ["R1"],
        "why": "the question asks for that single statement",
        "needs": ["knowledge"],
        "deliverable": "one-line explanation backed by a note",
    }],
}

NOTE = (
    "# What a reachability check proves\n\n"
    "A successful check means the process can read the workspace path and the expected entry "
    "files are present.\n"
    "It does not establish that any data in it is correct, complete or scientifically adequate.\n"
)


def _review(out: dict, key: str) -> dict:
    review = out.get(key) or {}
    return {"state": review.get("state"), "verdict": review.get("verdict"),
            "advisor": review.get("advisor")}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--workspace", required=True, help="workspace whose config names [advisor]")
    args = parser.parse_args()

    from bioharness_host.science import build_kernel
    from bioharness_host.settings import load_settings

    workspace = Path(args.workspace).expanduser().resolve()
    settings = load_settings(workspace=str(workspace))
    if not settings.advisor_factory:
        print(json.dumps({"ok": False, "reason": "no [advisor] factory in "
                           f"{settings.config_path}"}, ensure_ascii=False))
        return 2

    (workspace / "notes").mkdir(exist_ok=True)
    (workspace / "notes" / "reachability.md").write_text(NOTE, encoding="utf-8")

    kernel = build_kernel(settings)
    begun = kernel.begin(question=QUESTION, original_task_text=QUESTION)
    request_id = begun["request_id"]
    planned = kernel.plan(PLAN, request_id=request_id)
    submitted = kernel.submit(summary="Wrote down what the check does and does not prove.",
                              step_id="explain", status="DONE",
                              evidence=[{"path": "notes/reachability.md"}],
                              method_used="direct filesystem read", request_id=request_id)
    delivered = kernel.deliver(
        answer="It proves the workspace is readable and its expected entry files exist; "
               "it proves nothing about the scientific content.",
        kind="FINAL", request_id=request_id)

    states = (_review(planned, "plan_review").get("state"),
              _review(delivered, "delivery_review").get("state"))
    report = {
        "ok": states == ("REVIEWED", "REVIEWED"),
        "workspace": str(workspace),
        "advisor_factory": settings.advisor_factory,
        "request_id": request_id,
        "plan_review": _review(planned, "plan_review"),
        "step_review": _review(submitted, "step_review"),
        "delivery_review": _review(delivered, "delivery_review"),
        "delivery_summary": (delivered.get("delivery_review") or {}).get("summary"),
        "phase": delivered.get("phase"),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["ok"] and report["phase"] == "DELIVERED" else 1


if __name__ == "__main__":
    sys.exit(main())
