"""Optional model-enhanced feedback, validated against the saved transcript."""

from __future__ import annotations

import re
from typing import Any

from pydantic import BaseModel, Field

from neurocv.services.llm_router import redact, wrap_data

_NUM = re.compile(r"\d+(?:[.,]\d+)?")


class EnrichItem(BaseModel):
    ref: str = Field(max_length=8)
    quote: str = Field(max_length=240)
    advice: str = Field(min_length=10, max_length=600)


class Enrichment(BaseModel):
    items: list[EnrichItem] = Field(max_length=8)


def _norm(s: str) -> str:
    return " ".join(s.split()).lower()


def unsupported_numbers(text: str, sources: list[str]) -> list[str]:
    allowed = set()
    for s in sources:
        allowed.update(_NUM.findall(s))
    return [n for n in _NUM.findall(text) if n not in allowed and n not in {"1", "2", "3"}]


def build_prompt(report: dict[str, Any], names: list[str]) -> tuple[str, dict[str, str], dict[str, str]]:
    answers: dict[str, str] = {}
    questions: dict[str, str] = {}
    blocks = []
    for pq in report["questions"]:
        ev = pq["evaluation"]
        if not ev or ev["status"] != "assessed" or not pq["answer"]:
            continue
        ans = pq["answer"] + ("\n" + pq["followup"]["answer"] if pq["followup"] and pq["followup"]["answer"] else "")
        answers[pq["ref"]] = redact(ans, names)
        questions[pq["ref"]] = pq["prompt"]
        blocks.append(f"Ref {pq['ref']} ({pq['mode']})\nQuestion: {pq['prompt']}\nLocal rubric gap: {ev['gap']}\n"
                      + wrap_data(f"answer {pq['ref']}", answers[pq["ref"]]))
    prompt = ("For each answer below, give one specific, actionable coaching point (max 3 sentences) that builds on the "
              "local rubric gap. Include a short verbatim quote from that answer that the advice refers to. Do not add "
              "facts, numbers or experiences that are not in the answer; if a detail is missing, tell the candidate to "
              "add their own real detail.\n\n" + "\n\n".join(blocks))
    return prompt, answers, questions


def validator(answers: dict[str, str], questions: dict[str, str]):  # noqa: ANN201
    def check(e: Enrichment) -> list[str]:
        problems = []
        seen = set()
        for it in e.items:
            if it.ref not in answers:
                problems.append(f"unknown ref {it.ref}")
                continue
            if it.ref in seen:
                problems.append(f"duplicate ref {it.ref}")
            seen.add(it.ref)
            if not it.quote.strip() or _norm(it.quote) not in _norm(answers[it.ref]):
                problems.append(f"quote for {it.ref} is not verbatim from the answer")
            bad = unsupported_numbers(it.advice, [answers[it.ref], questions[it.ref]])
            if bad:
                problems.append(f"advice for {it.ref} introduces unsupported numbers {bad[:3]}")
        if not e.items:
            problems.append("no items")
        return problems
    return check
