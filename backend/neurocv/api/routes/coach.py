from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv.api.deps import AppState, db_session, profile_id, state
from neurocv.api.schemas import CoachMessageIn, CoachThreadIn
from neurocv.core.errors import AppError, not_found
from neurocv.db import repository as repo
from neurocv.db.models import CoachMessage, CoachThread, new_id, utcnow
from neurocv.services import coach_chatbot as coach
from neurocv.services.providers import build_providers

router = APIRouter(prefix="/coach", tags=["coach"])


def _msg(m: CoachMessage) -> dict[str, Any]:
    return {"id": m.id, "role": m.role, "content": m.content, "source": m.source, "created_at": m.created_at.isoformat() + "Z",
            "citations": (m.payload_json or {}).get("citations", []), "actions": (m.payload_json or {}).get("actions", [])}


async def _thread(db: AsyncSession, pid: str, tid: str) -> CoachThread:
    t = await db.get(CoachThread, tid)
    if not t or t.profile_id != pid:
        raise not_found("Coaching thread")
    return t


@router.get("/threads")
async def threads(pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    rows = (await db.execute(select(CoachThread).where(CoachThread.profile_id == pid)
                             .order_by(CoachThread.updated_at.desc()))).scalars().all()
    return {"threads": [{"id": t.id, "title": t.title, "session_ids": t.session_ids_json,
                         "updated_at": t.updated_at.isoformat() + "Z"} for t in rows],
            "capability": coach.LOCAL_CAPABILITY}


@router.post("/threads", status_code=201)
async def create_thread(body: CoachThreadIn, pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    for sid in body.session_ids:
        if not await repo.get_session(db, pid, sid):
            raise not_found("Interview")
    t = CoachThread(id=new_id("thr"), profile_id=pid, title=body.title or "Coaching", session_ids_json=body.session_ids)
    db.add(t)
    await db.commit()
    return {"id": t.id, "title": t.title, "session_ids": t.session_ids_json, "messages": []}


@router.get("/threads/{thread_id}")
async def get_thread(thread_id: str, pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    t = await _thread(db, pid, thread_id)
    msgs = (await db.execute(select(CoachMessage).where(CoachMessage.thread_id == t.id)
                             .order_by(CoachMessage.created_at))).scalars().all()
    return {"id": t.id, "title": t.title, "session_ids": t.session_ids_json, "messages": [_msg(m) for m in msgs]}


@router.delete("/threads/{thread_id}")
async def delete_thread(thread_id: str, pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    t = await _thread(db, pid, thread_id)
    await db.delete(t)
    await db.commit()
    return {"deleted": True}


@router.post("/threads/{thread_id}/messages")
async def post_message(thread_id: str, body: CoachMessageIn, pid: str = Depends(profile_id),
                       db: AsyncSession = Depends(db_session), st: AppState = Depends(state)) -> dict:
    t = await _thread(db, pid, thread_id)
    existing = (await db.execute(select(CoachMessage).where(
        CoachMessage.thread_id == t.id, CoachMessage.idempotency_key == body.idempotency_key))).scalar_one_or_none()
    if existing:
        reply = (await db.execute(select(CoachMessage).where(
            CoachMessage.thread_id == t.id, CoachMessage.idempotency_key == body.idempotency_key + ":reply"))).scalar_one_or_none()
        return {"user": _msg(existing), "coach": _msg(reply) if reply else None}
    if body.action == "ask" and not body.text.strip():
        raise AppError(422, "EMPTY_MESSAGE", "Type a question for the coach.", "Write a question or choose a coaching action.")
    session_ids = list(dict.fromkeys(body.session_ids or t.session_ids_json or []))
    reports = []
    for sid in session_ids:
        s = await repo.get_session(db, pid, sid)
        if not s:
            raise not_found("Interview")
        r = await repo.report_for(db, sid)
        if r:
            reports.append((s, r.report_json))
    intent = coach.detect_intent(body.text) if body.action == "ask" else None
    if not reports and (body.action in ("micro_drill", "study_plan") or intent) and not session_ids:
        for s, r in await repo.reports_for_profile(db, pid, limit=10):
            reports.append((s, r.report_json))
    profile = await repo.get_profile(db, pid)
    ctx = profile.context_json or {}
    local = coach.local_reply(body.action, body.text, body.turn_ref, ctx, reports)
    source = "local"
    content, citations = local["content"], local["citations"]

    ps = profile.settings_json or {}
    mode = ps.get("processing_mode", "local")
    consent = ps.get("cloud_consent") or {}
    cloud_ok = mode != "cloud" or (consent.get("granted") and {"answer_text", "feedback_summary"} <= set(consent.get("categories", [])))
    if body.action == "ask" and not intent and cloud_ok and mode != "local":
        providers = build_providers(st.settings, mode)
        hits = coach.retrieve(body.text, coach.collect_sources(ctx, reports))
        if providers and hits:
            res = await st.router.run(task="coach_reply", providers=providers,
                                      user_prompt=coach.model_prompt(body.text, hits, [profile.display_name]),
                                      schema=coach.CoachReply, validate=coach.model_validator(hits),
                                      cache_parts={"q": body.text, "refs": [h.ref for h in hits], "texts": [h.text for h in hits]},
                                      scope=f"owner:{pid}", use_cache=bool(ps.get("personalised_cache")))
            if res.value:
                by_ref = {h.ref: h for h in hits}
                content = res.value["answer"]
                citations = [{"ref": c, "label": by_ref[c].label, "session_id": by_ref[c].session_id,
                              "turn_id": by_ref[c].turn_id} for c in res.value["citations"]]
                source = res.source
    payload_sessions = sorted({c["session_id"] for c in citations if c.get("session_id")} | set(session_ids))
    user = CoachMessage(id=new_id("msg"), thread_id=t.id, role="user",
                        content=body.text or f"[{body.action.replace('_', ' ')}]",
                        payload_json={"action": body.action, "session_ids": payload_sessions, "turn_ref": body.turn_ref},
                        idempotency_key=body.idempotency_key)
    reply = CoachMessage(id=new_id("msg"), thread_id=t.id, role="coach", content=content, source=source,
                         payload_json={"citations": citations, "actions": local["actions"], "session_ids": payload_sessions},
                         idempotency_key=body.idempotency_key + ":reply")
    db.add_all([user, reply])
    t.updated_at = utcnow()
    if len(t.title) <= 10 and body.text:
        t.title = body.text[:60]
    try:
        await db.commit()
    except IntegrityError as e:
        await db.rollback()
        raise AppError(409, "DUPLICATE_MESSAGE", "This message was already sent.", "Reload the conversation.") from e
    return {"user": _msg(user), "coach": _msg(reply)}
