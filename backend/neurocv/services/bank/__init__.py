"""Question bank registry, role/mode pool mapping and grounded personalised questions."""

from __future__ import annotations

import hashlib
import re
from typing import Literal

from neurocv.services.bank import behavioral, design, fundamentals, technical
from neurocv.services.bank.schema import BANK_VERSION, Mode, Question, q

RoleKey = Literal["software_engineering", "ai_ml", "data_science", "product", "behavioral_hr", "custom"]

ROLE_LABELS: dict[str, str] = {
    "software_engineering": "Software Engineering",
    "ai_ml": "AI / ML",
    "data_science": "Data Science",
    "product": "Product",
    "behavioral_hr": "Behavioral / HR",
    "custom": "Custom role",
}

# Ordered pools: role-specific first, then appropriate transferable fallbacks.
ROLE_POOLS: dict[str, dict[str, list[str]]] = {
    "software_engineering": {"technical": ["swe"], "design": ["swe", "general"]},
    "ai_ml": {"technical": ["aiml"], "design": ["aiml", "ds"]},
    "data_science": {"technical": ["ds"], "design": ["ds", "general"]},
    "product": {"technical": ["product"], "design": ["product", "general"]},
    "behavioral_hr": {"technical": ["hr"], "design": ["hr", "general"]},
    "custom": {"technical": ["general"], "design": ["general", "product"]},
}

ALL_QUESTIONS: dict[str, Question] = {}
for _q in technical.ALL + fundamentals.ALL + design.ALL + behavioral.ALL:
    if _q.id in ALL_QUESTIONS:
        raise RuntimeError(f"duplicate question id {_q.id}")
    ALL_QUESTIONS[_q.id] = _q


def candidates(role: str, mode: Mode) -> list[Question]:
    if mode == "behavioral":
        return [x for x in ALL_QUESTIONS.values() if x.pool == "shared"]
    pools = ROLE_POOLS[role][mode]
    out: list[Question] = []
    for pool in pools:
        out.extend(x for x in ALL_QUESTIONS.values() if x.pool == pool and x.mode == mode)
    return out


def mixed_modes(n: int) -> list[Mode]:
    cycle: list[Mode] = ["technical", "behavioral", "design"]
    return [cycle[i % 3] for i in range(n)]


_SAFE = re.compile(r"[^\w\s.,+#/&()'\-]")


def clean_fact(text: str, limit: int = 80) -> str:
    """Collapse whitespace and strip unusual characters so a confirmed fact can be
    embedded in a question template as plain data."""
    text = _SAFE.sub("", " ".join(text.split()))
    return text[:limit].strip(" .,-")


def _hid(kind: str, value: str) -> str:
    return f"ctx-{kind}-{hashlib.sha1(value.lower().encode()).hexdigest()[:10]}"


def personalised_question(kind: str, value: str) -> Question:
    """Build a grounded question from one user-confirmed fact. The fact is only
    quoted, never expanded into claims about the candidate."""
    v = clean_fact(value)
    if kind == "skill":
        return q(_hid("skill", v), "general", "technical", 2,
                 f"You listed {v} in your background. Describe a specific problem you worked on with {v}, how you approached it, "
                 "and what you would do differently now.",
                 [("Specific problem", "problem|bug|task|requirement|needed to"),
                  ("Approach and reasoning", "approach|because|decided|chose|so that|steps"),
                  ("Alternatives considered", "alternative|instead|option|trade-off|tradeoff|compared"),
                  ("Outcome or verification", "result|tested|measured|verified|worked|outcome")],
                 ["Choose one concrete example, not a summary of the skill.", "Explain why you chose that approach."],
                 f"Name the problem you used {v} for, the approach and why, an alternative you considered, how you verified it worked, "
                 "and what you would change now.",
                 competencies=[v, "Applied reasoning"],
                 probes=[("Alternatives considered", f"What alternative to your approach with {v} did you consider, and why did you reject it?")])
    if kind == "project":
        return q(_hid("project", v), "shared", "behavioral", 2,
                 f"Walk me through your project \"{v}\". What was your specific contribution and the hardest decision you made?",
                 [("Personal contribution", "i built|i designed|i wrote|i led|my part|i implemented|i was responsible"),
                  ("Key decision", "decided|chose|trade-off|tradeoff|instead"),
                  ("Outcome", "result|outcome|impact|users|learned")],
                 ["Separate your work from the team's.", "Describe one decision and its alternatives."],
                 "Context of the project, your role, the hardest decision with the options you weighed, the outcome, and reflection.",
                 competencies=["Ownership", "Decision making"], probes=[("result", "What was the outcome of that project, and how did you measure it?")])
    if kind == "requirement":
        return q(_hid("req", v), "shared", "behavioral", 2,
                 f"This role asks for {v}. Tell me about a time you applied it. If you have not yet, explain how you would build that "
                 "capability in your first months.",
                 [("Relevant example or plan", "when i|i used|i applied|i would|plan|first"),
                  ("Concrete actions", "i built|i learned|i practiced|i practised|i set up|i would start"),
                  ("Evidence of outcome", "result|outcome|measure|feedback|deliver")],
                 ["Be honest about your level of experience.", "Give concrete actions, not general enthusiasm."],
                 "Either a specific STAR example of applying the requirement, or an honest, concrete learning plan with milestones and how you would show progress.",
                 competencies=[v, "Role fit"], probes=[("action", "What exactly did you do, step by step?")])
    raise ValueError(kind)


def resolve_question(qid: str, snapshot: dict | None = None) -> Question:
    """Return a bank question, or rebuild a personalised one from the stored snapshot."""
    if qid in ALL_QUESTIONS:
        return ALL_QUESTIONS[qid]
    if snapshot:
        return Question.model_validate(snapshot)
    raise KeyError(qid)


__all__ = [
    "ALL_QUESTIONS",
    "BANK_VERSION",
    "ROLE_LABELS",
    "ROLE_POOLS",
    "Question",
    "candidates",
    "clean_fact",
    "mixed_modes",
    "personalised_question",
    "resolve_question",
]
