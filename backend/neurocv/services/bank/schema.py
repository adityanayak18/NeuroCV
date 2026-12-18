"""Question bank schema and compact authoring helpers."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field

Mode = Literal["technical", "behavioral", "design"]
Pool = Literal["swe", "aiml", "ds", "product", "hr", "general", "shared"]

BANK_VERSION = "2026.12.2"


class Concept(BaseModel):
    id: str
    label: str
    keywords: list[str]
    alternatives: list[str] = Field(default_factory=list)


class Misconception(BaseModel):
    phrases: list[str]
    note: str


class Probe(BaseModel):
    target: str  # concept id, or a dimension key such as "tradeoffs", "result", "action", "failure"
    text: str


class Question(BaseModel):
    id: str
    pool: Pool
    mode: Mode
    difficulty: int = Field(ge=1, le=3)
    prompt: str
    competencies: list[str]
    concepts: list[Concept]
    misconceptions: list[Misconception] = Field(default_factory=list)
    probes: list[Probe] = Field(default_factory=list)
    hints: list[str]
    outline: str
    alternatives: list[str] = Field(default_factory=list)
    skip_dims: list[str] = Field(default_factory=list)

    def anchors(self) -> dict[int, str]:
        labels = [c.label for c in self.concepts]
        joined = ", ".join(labels)
        if self.mode == "technical":
            return {
                0: "No relevant answer, or only restates the question.",
                1: f"Touches the topic but misses core ideas such as {labels[0]}.",
                2: f"Covers some of: {joined}; reasoning or trade-offs are thin.",
                3: "Covers most expected concepts with clear reasoning; limited trade-offs.",
                4: f"Correctly explains {joined} with reasoning, trade-offs and edge cases.",
            }
        if self.mode == "behavioral":
            return {
                0: "No relevant example.",
                1: "Generic statement without a specific situation or personal action.",
                2: "A real situation but vague personal actions or no result.",
                3: "Clear situation, task and personal actions with an outcome.",
                4: "Specific STAR story with personal actions, a measurable or observable result and reflection.",
            }
        return {
            0: "No relevant design.",
            1: "Lists components without requirements or reasoning.",
            2: f"Some structure; touches {labels[0]} but few alternatives or failure modes.",
            3: "Clarifies requirements, proposes a coherent structure and discusses some trade-offs.",
            4: f"Clarifies requirements, covers {joined}, compares alternatives and handles failures.",
        }


def _slug(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")[:40]


def q(
    id: str,
    pool: Pool,
    mode: Mode,
    difficulty: int,
    prompt: str,
    concepts: list[tuple[str, str] | tuple[str, str, str]],
    hints: list[str],
    outline: str,
    competencies: list[str] | None = None,
    probes: list[tuple[str, str]] | None = None,
    mis: list[tuple[str, str]] | None = None,
    alts: list[str] | None = None,
    skip_dims: list[str] | None = None,
) -> Question:
    cs: list[Concept] = []
    for item in concepts:
        label, kws = item[0], item[1]
        alt = item[2] if len(item) > 2 else ""  # type: ignore[misc]
        cs.append(
            Concept(
                id=_slug(label),
                label=label,
                keywords=[k.strip() for k in kws.split("|") if k.strip()],
                alternatives=[k.strip() for k in alt.split("|") if k.strip()],
            )
        )
    concept_ids = {c.id for c in cs}
    ps: list[Probe] = []
    for target, text in probes or []:
        tid = _slug(target)
        if tid not in concept_ids and target not in {"tradeoffs", "result", "action", "failure", "requirements", "edge"}:
            raise ValueError(f"{id}: probe target {target!r} unknown")
        ps.append(Probe(target=tid if tid in concept_ids else target, text=text))
    return Question(
        id=id,
        pool=pool,
        mode=mode,
        difficulty=difficulty,
        prompt=prompt,
        competencies=competencies or [c.label for c in cs][:3],
        concepts=cs,
        misconceptions=[Misconception(phrases=[p.strip() for p in a.split("|")], note=b) for a, b in mis or []],
        probes=ps,
        hints=hints,
        outline=outline,
        alternatives=alts or [],
        skip_dims=skip_dims or [],
    )
