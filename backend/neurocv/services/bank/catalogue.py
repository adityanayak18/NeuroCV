"""Render the question bank as Markdown (docs/QUESTION_BANK.md).

Regenerate after editing the bank:  python -m neurocv.services.bank.catalogue > ../docs/QUESTION_BANK.md
(run from backend/; a test fails if the file is out of date)."""

from __future__ import annotations

from neurocv.services.bank import ALL_QUESTIONS, ROLE_LABELS, ROLE_POOLS
from neurocv.services.bank.schema import BANK_VERSION, Question

POOL_LABELS = {"swe": "Software Engineering", "aiml": "AI / ML", "ds": "Data Science", "product": "Product",
               "hr": "Behavioral / HR", "general": "General (custom roles)", "shared": "Behavioral (every role)"}
LEVEL = {1: "easier", 2: "standard", 3: "harder"}


def _rows(qs: list[Question]) -> list[str]:
    return [f"| {i} | {LEVEL[x.difficulty]} | {x.prompt} |" for i, x in enumerate(sorted(qs, key=lambda x: (x.difficulty, x.id)), 1)]


def render() -> str:
    qs = [x for x in ALL_QUESTIONS.values() if not x.id.startswith("ctx-")]
    out = ["# NeuroCV question bank", "",
           f"Bank version {BANK_VERSION} · {len(qs)} original questions. Generated from `backend/neurocv/services/bank/` "
           "by `python -m neurocv.services.bank.catalogue` — don't edit by hand.", "",
           "Each question also has expected concepts, two hints, a reference outline and follow-up probes (not listed here).", "",
           "## Which roles use which questions", "", "| Role | Technical | Design | Behavioral |", "|---|---|---|---|"]
    for role, label in ROLE_LABELS.items():
        pools = ROLE_POOLS[role]
        out.append(f"| {label} | {' + '.join(POOL_LABELS[p] for p in pools['technical'])} | "
                   f"{' + '.join(POOL_LABELS[p] for p in pools['design'])} | {POOL_LABELS['shared']} |")
    for pool, label in POOL_LABELS.items():
        for mode in ("technical", "design", "behavioral"):
            group = [x for x in qs if x.pool == pool and x.mode == mode]
            if group:
                out += ["", f"## {label} — {mode} ({len(group)})", "", "| # | Level | Question |", "|---|---|---|", *_rows(group)]
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    import sys

    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    sys.stdout.write(render())
