"""Transparent, deterministic local answer assessment.

Every dimension is graded 0-4 by explicit rules listed here and in the published
rubric. The 0-100 number is a *practice estimate*, computed in code from the
weights below. Limits: these rules detect structure, coverage of expected
concepts and stated misconceptions; they cannot fully verify open-ended
technical correctness. Presence/telemetry data is never an input here.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from neurocv.services.bank.schema import Question

RUBRIC_VERSION = "r1.2"

RUBRICS: dict[str, dict[str, Any]] = {
    "technical": {
        "title": "Technical answers",
        "dimensions": [
            {"key": "correctness", "label": "Correctness & concept coverage", "weight": 40,
             "anchors": ["No expected concepts", "Under a quarter of expected concepts", "About half the concepts",
                         "Most concepts, no stated misconceptions", "Nearly all concepts, no misconceptions"]},
            {"key": "reasoning", "label": "Reasoning", "weight": 25,
             "anchors": ["No explanation", "Bare assertion", "One explicit reason or example",
                         "Several reasons, steps or examples", "Well-sequenced reasoning tied to the concepts"]},
            {"key": "tradeoffs", "label": "Trade-offs & edge cases", "weight": 20,
             "anchors": ["None", "-", "One trade-off, limitation or edge case", "Two distinct trade-offs or edge cases",
                         "Three or more, with solid concept coverage"]},
            {"key": "clarity", "label": "Clarity & structure", "weight": 15,
             "anchors": ["Off-topic or empty", "Hard to follow", "Understandable", "Clear and direct",
                         "Clear, structured and directly answers the question"]},
        ],
    },
    "behavioral": {
        "title": "Behavioral answers (STAR + reflection)",
        "dimensions": [
            {"key": "situation", "label": "Situation", "weight": 15,
             "anchors": ["Missing", "Vague", "Some context", "Clear context", "Clear, specific context"]},
            {"key": "task", "label": "Task / responsibility", "weight": 15,
             "anchors": ["Missing", "Implied", "Stated", "Clear goal and responsibility", "Clear goal, stakes and own responsibility"]},
            {"key": "action", "label": "Personal action", "weight": 30,
             "anchors": ["No actions", "Team actions only ('we')", "One personal action", "Two personal actions",
                         "Three or more specific personal actions"]},
            {"key": "result", "label": "Result", "weight": 25,
             "anchors": ["Missing", "-", "Outcome stated", "Outcome with some evidence", "Measurable or clearly observable outcome"]},
            {"key": "reflection", "label": "Reflection", "weight": 15,
             "anchors": ["Missing", "-", "-", "A lesson learned", "Lesson plus what you would do differently"]},
        ],
    },
    "design": {
        "title": "System design / design thinking",
        "dimensions": [
            {"key": "requirements", "label": "Requirements & users", "weight": 25,
             "anchors": ["Missing", "Mentions users or goals", "Some requirements or constraints",
                         "Clear functional and non-functional needs", "Clarified requirements with scale or success criteria"]},
            {"key": "architecture", "label": "Solution structure", "weight": 30,
             "anchors": ["No structure", "A few parts listed", "Partial structure", "Coherent structure covering most parts",
                         "Coherent structure covering the key parts"]},
            {"key": "alternatives", "label": "Alternatives & trade-offs", "weight": 25,
             "anchors": ["None", "-", "One alternative or trade-off", "Two", "Three or more, reasoned"]},
            {"key": "failure", "label": "Risks & failure handling", "weight": 20,
             "anchors": ["None", "-", "One failure mode or risk", "Two with mitigations", "Several with mitigations"]},
        ],
    },
}

for _r in RUBRICS.values():
    assert sum(d["weight"] for d in _r["dimensions"]) == 100

WEIGHTS = {m: {d["key"]: d["weight"] for d in r["dimensions"]} for m, r in RUBRICS.items()}
SCORING_NOTE = ("Each applicable dimension is graded 0–4. Question score = Σ(weight × grade/4) ÷ Σ(applicable weights) × 100. "
                "Session estimate = equal average of reached primary questions (skipped = 0); needs at least half "
                "of planned questions assessed. Presence observations never affect scores.")
LABELS = {m: {d["key"]: d["label"] for d in r["dimensions"]} for m, r in RUBRICS.items()}

# ---------------------------------------------------------------- text utilities

_WORD = re.compile(r"[a-z0-9]+(?:[%'][a-z0-9]*)?|%")
_SENT = re.compile(r"[^.!?\n]+[.!?]?")
_NEG = {"not", "never", "no", "dont", "don't", "doesnt", "doesn't", "isnt", "isn't", "without", "cannot", "can't"}
STOP = set(
    "a an the and or but if then so of to in on at for with by from as is are was were be been being it its this that these those "
    "i we you he she they my our your their me us them do does did have has had will would can could should may might must "
    "what which who whom how why when where about into over under than also just very really more most some any all each".split()
)


def _stem(w: str) -> str:
    w = w.replace("'", "")
    if w.endswith("ivity") and len(w) > 8:  # selectivity → selective, so it meets "selective"
        w = w[:-5] + "ive"
    for suf in ("ization", "isation", "ations", "ation", "ingly", "ing", "edly", "ed", "ies", "es", "ly", "s"):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            w = w[: -len(suf)]
            break
    # Drop a final "e" so singular and plural meet: clause/clauses → claus, write/writes/writing → writ.
    return w[:-1] if len(w) > 3 and w.endswith("e") else w


def mostly_non_latin(text: str) -> bool:
    """True when most letters are outside Latin scripts (e.g. Devanagari, CJK): the local rules only read English."""
    letters = [ch for ch in text if ch.isalpha()]
    return len(letters) >= 4 and sum(1 for ch in letters if ord(ch) > 0x24F) > len(letters) / 2


def tokens(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def stems(text: str) -> list[str]:
    return [_stem(t) for t in tokens(text)]


def sentences(text: str) -> list[tuple[int, int, str]]:
    out = []
    for m in _SENT.finditer(text):
        s = m.group(0)
        if s.strip():
            lead = len(s) - len(s.lstrip())
            out.append((m.start() + lead, m.end(), s.strip()))
    return out


@dataclass
class Match:
    found: bool
    negated: bool = False
    sentence_index: int | None = None


def _found(what: str, n: int) -> str:
    """Plain wording for the 'Why' column, e.g. "Trade-offs or limitations: none found"."""
    return f"{what}: {'none' if n == 0 else n} found"


def _sentence_of(i: int, sent_bounds: list[int]) -> int | None:
    return next((k for k, b in enumerate(sent_bounds) if i < b), None)


def _negated_before(i: int, answer_stems: list[str]) -> bool:
    window = answer_stems[max(0, i - 3): i]
    return any(w in _NEG or w in {"dont", "doesnt", "isnt", "cant"} for w in window)


def _find_phrase(phrase: str, answer_stems: list[str], sent_bounds: list[int]) -> Match:
    """Find a phrase in stemmed tokens. Prefix match on the last token (``synchroni``)
    is allowed for phrases authored as stems. Two- and three-word phrases also match in any order
    within a short span of one sentence ("faster lookups" ~ "makes lookups faster")."""
    p = stems(phrase)
    if not p:
        return Match(False)
    n = len(p)
    for i in range(len(answer_stems) - n + 1):
        ok = all(answer_stems[i + j] == p[j] for j in range(n - 1))
        last = answer_stems[i + n - 1]
        if ok and (last == p[-1] or (len(p[-1]) >= 5 and last.startswith(p[-1]))):
            return Match(True, _negated_before(i, answer_stems), _sentence_of(i, sent_bounds))
    if 2 <= n <= 3:
        span = n + 2
        for i in range(len(answer_stems)):
            window = answer_stems[i: i + span]
            if window[0] not in p or _sentence_of(i, sent_bounds) != _sentence_of(min(i + span, len(answer_stems)) - 1, sent_bounds):
                continue
            pool = list(window)
            if all(w in pool and not pool.remove(w) for w in p):  # every phrase word, each used once
                return Match(True, _negated_before(i, answer_stems), _sentence_of(i, sent_bounds))
    return Match(False)


def _special(phrase: str, text_lower: str) -> bool:
    # Phrases with symbols such as "o(1)", "n^2", "429", "a/b" are matched literally.
    return phrase.lower() in text_lower


class Analyzer:
    def __init__(self, text: str) -> None:
        self.text = text
        self.lower = text.lower()
        self.sents = sentences(text)
        self.stems: list[str] = []
        self.bounds: list[int] = []
        for _, _, s in self.sents:
            self.stems.extend(stems(s))
            self.bounds.append(len(self.stems))
        self.toks = tokens(text)

    def has(self, phrase: str) -> Match:
        if re.search(r"[^\w\s'\-]", phrase):
            if _special(phrase, self.lower):
                idx = next((k for k, (_, _, s) in enumerate(self.sents) if phrase.lower() in s.lower()), None)
                return Match(True, False, idx)
            return Match(False)
        return _find_phrase(phrase.replace("-", " "), self.stems, self.bounds)

    def any_of(self, phrases: list[str]) -> Match:
        best = Match(False)
        for ph in phrases:
            m = self.has(ph)
            if m.found and not m.negated:
                return m
            if m.found:
                best = m
        return best

    def count_distinct(self, phrases: list[str]) -> tuple[int, list[int]]:
        hits, idxs = 0, []
        for ph in phrases:
            m = self.has(ph)
            if m.found and not m.negated:
                hits += 1
                if m.sentence_index is not None:
                    idxs.append(m.sentence_index)
        return hits, idxs


# ------------------------------------------------------------------- marker lists

REASON = ["because", "so that", "which means", "therefore", "since", "this ensures", "as a result", "in order to",
          "the reason", "this means", "that way", "otherwise", "which allows", "so the"]
STEPS = ["first", "then", "next", "finally", "step", "second", "after that"]
EXAMPLES = ["for example", "e.g.", "such as", "for instance", "imagine", "consider"]
TRADEOFF = ["trade-off", "tradeoff", "however", "downside", "drawback", "on the other hand", "alternatively", "versus",
            "instead", "depends", "edge case", "limitation", "worst case", "at the expense", "the cost", "costs",
            "but if", "unless", "risk", "slower", "more memory", "complexity"]
SITUATION = ["when i was", "at my", "during", "in my", "last year", "our team", "project", "internship", "situation",
             "we were", "at the time", "semester", "company", "client", "course", "job", "previous role"]
TASK = ["my role", "i was responsible", "my task", "goal", "needed to", "had to", "objective", "responsible for",
        "asked to", "my job", "i owned", "the challenge", "deadline", "was to"]
ACTION_VERBS = ["decided", "built", "organized", "organised", "proposed", "wrote", "analyzed", "analysed", "talked", "scheduled",
                "created", "led", "implemented", "reached out", "asked", "designed", "set up", "prioritized", "prioritised",
                "negotiated", "explained", "refactored", "tested", "measured", "met", "suggested", "listened", "presented",
                "automated", "investigated", "documented", "coordinated", "mentored", "fixed", "reviewed", "researched",
                "planned", "learned", "practiced", "practised", "volunteered", "convinced", "shared", "called", "trained",
                "debugged", "drafted", "introduced", "raised", "escalated", "helped", "split", "broke",
                "found", "sent", "followed up", "changed", "stayed", "contacted", "updated", "resolved", "handled",
                "managed", "launched", "deployed", "delegated", "gathered", "taught", "guided", "simplified", "rewrote",
                "optimized", "optimised", "migrated", "reorganized", "reorganised", "collected", "compared"]
RESULT = ["result", "as a result", "outcome", "led to", "reduced", "increased", "improved", "saved", "delivered", "shipped",
          "launched", "resolved", "achieved", "ended up", "finished", "completed", "passed", "won", "grew", "cut",
          "received", "adopted", "on time", "fewer", "faster"]
REFLECTION = ["learned", "learnt", "next time", "in hindsight", "differently", "takeaway", "lesson", "realized", "realised",
              "now i", "since then", "taught me", "going forward", "would have"]
REQUIREMENTS = ["requirement", "users", "user", "scale", "latency", "throughput", "constraint", "functional", "assume",
                "clarify", "qps", "availability", "consistency", "goal", "success metric", "budget", "need", "audience",
                "per second", "per day", "stakeholder"]
COMPONENTS = ["service", "database", "cache", "queue", "api", "load balancer", "pipeline", "storage", "component",
              "layer", "model", "index", "worker", "flow", "screen", "step", "process", "channel", "dashboard", "feature"]
FAILURE = ["failure", "fail", "fallback", "retry", "redundan", "replica", "monitor", "alert", "timeout", "degrade", "backup",
           "outage", "rollback", "idempot", "circuit breaker", "rate limit", "edge case", "what if", "risk", "mitigat",
           "contingency", "plan b", "goes down", "abuse", "privacy", "security", "crash"]
NUMBER = re.compile(r"\b\d+(?:[.,]\d+)?\s*(?:%|percent|x|hours?|days?|weeks?|minutes?|ms|seconds?|k|users?|people)?\b")


# ---------------------------------------------------------------------- results

@dataclass
class DimScore:
    key: str
    label: str
    weight: int
    score: int
    note: str


@dataclass
class Evaluation:
    question_id: str
    mode: str
    rubric_version: str
    status: str  # assessed | skipped | empty
    score: float | None
    dims: list[DimScore] = field(default_factory=list)
    concepts_hit: list[str] = field(default_factory=list)
    concepts_missing: list[str] = field(default_factory=list)
    misconceptions: list[str] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)
    evidence: dict[str, Any] | None = None
    worked: str = ""
    gap: str = ""
    fix: str = ""
    improved_example: str = ""
    word_count: int = 0
    source_text: str = field(default="", repr=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "question_id": self.question_id,
            "mode": self.mode,
            "rubric_version": self.rubric_version,
            "status": self.status,
            "score": self.score,
            "dims": [d.__dict__ for d in self.dims],
            "concepts_hit": self.concepts_hit,
            "concepts_missing": self.concepts_missing,
            "misconceptions": self.misconceptions,
            "flags": self.flags,
            "evidence": self.evidence,
            "worked": self.worked,
            "gap": self.gap,
            "fix": self.fix,
            "improved_example": self.improved_example,
            "word_count": self.word_count,
        }


def _band(n: int, table: list[int]) -> int:
    """Map a count onto 0-4 given ascending thresholds for scores 1..4."""
    s = 0
    for i, t in enumerate(table):
        if n >= t:
            s = i + 1
    return s


def _relevance(a: Analyzer, question: Question) -> tuple[bool, int]:
    hits = 0
    for c in question.concepts:
        if a.any_of(c.keywords + c.alternatives).found:
            hits += 1
    prompt_terms = {_stem(t) for t in tokens(question.prompt) if t not in STOP and len(t) > 3}
    overlap = len(prompt_terms & set(a.stems))
    if question.mode == "behavioral":
        # Behavioural stories rarely reuse the prompt's words; a first-person past-tense
        # narrative counts as an attempt (STAR dimensions then grade its quality).
        pronoun = any(t in ("i", "we", "my", "our") for t in a.toks)
        past = any(t in _PAST or (t.endswith("ed") and len(t) > 4) for t in a.toks)
        return (hits > 0 or overlap >= 1 or (pronoun and past)), hits
    return (hits > 0 or overlap >= 2), hits


_PAST = {"had", "was", "were", "did", "made", "went", "took", "got", "saw", "led", "built", "wrote", "met", "told", "said",
         "found", "ran", "began", "felt", "knew", "thought", "brought", "taught", "chose", "gave", "spoke", "set", "put"}


def _stuffing(a: Analyzer) -> list[str]:
    flags = []
    n = len(a.toks)
    if n >= 30 and len(set(a.toks)) / n < 0.35:
        flags.append("repetitive")
    if n >= 8:
        stop_ratio = sum(1 for t in a.toks if t in STOP) / n
        if stop_ratio < 0.12 or (a.text.count(",") > n / 3):
            flags.append("keyword_list")
    return flags


def _evidence(a: Analyzer, idxs: list[int]) -> dict[str, Any] | None:
    if not a.sents:
        return None
    counts: dict[int, int] = {}
    for i in idxs:
        counts[i] = counts.get(i, 0) + 1
    best = max(counts, key=lambda k: (counts[k], -k)) if counts else 0
    start, end, s = a.sents[best]
    excerpt = a.text[start:end].strip()
    truncated = False
    if len(excerpt) > 220:
        cut = excerpt[:220].rsplit(" ", 1)[0]
        excerpt, truncated = cut, True
    assert excerpt in a.text
    return {"excerpt": excerpt, "start": a.text.index(excerpt), "truncated": truncated}


def _score_from_dims(dims: list[DimScore]) -> float:
    total_w = sum(d.weight for d in dims)
    if total_w == 0:
        return 0.0
    return round(sum(d.weight * d.score / 4 for d in dims) / total_w * 100, 1)


def evaluate(question: Question, answer: str | None, skipped: bool = False) -> Evaluation:
    mode = question.mode
    ev = Evaluation(question_id=question.id, mode=mode, rubric_version=RUBRIC_VERSION, status="assessed", score=None)
    text = (answer or "").strip()
    ev.word_count = len(tokens(text))
    if skipped:
        ev.status, ev.score = "skipped", 0.0
        ev.gap = "This question was skipped, so it counts as 0 in the practice estimate."
        ev.fix = "Practise a short structured answer: " + question.hints[0]
        ev.improved_example = _reference(question)
        ev.concepts_missing = [c.label for c in question.concepts]
        return ev
    if mostly_non_latin(text):
        ev.status, ev.score = "unassessable", 0.0
        ev.gap = "This answer isn't in English, so the local rules couldn't assess it. It counts as 0 in the practice estimate."
        ev.fix = "Answer in English; even a few clear sentences earn credit. " + question.hints[0]
        ev.improved_example = _reference(question)
        ev.concepts_missing = [c.label for c in question.concepts]
        return ev
    if ev.word_count < 3:
        ev.status, ev.score = "empty", 0.0
        ev.gap = ("No assessable answer was given." if not text
                  else "The answer was too short to assess (fewer than three words). It counts as 0 in the practice estimate.")
        ev.fix = "Even a partial answer earns credit. " + question.hints[0]
        ev.improved_example = _reference(question)
        ev.concepts_missing = [c.label for c in question.concepts]
        return ev

    a = Analyzer(text)
    relevant, _ = _relevance(a, question)
    flags = _stuffing(a)
    ev.flags = list(flags)
    if not relevant:
        ev.flags.append("off_topic")

    evidence_idx: list[int] = []
    for c in question.concepts:
        m = a.any_of(c.keywords + c.alternatives)
        if m.found and not m.negated:
            ev.concepts_hit.append(c.label)
            if m.sentence_index is not None:
                evidence_idx.append(m.sentence_index)
        else:
            ev.concepts_missing.append(c.label)
            if m.found and m.negated:
                ev.flags.append("negated_concept")
    for mc in question.misconceptions:
        if a.any_of(mc.phrases).found:
            ev.misconceptions.append(mc.note)
    coverage = len(ev.concepts_hit) / max(1, len(question.concepts))

    w, lab = WEIGHTS[mode], LABELS[mode]
    raw: dict[str, tuple[int, str]] = {}
    if mode == "technical":
        corr = 0 if coverage == 0 else (1 if coverage < 0.25 else 2 if coverage < 0.5 else 3 if coverage < 0.75 else 4)
        corr = max(0, corr - len(ev.misconceptions))
        r_hits, r_idx = a.count_distinct(REASON)
        s_hits, _ = a.count_distinct(STEPS)
        e_hits, _ = a.count_distinct(EXAMPLES)
        reason_n = r_hits + min(1, s_hits) + min(1, e_hits)
        reasoning = _band(reason_n, [1, 1, 2, 4]) if coverage > 0 else min(1, reason_n)
        if reason_n == 0 and coverage > 0:
            reasoning = 1
        if reason_n >= 4 and coverage < 0.5:
            reasoning = 3
        t_hits, t_idx = a.count_distinct(TRADEOFF)
        trade = 0 if t_hits == 0 else 2 if t_hits == 1 else 3 if t_hits == 2 else (4 if coverage >= 0.5 else 3)
        n_sent = max(1, len(a.sents))
        avg_len = len(a.toks) / n_sent
        clarity = 1
        if 6 <= avg_len <= 30:
            clarity += 1
        if s_hits or e_hits or "\n" in text:
            clarity += 1
        first = set(stems(a.sents[0][2])) if a.sents else set()
        concept_stems = {st for c in question.concepts for k in c.keywords for st in stems(k)}
        prompt_stems = {_stem(t) for t in tokens(question.prompt) if t not in STOP and len(t) > 3}
        if first & (concept_stems | prompt_stems):
            clarity += 1
        if ev.word_count < 12:
            clarity = min(clarity, 1)
        raw = {
            "correctness": (corr, f"Covered {len(ev.concepts_hit)} of {len(question.concepts)} expected concepts"
                            + (f"; {len(ev.misconceptions)} misconception(s) noted" if ev.misconceptions else "")),
            "reasoning": (min(reasoning, corr + 1), _found("Explanations, steps or examples", reason_n)),
            "tradeoffs": (min(trade, corr + 1), _found("Trade-offs or limitations", t_hits)),
            "clarity": (min(clarity, corr + 2), f"Average sentence length {avg_len:.0f} words"),
        }
        evidence_idx += r_idx + t_idx
    elif mode == "behavioral":
        sit_hits, sit_idx = a.count_distinct(SITUATION)
        task_hits, task_idx = a.count_distinct(TASK)
        i_count = sum(1 for t in a.toks if t == "i")
        we_count = sum(1 for t in a.toks if t in ("we", "our", "us"))
        action_sents = []
        for k, (_, _, s) in enumerate(a.sents):
            sl = s.lower()
            st = stems(s)
            if re.search(r"\bi\b|\bi'(?:ve|d)\b|\bmy\b", sl) and any(_find_phrase(v, st, [len(st)]).found for v in ACTION_VERBS):
                action_sents.append(k)
        res_hits, res_idx = a.count_distinct(RESULT)
        has_num = bool(NUMBER.search(text))
        ref_hits, ref_idx = a.count_distinct(REFLECTION)
        situation = _band(sit_hits, [1, 1, 2, 3])
        task = _band(task_hits, [1, 1, 2, 3])
        action = _band(len(action_sents), [1, 1, 2, 3])
        action_note = f"{len(action_sents)} sentence(s) describing your own actions"
        if not action_sents and we_count > 0:
            action, action_note = 1, "Actions described only as 'we' — your personal role is unclear"
        elif we_count > 2 * max(1, i_count) and action > 2:
            action, action_note = 2, "Mostly 'we' statements; personal contribution is partly unclear"
        result = 0 if res_hits == 0 else (2 if not has_num else 3) + (1 if res_hits >= 2 and has_num else 0)
        reflection = 0 if ref_hits == 0 else 3 if ref_hits == 1 else 4
        cap = 4 if relevant and ev.concepts_hit else (3 if relevant else 1)
        raw = {
            "situation": (min(situation, cap), _found("Context details", sit_hits)),
            "task": (min(task, cap), _found("Your responsibility or goal", task_hits)),
            "action": (min(action, cap), action_note),
            "result": (min(result, cap), "Outcome with a figure" if has_num and res_hits else _found("Outcomes", res_hits)),
            "reflection": (min(reflection, cap), _found("Lessons or reflection", ref_hits)),
        }
        evidence_idx += sit_idx + task_idx + action_sents + res_idx + ref_idx
    else:  # design
        req_hits, req_idx = a.count_distinct(REQUIREMENTS)
        comp_hits, comp_idx = a.count_distinct(COMPONENTS)
        t_hits, t_idx = a.count_distinct(TRADEOFF)
        f_hits, f_idx = a.count_distinct(FAILURE)
        requirements = _band(req_hits, [1, 2, 3, 5])
        arch_cov = 0 if coverage == 0 else (1 if coverage < 0.25 else 2 if coverage < 0.5 else 3 if coverage < 0.75 else 4)
        architecture = arch_cov if comp_hits >= 2 else min(arch_cov, 2)
        alternatives = 0 if t_hits == 0 else 2 if t_hits == 1 else 3 if t_hits == 2 else 4
        failure = 0 if f_hits == 0 else 2 if f_hits == 1 else 3 if f_hits <= 3 else 4
        cap = 4 if relevant else 1
        raw = {
            "requirements": (min(requirements, cap), _found("Requirements or constraints", req_hits)),
            "architecture": (min(architecture, cap), f"Covered {len(ev.concepts_hit)} of {len(question.concepts)} key parts"),
            "alternatives": (min(alternatives, architecture + 1, cap), _found("Alternatives or trade-offs", t_hits)),
            "failure": (min(failure, architecture + 1, cap), _found("Risks or failure handling", f_hits)),
        }
        evidence_idx += req_idx + comp_idx + t_idx + f_idx

    # Anti-gaming caps: never reward keyword lists, repetition or off-topic text.
    for key, (s, note) in list(raw.items()):
        if "off_topic" in ev.flags:
            s = min(s, 1 if key in ("clarity", "situation") else 0)
        if "keyword_list" in ev.flags or "repetitive" in ev.flags:
            s = min(s, 2 if key in ("correctness", "architecture") else 1)
        raw[key] = (s, note)

    ev.dims = [DimScore(k, lab[k], w[k], s, note) for k, (s, note) in raw.items() if k not in question.skip_dims]
    ev.score = _score_from_dims(ev.dims)
    ev.evidence = _evidence(a, evidence_idx)
    ev.source_text = text
    _feedback(ev, question)
    return ev


# -------------------------------------------------------------------- feedback

FIXES = {
    "correctness": "Name and explain the missing ideas explicitly: {missing}.",
    "reasoning": "Explain why at each step (\"because…\", \"so that…\") and add one concrete example.",
    "tradeoffs": "Add at least one trade-off or edge case: when would this approach be the wrong choice?",
    "clarity": "Open with a one-sentence direct answer, then give 2–3 supporting points in order.",
    "situation": "Open with one or two sentences of specific context: where, when and what was at stake.",
    "task": "State your own goal or responsibility clearly (\"My task was…\").",
    "action": "Describe 2–3 specific things you did, using \"I\" rather than \"we\".",
    "result": "End with the outcome. Include a figure or observable evidence only if it is true.",
    "reflection": "Close with what you learned and what you would do differently next time.",
    "requirements": "Start by clarifying users, goals and constraints (scale, latency, budget) before proposing a solution.",
    "architecture": "Lay out the main parts and how data or users flow between them, covering: {missing}.",
    "alternatives": "Compare at least one alternative design and say why you chose yours.",
    "failure": "Discuss what fails, how you detect it and how the system or plan degrades safely.",
}

WORKED = {
    "correctness": "You covered key concepts: {hit}.",
    "reasoning": "You explained your reasoning rather than just stating facts.",
    "tradeoffs": "You discussed trade-offs or limitations.",
    "clarity": "Your answer was clear and addressed the question directly.",
    "situation": "You set up the context clearly.",
    "task": "You made your responsibility clear.",
    "action": "You described concrete personal actions.",
    "result": "You stated a concrete outcome.",
    "reflection": "You reflected on what you learned.",
    "requirements": "You clarified requirements before designing.",
    "architecture": "You proposed a coherent structure covering {hit}.",
    "alternatives": "You compared alternatives.",
    "failure": "You considered failure modes and risks.",
}


def _reference(question: Question) -> str:
    return "Reference outline (from the question bank, not your answer): " + question.outline


def _star_rewrite(ev: Evaluation, answer: str) -> str:
    """Rearrange the candidate's own sentences into STAR slots. Missing parts are
    left as bracketed prompts so no facts are invented."""
    a = Analyzer(answer)
    slots: dict[str, list[str]] = {"Situation": [], "Task": [], "Action": [], "Result": [], "Reflection": []}
    for idx, (_, _, s) in enumerate(a.sents):
        st = stems(s)
        b = [len(st)]

        def hit(lst: list[str], st: list[str] = st, b: list[int] = b) -> bool:
            return any(_find_phrase(p.replace("-", " "), st, b).found for p in lst if not re.search(r"[^\w\s'\-]", p))
        if hit(REFLECTION):
            slots["Reflection"].append(s)
        elif hit(RESULT):
            slots["Result"].append(s)
        elif idx == 0 and hit(SITUATION):
            slots["Situation"].append(s)
        elif re.search(r"\bi\b", s.lower()) and hit(ACTION_VERBS):
            slots["Action"].append(s)
        elif hit(TASK):
            slots["Task"].append(s)
        else:
            slots["Situation"].append(s)
    prompts = {
        "Situation": "[Add one sentence of context: where and when]",
        "Task": "[State your goal or responsibility]",
        "Action": "[Describe 2–3 things you personally did]",
        "Result": "[State the real outcome — add a number only if you have one]",
        "Reflection": "[What you learned or would do differently]",
    }
    lines = []
    for k, v in slots.items():
        lines.append(f"**{k}:** " + (" ".join(v[:3]) if v else prompts[k]))
    return "Your answer restructured (your own words; bracketed parts need your real details):\n" + "\n".join(lines)


def _feedback(ev: Evaluation, question: Question) -> None:
    dims = sorted(ev.dims, key=lambda d: (-d.score, -d.weight))
    best = dims[0]
    hit = ", ".join(ev.concepts_hit[:3]) or "the core idea"
    missing = ", ".join(ev.concepts_missing[:3]) or "the remaining expected points"
    if best.score >= 2:
        ev.worked = WORKED[best.key].format(hit=hit)
    else:
        ev.worked = "You attempted the question; there is a base to build on."
    gaps = sorted(ev.dims, key=lambda d: (-(d.weight * (4 - d.score)), d.key))
    gap = gaps[0]
    if gap.score >= 4:
        ev.gap = "No major gap found by the local rubric."
        ev.fix = "Keep the structure; tighten wording and practise delivering it in under two minutes."
    else:
        ev.gap = f"{gap.label} scored {gap.score}/4 — {gap.note.lower()}."
        if gap.key in ("correctness", "architecture") and ev.concepts_missing:
            ev.gap = f"{gap.label} scored {gap.score}/4 — not addressed: {missing}."
        ev.fix = FIXES[gap.key].format(missing=missing)
    if ev.misconceptions:
        ev.gap = "Possible misconception: " + ev.misconceptions[0]
    if "off_topic" in ev.flags:
        ev.gap = "The answer did not clearly connect to the question or its expected concepts."
        ev.fix = "Restate the question in your first sentence, then answer it directly. " + question.hints[0]
    if "keyword_list" in ev.flags or "repetitive" in ev.flags:
        ev.gap = "The answer reads like a list of keywords or repeats itself; points are capped until ideas are explained."
        ev.fix = "Explain each idea in a full sentence: what it is, why it matters here, and its limitation."
    if question.mode == "behavioral":
        ev.improved_example = _star_rewrite(ev, ev.source_text)
    else:
        ev.improved_example = _reference(question)



def session_score(evals: list[dict[str, Any]], planned: int) -> dict[str, Any]:
    """Average primary question scores equally. Skipped/empty count as 0; questions
    never reached (early finish) are excluded and reported as missing coverage."""
    reached = [e for e in evals if e is not None]
    assessed = [e for e in reached if e["status"] == "assessed"]
    skipped = [e for e in reached if e["status"] == "skipped"]
    unassessed = [e for e in reached if e["status"] in ("empty", "unassessable")]
    needed = max(1, -(-planned // 2))
    complete = len(assessed) >= needed
    overall = round(sum(e["score"] for e in reached) / len(reached), 1) if reached and complete else None
    dim_totals: dict[str, list[int]] = {}
    labels: dict[str, str] = {}
    for e in assessed:
        for d in e["dims"]:
            dim_totals.setdefault(d["key"], []).append(d["score"])
            labels[d["key"]] = d["label"]
    dims = [
        {"key": k, "label": labels[k], "average": round(sum(v) / len(v), 2), "samples": len(v)}
        for k, v in dim_totals.items()
    ]
    return {
        "overall": overall,
        "status": "complete" if complete else "incomplete",
        "planned": planned,
        "reached": len(reached),
        "assessed": len(assessed),
        "skipped": len(skipped),
        "unassessed": len(unassessed),
        "not_reached": planned - len(reached),
        "coverage": round(len(assessed) / planned, 2) if planned else 0,
        "minimum_for_estimate": needed,
        "dimensions": dims,
        "rubric_version": RUBRIC_VERSION,
        "label": "Practice estimate (0–100) from transparent local rules — not a hiring prediction.",
    }
