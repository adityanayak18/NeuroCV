"""Coach: local structured coaching with evidence retrieval and citations, plus
optional free-form generation through the router when a provider is enabled."""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

from pydantic import BaseModel, Field

from neurocv.services import bank
from neurocv.services.llm_router import redact, wrap_data
from neurocv.services.scoring import FIXES, LABELS, REASON, TRADEOFF, Analyzer, stems

LOCAL_CAPABILITY = ("Local coach: structured actions (STAR rewrite, answer restructuring, micro-drills, study plan, "
                    "feedback explanations) and search over your saved sessions. Free-form conversation needs an "
                    "optional model provider in Settings.")


class Source(BaseModel):
    ref: str
    label: str
    session_id: str | None = None
    turn_id: str | None = None
    text: str


class CoachReply(BaseModel):
    answer: str = Field(min_length=5, max_length=2500)
    citations: list[str] = Field(default_factory=list, max_length=8)


def collect_sources(context: dict[str, Any], reports: list[tuple[Any, dict[str, Any]]]) -> list[Source]:
    out: list[Source] = []
    if context.get("confirmed"):
        if context.get("skills"):
            out.append(Source(ref="CTX-skills", label="Confirmed skills", text=", ".join(context["skills"])))
        for i, p in enumerate(context.get("projects", []), 1):
            out.append(Source(ref=f"CTX-P{i}", label=f"Project: {p['name']}", text=f"{p['name']}. {p.get('summary', '')}"))
        if context.get("jd_requirements"):
            out.append(Source(ref="CTX-JD", label="Job description requirements", text="; ".join(context["jd_requirements"])))
    for n, (s, rep) in enumerate(reports, 1):
        for pq in rep["questions"]:
            ev = pq["evaluation"] or {}
            txt = f"Question: {pq['prompt']}\nAnswer: {pq['answer'] or '(none)'}\nGap: {ev.get('gap', '')}\nFix: {ev.get('fix', '')}"
            out.append(Source(ref=f"S{n}-{pq['ref']}", label=f"{s.title} · {pq['ref']}", session_id=s.id,
                              turn_id=pq["turn_id"], text=txt))
    return out


def retrieve(query: str, sources: list[Source], k: int = 4) -> list[Source]:
    q = {w for w in stems(query) if len(w) > 2}
    if not q:
        return sources[:k]
    scored = []
    for i, s in enumerate(sources):
        overlap = len(q & set(stems(s.text)))
        if overlap:
            scored.append((overlap, -i, s))
    scored.sort(key=lambda t: (t[0], t[1]), reverse=True)
    return [t[2] for t in scored[:k]]


def _cite(srcs: list[Source]) -> list[dict[str, Any]]:
    return [{"ref": s.ref, "label": s.label, "session_id": s.session_id, "turn_id": s.turn_id} for s in srcs]


def _find_question(reports: list[tuple[Any, dict[str, Any]]], turn_id: str | None) -> tuple[Any, dict, int] | None:
    for n, (s, rep) in enumerate(reports, 1):
        for pq in rep["questions"]:
            if turn_id is None or pq["turn_id"] == turn_id:
                if turn_id is not None or (pq["evaluation"] and pq["evaluation"]["status"] == "assessed"):
                    return s, pq, n
    return None


def recurring_gaps(reports: list[tuple[Any, dict[str, Any]]]) -> list[tuple[str, str, float, int]]:
    totals: dict[str, list[int]] = {}
    labels: dict[str, str] = {}
    for _, rep in reports:
        for pq in rep["questions"]:
            ev = pq["evaluation"]
            if ev and ev["status"] == "assessed":
                for d in ev["dims"]:
                    totals.setdefault(d["key"], []).append(d["score"])
                    labels[d["key"]] = d["label"]
    gaps = [(k, labels[k], sum(v) / len(v), len(v)) for k, v in totals.items()]
    gaps.sort(key=lambda g: (g[2], -g[3]))
    return gaps


_INTENTS: list[tuple[str, re.Pattern[str]]] = [
    ("study_plan", re.compile(r"\b(study|practi[cs]e|learning|weekly|5[- ]day)\s+plan\b|\bplan (for|my) (practi|study)", re.I)),
    ("micro_drill", re.compile(r"\b(micro[- ]?)?drills?\b|\bexercises?\b", re.I)),
    ("priority", re.compile(
        r"\b(practi[cs]e|work on|focus on|improve|start with|fix)\b.{0,20}\b(first|next|most)\b|\bweak(est|ness(es)?)\b|"
        r"\bwhere (should|do) i (start|begin)\b|\bwhat (should|do) i (work on|improve|practi[cs]e)\b|\bbiggest (gap|problem)\b", re.I)),
]


def detect_intent(text: str) -> str | None:
    """Common coaching requests typed as free text, answered from the reports rather than by keyword search."""
    return next((name for name, rx in _INTENTS if rx.search(text)), None)


def _priority_reply(reports: list[tuple[Any, dict[str, Any]]]) -> dict[str, Any]:
    gaps = recurring_gaps(reports)
    if not gaps:
        return {"content": "I need at least one session with assessed answers to tell what to practise first. "
                           "Start a 3-question guided session and come back.", "citations": [],
                "actions": [{"type": "start_session", "label": "Start a 3-question session"}]}
    key, label, avg, n = gaps[0]
    mode = next(m for m, labs in LABELS.items() if key in labs)
    cites: list[Source] = []
    for i, (s, rep) in enumerate(reports, 1):
        for pq in rep["questions"]:
            ev = pq["evaluation"]
            if ev and ev["status"] == "assessed" and any(d["key"] == key and d["score"] <= 2 for d in ev["dims"]):
                cites.append(Source(ref=f"S{i}-{pq['ref']}", label=f"{s.title} · {pq['ref']}", session_id=s.id,
                                    turn_id=pq["turn_id"], text=""))
    missing = Counter(c for _, rep in reports for pq in rep["questions"] if pq["evaluation"]
                      for c in pq["evaluation"]["concepts_missing"])
    lines = [f"**Practise {label} first.** It is your lowest dimension: average {avg:.1f}/4 over "
             f"{n} assessed answer{'s' if n != 1 else ''}.", "", FIXES[key].format(missing="the missing concepts")]
    if key == "correctness" and missing:
        lines.append(f"Concepts you missed most often: {', '.join(c for c, _ in missing.most_common(3))}.")
    if len(gaps) > 1:
        lines += ["", f"After that: **{gaps[1][1]}** (average {gaps[1][2]:.1f}/4)."]
    return {"content": "\n".join(lines), "citations": _cite(cites[:4]),
            "actions": [{"type": "start_session", "label": f"Drill {label}",
                         "setup": {"mode": mode, "length": 3, "practice": "guided"}},
                        {"type": "study_plan", "label": "Build a study plan"}]}


def local_reply(action: str, text: str, turn_ref: str | None, context: dict[str, Any],
                reports: list[tuple[Any, dict[str, Any]]]) -> dict[str, Any]:
    sources = collect_sources(context, reports)
    if action == "ask":
        intent = detect_intent(text)
        if intent == "priority":
            return _priority_reply(reports)
        if intent:
            action = intent
    if action in ("star_rewrite", "restructure", "explain"):
        found = _find_question(reports, turn_ref)
        if not found:
            return {"content": "Select a session question first (open a review and choose “Coach this answer”), or "
                               "attach a session to this thread.", "citations": [], "actions": []}
        s, pq, n = found
        ref = Source(ref=f"S{n}-{pq['ref']}", label=f"{s.title} · {pq['ref']}", session_id=s.id, turn_id=pq["turn_id"], text="")
        ev = pq["evaluation"] or {}
        if action == "explain":
            lines = [f"**Why {pq['ref']} scored {ev.get('score', '—')}/100** (rubric {s.rubric_version})", ""]
            for d in ev.get("dims", []):
                lines.append(f"- {d['label']}: **{d['score']}/4** — {d['note']}")
            if ev.get("concepts_missing"):
                lines.append(f"\nNot yet covered: {', '.join(ev['concepts_missing'])}.")
            lines.append(f"\nMost valuable fix: {ev.get('fix', '')}")
            return {"content": "\n".join(lines), "citations": _cite([ref]),
                    "actions": [{"type": "restructure" if pq["mode"] != "behavioral" else "star_rewrite",
                                 "label": "Rewrite this answer", "turn_ref": pq["turn_id"]}]}
        if not pq["answer"]:
            return {"content": f"{pq['ref']} has no answer to rewrite (it was {pq['status'].replace('_', ' ')}). "
                               "Try answering it in a short guided session first.", "citations": _cite([ref]), "actions": []}
        if action == "star_rewrite":
            from neurocv.services.scoring import Evaluation, _star_rewrite
            body = _star_rewrite(Evaluation(pq["question_id"], "behavioral", "", "assessed", None), pq["answer"])
            missing = [d["label"] for d in ev.get("dims", []) if d["score"] <= 1]
            ask = ("\n\nTo complete it, tell me (only real details): " + "; ".join(
                f"what happened for **{m}**" for m in missing)) if missing else ""
            return {"content": body + ask, "citations": _cite([ref]), "actions": []}
        a = Analyzer(pq["answer"])
        direct, how, trade = [], [], []
        for _, _, sent in a.sents:
            st = Analyzer(sent)
            if st.count_distinct(TRADEOFF)[0]:
                trade.append(sent)
            elif st.count_distinct(REASON)[0]:
                how.append(sent)
            else:
                direct.append(sent)
        qq = bank.ALL_QUESTIONS.get(pq["question_id"])
        miss = ev.get("concepts_missing", [])
        out = ["**Restructured answer** (your sentences, reordered; bracketed parts need your own content)", "",
               "1. **Direct answer:** " + (" ".join(direct[:2]) or "[One sentence that answers the question directly]"),
               "2. **How / why it works:** " + (" ".join(how[:3]) or "[Explain the mechanism with “because…”]"),
               "3. **Trade-offs & edge cases:** " + (" ".join(trade[:2]) or "[When would this approach be the wrong choice?]"),
               "4. **Example:** [A short concrete example from your experience or a simple scenario]"]
        if miss:
            out.append(f"\nConcepts to add in your own words: {', '.join(miss)}.")
        if qq:
            out.append(f"\nReference outline: {qq.outline}")
        return {"content": "\n".join(out), "citations": _cite([ref]), "actions": []}

    if action in ("micro_drill", "study_plan"):
        gaps = recurring_gaps(reports)
        if not gaps:
            return {"content": "I need at least one completed session with assessed answers to find recurring gaps. "
                               "Start a 3-question guided session and come back.", "citations": [], "actions": [
                {"type": "start_session", "label": "Start a 3-question session"}]}
        weakest = gaps[:3]
        cites = []
        for k, _, _, _ in weakest:
            for n, (s, rep) in enumerate(reports, 1):
                for pq in rep["questions"]:
                    ev = pq["evaluation"]
                    if ev and any(d["key"] == k and d["score"] <= 2 for d in ev.get("dims", [])):
                        cites.append(Source(ref=f"S{n}-{pq['ref']}", label=f"{s.title} · {pq['ref']}", session_id=s.id,
                                            turn_id=pq["turn_id"], text=""))
                        break
        cites = list({c.ref: c for c in cites}.values())[:4]
        if action == "micro_drill":
            lines = ["**Three micro-drills from your recurring gaps** (about 10 minutes each)", ""]
            for i, (k, label, avg, n) in enumerate(weakest, 1):
                mode = next(m for m, labs in LABELS.items() if k in labs)
                lines.append(f"{i}. **{label}** (avg {avg:.1f}/4 over {n} answer(s)) — {FIXES[k].format(missing='the missing concepts')} "
                             f"Practise with a 3-question {mode} session in guided mode, answering in under 2 minutes each.")
            return {"content": "\n".join(lines), "citations": _cite(cites),
                    "actions": [{"type": "start_session", "label": f"Drill {weakest[0][1]}",
                                 "setup": {"mode": next(m for m, labs in LABELS.items() if weakest[0][0] in labs),
                                           "length": 3, "practice": "guided"}}]}
        missing = Counter(c for _, rep in reports for pq in rep["questions"] if pq["evaluation"]
                          for c in pq["evaluation"]["concepts_missing"])
        top_missing = [c for c, _ in missing.most_common(5)]
        days = [
            f"Day 1 — Review the rubric for **{weakest[0][1]}** and rewrite one past answer using the coach.",
            f"Day 2 — Study these concepts you missed: {', '.join(top_missing[:3]) or 'your weakest topics'}. Write a 5-sentence explanation of each.",
            f"Day 3 — 3-question guided session focused on **{(weakest[1] if len(weakest) > 1 else weakest[0])[1]}**.",
            "Day 4 — Record a spoken answer to one question and compare it with the improved example from your report.",
            "Day 5 — 5-question realistic simulation; compare the result with your previous sessions in History.",
        ]
        return {"content": "**5-day study plan from your recurring gaps**\n\n" + "\n".join(f"- {d}" for d in days),
                "citations": _cite(cites), "actions": [{"type": "start_session", "label": "Start Day 3 session",
                                                        "setup": {"length": 3, "practice": "guided"}}]}

    # free question → retrieval over confirmed context and selected sessions
    hits = retrieve(text, sources)
    if not hits:
        return {"content": "I couldn't find anything related in your confirmed context or attached sessions. "
                           + LOCAL_CAPABILITY, "citations": [], "actions": [
            {"type": "study_plan", "label": "Build a study plan"}, {"type": "micro_drill", "label": "Suggest micro-drills"}]}
    lines = ["Here is what your saved material says about that:", ""]
    for h in hits:
        snippet = re.sub(r"\s+", " ", h.text)[:260]
        lines.append(f"- **{h.label}** [{h.ref}]: {snippet}")
    lines += ["", f"_{LOCAL_CAPABILITY}_"]
    return {"content": "\n".join(lines), "citations": _cite(hits), "actions": []}


def model_prompt(text: str, hits: list[Source], names: list[str]) -> str:
    ctx = "\n\n".join(f"[{h.ref}] {h.label}\n" + wrap_data(h.ref, redact(h.text, names)) for h in hits)
    return ("Answer the candidate's coaching question using only the material below. Cite the refs you used in "
            "`citations`. If the material lacks a detail, ask the candidate for it instead of inventing it.\n\n"
            f"Material:\n{ctx}\n\nCandidate question:\n" + wrap_data("question", redact(text, names)))


def model_validator(hits: list[Source]):  # noqa: ANN201
    allowed = {h.ref for h in hits}
    from neurocv.services.enrichment import unsupported_numbers

    def check(r: CoachReply) -> list[str]:
        p = [f"unknown citation {c}" for c in r.citations if c not in allowed]
        bad = unsupported_numbers(r.answer, [h.text for h in hits])
        if bad:
            p.append(f"unsupported numbers {bad[:3]}")
        return p
    return check
