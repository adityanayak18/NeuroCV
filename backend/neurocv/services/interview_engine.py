"""Authoritative interview progression: question selection, follow-up policy,
answers, skips, hints, drafts, pause/resume and finishing."""

from __future__ import annotations

import random
from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv.api.schemas import CreateSession, SaveDraft, SessionConfig, SkipTurn, SubmitAnswer
from neurocv.core.errors import AppError, not_found
from neurocv.db import repository as repo
from neurocv.db.models import InterviewSession, QuestionTurn, new_id, utcnow
from neurocv.services import bank
from neurocv.services.bank.schema import Question
from neurocv.services.scoring import RUBRIC_VERSION, evaluate

MAX_FOLLOWUPS = 2
SCHEMA_VERSION = 1

SENIORITY_TARGET = {"intern": 1.0, "junior": 1.4, "mid": 2.0, "senior": 2.6}
DIFF_SHIFT = {"easy": -0.6, "standard": 0.0, "hard": 0.6}

GENERIC_PROBES = {
    "tradeoffs": "What is one trade-off or limitation of the approach you described, and when would you choose differently?",
    "failure": "What could fail in your design, and how would you detect and handle it?",
    "requirements": "Which requirements or constraints would you clarify first, and why?",
    "result": "What was the outcome, and how did you know it worked?",
    "action": "What did you personally do, step by step, as opposed to the team?",
    "edge": "What edge case could break your answer, and how would you handle it?",
}


# ------------------------------------------------------------------ selection

def target_difficulty(cfg: SessionConfig) -> float:
    return max(1.0, min(3.0, SENIORITY_TARGET[cfg.seniority] + DIFF_SHIFT[cfg.difficulty]))


RECENT_WINDOW = 5


def _recency_penalty(qid: str, recent: Mapping[str, int] | set[str]) -> float:
    """Questions from the last session are pushed back hardest; older ones less, so small pools still rotate."""
    if qid not in recent:
        return 0.0
    age = recent[qid] if isinstance(recent, Mapping) else 0
    return 3.0 - 2.0 * min(age, RECENT_WINDOW - 1) / (RECENT_WINDOW - 1)


def _pick(pool: list[Question], n: int, target: float, recent: Mapping[str, int] | set[str], used: set[str],
          rng: random.Random) -> list[Question]:
    scored = []
    for qq in pool:
        if qq.id in used:
            continue
        penalty = abs(qq.difficulty - target) + _recency_penalty(qq.id, recent)
        scored.append((penalty + rng.random() * 0.9, qq.id, qq))
    scored.sort(key=lambda t: (t[0], t[1]))
    return [t[2] for t in scored[:n]]


def select_questions(cfg: SessionConfig, context: dict[str, Any] | None, recent: Mapping[str, int] | set[str], seed: str) -> list[dict[str, Any]]:
    rng = random.Random(seed)
    target = target_difficulty(cfg)
    modes = bank.mixed_modes(cfg.length) if cfg.mode == "mixed" else [cfg.mode] * cfg.length
    needed: dict[str, int] = {}
    for m in modes:
        needed[m] = needed.get(m, 0) + 1

    personal: list[Question] = []
    if cfg.use_context and context and context.get("confirmed"):
        budget = 1 if cfg.length == 3 else 2
        facts: list[tuple[str, str, str]] = []  # (mode, kind, value)
        for p in context.get("projects", [])[:2]:
            facts.append(("behavioral", "project", p["name"]))
        for s in context.get("skills", [])[:3]:
            facts.append(("technical", "skill", s))
        for r in context.get("jd_requirements", [])[:2]:
            facts.append(("behavioral", "requirement", r))
        rng.shuffle(facts)
        for m, kind, value in facts:
            if len(personal) >= budget:
                break
            if needed.get(m, 0) > 0 and bank.clean_fact(value):
                qq = bank.personalised_question(kind, value)
                if all(x.id != qq.id for x in personal):
                    personal.append(qq)
                    needed[m] -= 1

    used: set[str] = {x.id for x in personal}
    by_mode: dict[str, list[Question]] = {}
    for m, n in needed.items():
        picks = _pick(bank.candidates(cfg.role, m), n, target, recent, used, rng)  # type: ignore[arg-type]
        if len(picks) < n:
            raise AppError(500, "BANK_COVERAGE", "Not enough questions for this setup.", "Choose a shorter interview.")
        used.update(x.id for x in picks)
        by_mode[m] = list(personal_for(m, personal)) + picks
    order: list[dict[str, Any]] = []
    cursor: dict[str, int] = {m: 0 for m in by_mode}
    for m in modes:
        qq = by_mode[m][cursor[m]]
        cursor[m] += 1
        order.append({"qid": qq.id, "mode": qq.mode,
                      "snapshot": qq.model_dump() if qq.id not in bank.ALL_QUESTIONS else None})
    return order


def personal_for(mode: str, personal: list[Question]) -> list[Question]:
    return [x for x in personal if x.mode == mode]


def question_for(entry: dict[str, Any]) -> Question:
    return bank.resolve_question(entry["qid"], entry.get("snapshot"))


def session_title(cfg: SessionConfig) -> str:
    role = cfg.custom_role_title if cfg.role == "custom" else bank.ROLE_LABELS[cfg.role]
    mode = {"technical": "Technical", "behavioral": "Behavioral", "design": "Design", "mixed": "Mixed"}[cfg.mode]
    return f"{cfg.seniority.capitalize()} {role} · {mode} · {cfg.length}Q"


# ------------------------------------------------------------------ follow-ups

def decide_followup(question: Question, ev: dict[str, Any], cfg: dict[str, Any], used: int) -> str | None:
    if not cfg.get("followups", True) or used >= MAX_FOLLOWUPS:
        return None
    if ev["status"] != "assessed" or "off_topic" in ev["flags"] or (ev["score"] or 0) >= 85:
        return None
    dims = {d["key"]: d["score"] for d in ev["dims"]}
    probes = {p.target: p.text for p in question.probes}
    order: list[str] = []
    if question.mode == "technical":
        if dims.get("tradeoffs", 4) <= 1:
            order.append("tradeoffs")
        order += [c.id for c in question.concepts if c.label in ev["concepts_missing"]]
        order.append("edge")
    elif question.mode == "behavioral":
        if dims.get("result", 4) <= 1:
            order.append("result")
        if dims.get("action", 4) <= 1:
            order.append("action")
    else:
        if dims.get("failure", 4) <= 1:
            order.append("failure")
        if dims.get("requirements", 4) <= 1:
            order.append("requirements")
        order += [c.id for c in question.concepts if c.label in ev["concepts_missing"]]
    for target in order:
        if target in probes:
            return probes[target]
        if target in GENERIC_PROBES and target != "edge":
            return GENERIC_PROBES[target]
    if question.mode == "technical" and dims.get("tradeoffs", 4) <= 2 and "edge" in order:
        return GENERIC_PROBES["edge"]
    return None


# ------------------------------------------------------------------ serialisation

TURN_TIME_CAP_MS = 20 * 60 * 1000


def turn_active_ms(t: QuestionTurn) -> int | None:
    """Time spent on one finished turn: the client-measured on-screen time when available, bounded by the
    server-observed asked→answered interval and a 20-minute cap, so a tab left open overnight cannot
    inflate the session length."""
    if not t.asked_at or not t.answered_at:
        return None
    wall = max(0, (t.answered_at - t.asked_at) // timedelta(milliseconds=1))
    measured = t.elapsed_ms if t.elapsed_ms is not None else wall
    return max(0, min(measured, wall, TURN_TIME_CAP_MS))


def elapsed_ms(turns: list[QuestionTurn]) -> int:
    """Active interview time: the sum of finished turns (wall-clock gaps such as breaks are excluded)."""
    return sum(turn_active_ms(t) or 0 for t in turns)


def turn_view(t: QuestionTurn, s: InterviewSession, q: Question | None) -> dict[str, Any]:
    reveal = s.config_json.get("practice") == "guided" or s.status == "completed"
    return {
        "id": t.id,
        "position": t.position,
        "kind": t.kind,
        "parent_turn_id": t.parent_turn_id,
        "question_id": t.question_id,
        "prompt": t.prompt_text,
        "mode": t.question_mode,
        "status": t.status,
        "answer_text": t.answer_text,
        "draft_text": t.draft_text,
        "draft_revision": t.draft_revision,
        "hints_used": t.hints_used,
        "hints": (q.hints[: t.hints_used] if q else []),
        "hints_available": (len(q.hints) if q and s.config_json.get("practice") == "guided" else 0),
        "competencies": q.competencies if q else [],
        "evaluation": t.evaluation_json if (reveal and t.evaluation_json) else None,
        "asked_at": t.asked_at.isoformat() + "Z" if t.asked_at else None,
        "answered_at": t.answered_at.isoformat() + "Z" if t.answered_at else None,
    }


async def session_view(db: AsyncSession, s: InterviewSession) -> dict[str, Any]:
    turns = await repo.turns_for(db, s.id)
    order = {e["qid"]: e for e in s.question_order_json}
    views = []
    current = None
    for t in turns:
        entry = order.get(t.question_id)
        qq = question_for(entry) if entry else None
        views.append(turn_view(t, s, qq))
        if t.status == "asked" and current is None:
            current = t.id
    has_report = await repo.report_exists(db, s.id)
    return {
        "id": s.id,
        "title": s.title,
        "status": s.status,
        "config": s.config_json,
        "planned": len(s.question_order_json),
        "current_index": s.current_index,
        "current_turn_id": current,
        "followups_used": s.followups_used,
        "max_followups": MAX_FOLLOWUPS,
        "all_answered": current is None and s.status != "completed",
        "has_report": has_report,
        "rubric_version": s.rubric_version,
        "bank_version": s.bank_version,
        "elapsed_ms": elapsed_ms(turns),
        "created_at": s.created_at.isoformat() + "Z",
        "updated_at": s.updated_at.isoformat() + "Z",
        "turns": views,
    }


# ------------------------------------------------------------------ operations

async def create_session(db: AsyncSession, profile_id: str, body: CreateSession) -> InterviewSession:
    existing = await repo.session_by_idem(db, profile_id, body.idempotency_key)
    if existing:
        return existing
    profile = await repo.get_profile(db, profile_id)
    context = profile.context_json if body.config.use_context else None
    recent = await repo.recent_question_ids(db, profile_id, limit_sessions=RECENT_WINDOW)
    sid = new_id("ses")
    order = select_questions(body.config, context, recent, seed=sid)
    now = utcnow()
    s = InterviewSession(
        id=sid, profile_id=profile_id, idempotency_key=body.idempotency_key, title=session_title(body.config),
        status="active", config_json=body.config.model_dump(), question_order_json=order, current_index=0,
        followups_used=0, rubric_version=RUBRIC_VERSION, schema_version=SCHEMA_VERSION, bank_version=bank.BANK_VERSION,
        created_at=now, updated_at=now,
    )
    db.add(s)
    for i, entry in enumerate(order):
        qq = question_for(entry)
        db.add(QuestionTurn(
            id=new_id("trn"), session_id=sid, position=i, kind="primary", question_id=qq.id, prompt_text=qq.prompt,
            question_mode=qq.mode, status="asked" if i == 0 else "pending", asked_at=now if i == 0 else None,
        ))
    await repo.log_event(db, profile_id, "session_started", {"session_id": sid, "mode": body.config.mode})
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = await repo.session_by_idem(db, profile_id, body.idempotency_key)
        if existing:
            return existing
        raise
    return s


def _require_active(s: InterviewSession) -> None:
    if s.status == "completed":
        raise AppError(409, "SESSION_COMPLETED", "This interview is already finished.", "Open the review to see your report.")
    if s.status == "paused":
        raise AppError(409, "SESSION_PAUSED", "This interview is paused.", "Resume the interview to continue.")


async def _turn(db: AsyncSession, s: InterviewSession, turn_id: str) -> QuestionTurn:
    t = await repo.get_turn(db, s.id, turn_id)
    if not t:
        raise not_found("Question")
    return t


def _stale(t: QuestionTurn) -> AppError:
    return AppError(409, "STALE_TURN", "That question is no longer the active one.",
                    "Reload the interview to continue from the current question.", extra={"turn_status": t.status})


async def _advance(db: AsyncSession, s: InterviewSession, now: datetime) -> None:
    s.current_index += 1
    nxt = await repo.primary_turn(db, s.id, s.current_index)
    if nxt:
        nxt.status, nxt.asked_at = "asked", now
    s.updated_at = now


async def submit_answer(db: AsyncSession, s: InterviewSession, turn_id: str, body: SubmitAnswer, max_chars: int) -> None:
    dup = await repo.turn_by_answer_idem(db, body.idempotency_key)
    if dup:
        if dup.session_id != s.id:
            raise AppError(409, "IDEMPOTENCY_CONFLICT", "This submission key was already used.", "Retry with a new submission.")
        return  # duplicate submit: state already reflects it
    _require_active(s)
    t = await _turn(db, s, turn_id)
    if t.status != "asked":
        raise _stale(t)
    text = body.text.strip()
    if not text:
        raise AppError(422, "EMPTY_ANSWER", "The answer is empty.", "Write an answer first, or use Skip.")
    if len(text) > max_chars:
        raise AppError(422, "ANSWER_TOO_LONG", f"Answers are limited to {max_chars} characters.",
                       "Shorten your answer; your text is still in the editor.")
    now = utcnow()
    t.answer_text, t.status, t.answered_at = text, "answered", now
    t.answer_idempotency_key = body.idempotency_key
    t.elapsed_ms = body.elapsed_ms
    t.draft_text = None
    t.speech_meta_json = body.speech.model_dump() if body.speech else None
    order = {e["qid"]: e for e in s.question_order_json}

    if t.kind == "primary":
        qq = question_for(order[t.question_id])
        ev = evaluate(qq, text).to_dict()
        t.evaluation_json = ev
        probe = decide_followup(qq, ev, s.config_json, s.followups_used)
        if probe:
            s.followups_used += 1
            db.add(QuestionTurn(
                id=new_id("trn"), session_id=s.id, position=t.position, kind="followup", parent_turn_id=t.id,
                question_id=t.question_id, prompt_text=probe, question_mode=t.question_mode, status="asked", asked_at=now,
            ))
            s.updated_at = now
        else:
            await _advance(db, s, now)
    else:
        parent = await repo.get_turn(db, s.id, t.parent_turn_id or "")
        if parent is None:
            raise not_found("Parent question")
        qq = question_for(order[parent.question_id])
        combined = "\n".join(x for x in [parent.answer_text or "", text] if x)
        ev = evaluate(qq, combined).to_dict()
        ev["combined_with_followup"] = True
        parent.evaluation_json = ev
        await _advance(db, s, now)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        if await repo.turn_by_answer_idem(db, body.idempotency_key):
            return
        raise


async def skip_turn(db: AsyncSession, s: InterviewSession, turn_id: str, body: SkipTurn) -> None:
    dup = await repo.turn_by_answer_idem(db, body.idempotency_key)
    if dup:
        return
    _require_active(s)
    t = await _turn(db, s, turn_id)
    if t.status != "asked":
        raise _stale(t)
    now = utcnow()
    t.status, t.answered_at, t.answer_idempotency_key = "skipped", now, body.idempotency_key
    if t.kind == "primary":
        order = {e["qid"]: e for e in s.question_order_json}
        t.evaluation_json = evaluate(question_for(order[t.question_id]), None, skipped=True).to_dict()
    await _advance(db, s, now)
    await db.commit()


async def request_hint(db: AsyncSession, s: InterviewSession, turn_id: str) -> list[str]:
    _require_active(s)
    if s.config_json.get("practice") != "guided":
        raise AppError(403, "HINTS_DISABLED", "Hints are hidden in realistic simulation.", "Switch to guided practice for hints.")
    t = await _turn(db, s, turn_id)
    if t.status != "asked":
        raise _stale(t)
    order = {e["qid"]: e for e in s.question_order_json}
    qq = question_for(order[t.question_id])
    if t.hints_used < len(qq.hints):
        t.hints_used += 1
        await db.commit()
    return qq.hints[: t.hints_used]


async def save_draft(db: AsyncSession, s: InterviewSession, turn_id: str, body: SaveDraft) -> dict[str, Any]:
    t = await _turn(db, s, turn_id)
    if t.status != "asked":
        raise _stale(t)
    if body.revision <= t.draft_revision:
        return {"saved": False, "revision": t.draft_revision, "reason": "stale_revision"}
    t.draft_text, t.draft_revision = body.text[:50000], body.revision
    await db.commit()
    return {"saved": True, "revision": t.draft_revision}


async def pause(db: AsyncSession, s: InterviewSession) -> None:
    if s.status == "active":
        s.status, s.paused_at, s.updated_at = "paused", utcnow(), utcnow()
        await db.commit()


async def resume(db: AsyncSession, s: InterviewSession) -> None:
    if s.status == "paused":
        now = utcnow()
        if s.paused_at:
            s.paused_ms += int((now - s.paused_at).total_seconds() * 1000)
        s.status, s.paused_at, s.updated_at = "active", None, now
        await db.commit()
