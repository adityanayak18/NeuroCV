"""Storage repository: the only module issuing SQL for domain records."""

from __future__ import annotations

from typing import Any

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv.core.errors import AppError
from neurocv.db.models import (
    AnalyticsEvent,
    CacheEntry,
    CoachMessage,
    CoachThread,
    InterviewSession,
    QuestionTurn,
    Report,
    TelemetrySnapshot,
    UserProfile,
    new_id,
    utcnow,
)

DEFAULT_PROFILE_ID = "prof_default"


async def ensure_default_profile(db: AsyncSession) -> UserProfile:
    p = await db.get(UserProfile, DEFAULT_PROFILE_ID)
    if p is None:
        p = UserProfile(id=DEFAULT_PROFILE_ID, display_name="Me", is_default=True, context_json={}, settings_json={})
        db.add(p)
        await db.commit()
    return p


async def get_profile(db: AsyncSession, profile_id: str) -> UserProfile:
    p = await db.get(UserProfile, profile_id)
    if p is None:
        raise AppError(404, "PROFILE_NOT_FOUND", "The active profile no longer exists.",
                       "Reload the app; it will switch to the default profile.")
    return p


async def list_profiles(db: AsyncSession) -> list[UserProfile]:
    return list((await db.execute(select(UserProfile).order_by(UserProfile.created_at))).scalars())


async def create_profile(db: AsyncSession, name: str) -> UserProfile:
    p = UserProfile(id=new_id("prof"), display_name=name, is_default=False, context_json={}, settings_json={})
    db.add(p)
    await db.commit()
    return p


async def get_session(db: AsyncSession, profile_id: str, session_id: str) -> InterviewSession | None:
    s = await db.get(InterviewSession, session_id)
    if s is None or s.profile_id != profile_id:
        return None
    return s


async def session_by_idem(db: AsyncSession, profile_id: str, key: str) -> InterviewSession | None:
    return (await db.execute(
        select(InterviewSession).where(InterviewSession.profile_id == profile_id, InterviewSession.idempotency_key == key)
    )).scalar_one_or_none()


async def turns_for(db: AsyncSession, session_id: str) -> list[QuestionTurn]:
    rows = await db.execute(select(QuestionTurn).where(QuestionTurn.session_id == session_id))
    turns = list(rows.scalars())
    turns.sort(key=lambda t: (t.position, 0 if t.kind == "primary" else 1))
    return turns


async def get_turn(db: AsyncSession, session_id: str, turn_id: str) -> QuestionTurn | None:
    t = await db.get(QuestionTurn, turn_id)
    return t if t and t.session_id == session_id else None


async def primary_turn(db: AsyncSession, session_id: str, position: int) -> QuestionTurn | None:
    return (await db.execute(select(QuestionTurn).where(
        QuestionTurn.session_id == session_id, QuestionTurn.position == position, QuestionTurn.kind == "primary"
    ))).scalar_one_or_none()


async def turn_by_answer_idem(db: AsyncSession, key: str) -> QuestionTurn | None:
    return (await db.execute(select(QuestionTurn).where(QuestionTurn.answer_idempotency_key == key))).scalar_one_or_none()


async def recent_question_ids(db: AsyncSession, profile_id: str, limit_sessions: int = 5) -> dict[str, int]:
    """Question ids from the profile's latest sessions, mapped to how many sessions ago each was last asked
    (0 = the most recent session)."""
    ids = (await db.execute(
        select(InterviewSession.id).where(InterviewSession.profile_id == profile_id)
        .order_by(InterviewSession.created_at.desc()).limit(limit_sessions)
    )).scalars().all()
    if not ids:
        return {}
    age = {sid: i for i, sid in enumerate(ids)}
    rows = await db.execute(select(QuestionTurn.session_id, QuestionTurn.question_id).where(QuestionTurn.session_id.in_(ids)))
    out: dict[str, int] = {}
    for sid, qid in rows.all():
        out[qid] = min(out.get(qid, age[sid]), age[sid])
    return out


async def report_for(db: AsyncSession, session_id: str) -> Report | None:
    return (await db.execute(select(Report).where(Report.session_id == session_id))).scalar_one_or_none()


async def report_exists(db: AsyncSession, session_id: str) -> bool:
    return (await db.execute(select(func.count()).select_from(Report).where(Report.session_id == session_id))).scalar_one() > 0


async def telemetry_for(db: AsyncSession, session_id: str) -> list[TelemetrySnapshot]:
    rows = await db.execute(select(TelemetrySnapshot).where(TelemetrySnapshot.session_id == session_id)
                            .order_by(TelemetrySnapshot.bucket_start_ms))
    return list(rows.scalars())


async def upsert_telemetry(db: AsyncSession, session_id: str, turn_id: str, start_ms: int, duration_ms: int,
                           metrics: dict[str, Any]) -> None:
    existing = (await db.execute(select(TelemetrySnapshot).where(
        TelemetrySnapshot.session_id == session_id, TelemetrySnapshot.turn_id == turn_id,
        TelemetrySnapshot.bucket_start_ms == start_ms))).scalar_one_or_none()
    if existing:
        existing.metrics_json, existing.bucket_ms = metrics, duration_ms
    else:
        db.add(TelemetrySnapshot(id=new_id("tel"), session_id=session_id, turn_id=turn_id, bucket_start_ms=start_ms,
                                 bucket_ms=duration_ms, metrics_json=metrics))


async def history(db: AsyncSession, profile_id: str, q: str | None, role: str | None, mode: str | None,
                  status: str | None, limit: int, offset: int) -> tuple[list[tuple[InterviewSession, Report | None]], int]:
    stmt = select(InterviewSession, Report).outerjoin(Report, Report.session_id == InterviewSession.id) \
        .where(InterviewSession.profile_id == profile_id)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(InterviewSession.title).like(like)))
    if role:
        stmt = stmt.where(func.json_extract(InterviewSession.config_json, "$.role") == role)
    if mode:
        stmt = stmt.where(func.json_extract(InterviewSession.config_json, "$.mode") == mode)
    if status:
        stmt = stmt.where(InterviewSession.status == status)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = await db.execute(stmt.order_by(InterviewSession.created_at.desc()).limit(limit).offset(offset))
    return [(r[0], r[1]) for r in rows.all()], total


async def latest_resumable(db: AsyncSession, profile_id: str) -> InterviewSession | None:
    return (await db.execute(
        select(InterviewSession).where(InterviewSession.profile_id == profile_id,
                                       InterviewSession.status.in_(["active", "paused"]))
        .order_by(InterviewSession.updated_at.desc()).limit(1)
    )).scalar_one_or_none()


async def reports_for_profile(db: AsyncSession, profile_id: str, limit: int = 50) -> list[tuple[InterviewSession, Report]]:
    """The latest ``limit`` finished interviews, oldest first."""
    rows = await db.execute(
        select(InterviewSession, Report).join(Report, Report.session_id == InterviewSession.id)
        .where(InterviewSession.profile_id == profile_id).order_by(InterviewSession.created_at.desc()).limit(limit)
    )
    return [(r[0], r[1]) for r in rows.all()][::-1]


async def log_event(db: AsyncSession, profile_id: str, name: str, props: dict[str, Any]) -> None:
    db.add(AnalyticsEvent(id=new_id("evt"), profile_id=profile_id, name=name, props_json=props))


# --------------------------------------------------------------------- deletion

async def delete_session(db: AsyncSession, profile_id: str, session_id: str) -> dict[str, int]:
    s = await get_session(db, profile_id, session_id)
    if s is None:
        return {"sessions": 0}
    counts = {
        "turns": (await db.execute(delete(QuestionTurn).where(QuestionTurn.session_id == session_id))).rowcount,
        "telemetry": (await db.execute(delete(TelemetrySnapshot).where(TelemetrySnapshot.session_id == session_id))).rowcount,
        "reports": (await db.execute(delete(Report).where(Report.session_id == session_id))).rowcount,
    }
    # Coach context: unlink the session and drop messages that cite or were built from it.
    threads = (await db.execute(select(CoachThread).where(CoachThread.profile_id == profile_id))).scalars().all()
    msg_deleted = 0
    for th in threads:
        if session_id in (th.session_ids_json or []):
            th.session_ids_json = [x for x in th.session_ids_json if x != session_id]
        msgs = (await db.execute(select(CoachMessage).where(CoachMessage.thread_id == th.id))).scalars().all()
        for m in msgs:
            if session_id in (m.payload_json or {}).get("session_ids", []):
                await db.delete(m)
                msg_deleted += 1
    counts["coach_messages"] = msg_deleted
    events = (await db.execute(select(AnalyticsEvent).where(AnalyticsEvent.profile_id == profile_id))).scalars().all()
    ev_deleted = 0
    for e in events:
        if (e.props_json or {}).get("session_id") == session_id:
            await db.delete(e)
            ev_deleted += 1
    counts["analytics_events"] = ev_deleted
    counts["private_cache"] = (await db.execute(delete(CacheEntry).where(CacheEntry.scope == f"owner:{profile_id}"))).rowcount
    await db.delete(s)
    counts["sessions"] = 1
    await db.commit()
    return counts


async def clear_profile_data(db: AsyncSession, profile_id: str) -> dict[str, int]:
    sids = (await db.execute(select(InterviewSession.id).where(InterviewSession.profile_id == profile_id))).scalars().all()
    counts: dict[str, int] = {"sessions": len(sids)}
    if sids:
        counts["turns"] = (await db.execute(delete(QuestionTurn).where(QuestionTurn.session_id.in_(sids)))).rowcount
        counts["telemetry"] = (await db.execute(delete(TelemetrySnapshot).where(TelemetrySnapshot.session_id.in_(sids)))).rowcount
        counts["reports"] = (await db.execute(delete(Report).where(Report.session_id.in_(sids)))).rowcount
        await db.execute(delete(InterviewSession).where(InterviewSession.id.in_(sids)))
    tids = (await db.execute(select(CoachThread.id).where(CoachThread.profile_id == profile_id))).scalars().all()
    if tids:
        counts["coach_messages"] = (await db.execute(delete(CoachMessage).where(CoachMessage.thread_id.in_(tids)))).rowcount
        await db.execute(delete(CoachThread).where(CoachThread.id.in_(tids)))
    counts["coach_threads"] = len(tids)
    counts["analytics_events"] = (await db.execute(delete(AnalyticsEvent).where(AnalyticsEvent.profile_id == profile_id))).rowcount
    counts["private_cache"] = (await db.execute(delete(CacheEntry).where(CacheEntry.scope == f"owner:{profile_id}"))).rowcount
    p = await db.get(UserProfile, profile_id)
    if p:
        p.context_json, p.settings_json, p.updated_at = {}, {}, utcnow()
    await db.commit()
    return counts
