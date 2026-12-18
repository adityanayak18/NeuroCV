from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import PlainTextResponse
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv.api.deps import AppState, db_session, owned_session, profile_id, state
from neurocv.api.schemas import CreateSession, FinishSession, SaveDraft, SkipTurn, SubmitAnswer, TelemetryUpload
from neurocv.core.errors import AppError
from neurocv.db import repository as repo
from neurocv.db.models import InterviewSession
from neurocv.services import interview_engine as engine
from neurocv.services import reports
from neurocv.services.enrichment import Enrichment, build_prompt, validator
from neurocv.services.providers import build_providers

router = APIRouter(prefix="/sessions", tags=["sessions"])


async def _view(db: AsyncSession, s: InterviewSession) -> dict[str, Any]:
    await db.refresh(s)
    return await engine.session_view(db, s)


@router.post("", status_code=201)
async def create(body: CreateSession, pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    s = await engine.create_session(db, pid, body)
    return await _view(db, s)


@router.get("/resumable")
async def resumable(pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    s = await repo.latest_resumable(db, pid)
    return {"session": await engine.session_view(db, s) if s else None}


@router.get("/{session_id}")
async def get(s: InterviewSession = Depends(owned_session), db: AsyncSession = Depends(db_session)) -> dict:
    return await engine.session_view(db, s)


@router.post("/{session_id}/turns/{turn_id}/answer")
async def answer(turn_id: str, body: SubmitAnswer, s: InterviewSession = Depends(owned_session),
                 db: AsyncSession = Depends(db_session), st: AppState = Depends(state)) -> dict:
    await engine.submit_answer(db, s, turn_id, body, st.settings.max_answer_chars)
    return await _view(db, s)


@router.post("/{session_id}/turns/{turn_id}/skip")
async def skip(turn_id: str, body: SkipTurn, s: InterviewSession = Depends(owned_session),
               db: AsyncSession = Depends(db_session)) -> dict:
    await engine.skip_turn(db, s, turn_id, body)
    return await _view(db, s)


@router.post("/{session_id}/turns/{turn_id}/hint")
async def hint(turn_id: str, s: InterviewSession = Depends(owned_session), db: AsyncSession = Depends(db_session)) -> dict:
    return {"hints": await engine.request_hint(db, s, turn_id)}


@router.put("/{session_id}/turns/{turn_id}/draft")
async def draft(turn_id: str, body: SaveDraft, s: InterviewSession = Depends(owned_session),
                db: AsyncSession = Depends(db_session)) -> dict:
    return await engine.save_draft(db, s, turn_id, body)


@router.post("/{session_id}/pause")
async def pause(s: InterviewSession = Depends(owned_session), db: AsyncSession = Depends(db_session)) -> dict:
    await engine.pause(db, s)
    return await _view(db, s)


@router.post("/{session_id}/resume")
async def resume(s: InterviewSession = Depends(owned_session), db: AsyncSession = Depends(db_session)) -> dict:
    await engine.resume(db, s)
    return await _view(db, s)


@router.post("/{session_id}/telemetry")
async def telemetry(body: TelemetryUpload, s: InterviewSession = Depends(owned_session), pid: str = Depends(profile_id),
                    db: AsyncSession = Depends(db_session)) -> dict:
    profile = await repo.get_profile(db, pid)
    if not (profile.settings_json or {}).get("presence_metrics_consent"):
        raise AppError(403, "CONSENT_REQUIRED", "Presence summaries are not saved without your consent.",
                       "Enable presence summaries in Settings → Privacy, or continue without them.")
    if s.status == "completed":
        raise AppError(409, "SESSION_COMPLETED", "This interview is finished.", "Telemetry is only accepted during a session.")
    if not await repo.get_turn(db, s.id, body.turn_id):
        raise AppError(422, "BAD_TURN", "Unknown question for telemetry.", "Reload the interview.")
    for b in body.buckets:
        await repo.upsert_telemetry(db, s.id, body.turn_id, b.start_ms, b.duration_ms, b.metrics.model_dump())
    await db.commit()
    return {"saved": len(body.buckets)}


@router.post("/{session_id}/finish")
async def finish(body: FinishSession, s: InterviewSession = Depends(owned_session),
                 db: AsyncSession = Depends(db_session)) -> dict:
    r = await reports.finish(db, s, body.idempotency_key)
    return {"report": r.report_json, "enrichment": r.enrichment_json, "status": r.status}


@router.get("/{session_id}/report")
async def report(s: InterviewSession = Depends(owned_session), db: AsyncSession = Depends(db_session)) -> dict:
    r = await repo.report_for(db, s.id)
    if not r:
        raise AppError(404, "REPORT_NOT_READY", "This interview has no report yet.", "Finish the interview to generate it.")
    return {"report": r.report_json, "enrichment": r.enrichment_json, "status": r.status}


@router.post("/{session_id}/report/enrich")
async def enrich(s: InterviewSession = Depends(owned_session), pid: str = Depends(profile_id),
                 db: AsyncSession = Depends(db_session), st: AppState = Depends(state)) -> dict:
    r = await repo.report_for(db, s.id)
    if not r:
        raise AppError(404, "REPORT_NOT_READY", "Finish the interview first.", "Finish the interview to generate a report.")
    if r.enrichment_json:
        return {"enrichment": r.enrichment_json, "source": r.enrichment_json.get("source")}
    profile = await repo.get_profile(db, pid)
    ps = profile.settings_json or {}
    mode = ps.get("processing_mode", "local")
    if mode == "cloud":
        consent = ps.get("cloud_consent") or {}
        if not consent.get("granted") or "answer_text" not in consent.get("categories", []):
            raise AppError(403, "CLOUD_CONSENT_REQUIRED", "Cloud processing needs your consent to share answer text.",
                           "Grant consent in Settings → AI providers, or switch to local mode.")
    providers = build_providers(st.settings, mode)
    if not providers:
        return {"enrichment": None, "source": "local",
                "message": "No optional model is enabled. Your local feedback is complete."}
    prompt, answers, questions = build_prompt(r.report_json, [profile.display_name])
    if not answers:
        return {"enrichment": None, "source": "local", "message": "No assessed answers to enhance."}
    scope = f"owner:{pid}"
    result = await st.router.run(task="feedback_enrichment", providers=providers, user_prompt=prompt, schema=Enrichment,
                                 validate=validator(answers, questions),
                                 cache_parts={"session": s.id, "rubric": s.rubric_version, "answers": answers},
                                 scope=scope, use_cache=bool(ps.get("personalised_cache")))
    if result.value is None:
        return {"enrichment": None, "source": "local", "message": "Optional model unavailable; showing local feedback.",
                "meta": {"attempts": [{k: v for k, v in a.items() if k != "problems"} for a in result.meta.get("attempts", [])]}}
    data = {**result.value, "source": result.source}
    r.enrichment_json = data
    await db.commit()
    return {"enrichment": data, "source": result.source}


@router.get("/{session_id}/export.md", response_class=PlainTextResponse)
async def export_md(s: InterviewSession = Depends(owned_session), pid: str = Depends(profile_id),
                    db: AsyncSession = Depends(db_session)) -> PlainTextResponse:
    r = await repo.report_for(db, s.id)
    if not r:
        raise AppError(404, "REPORT_NOT_READY", "Finish the interview to export it.", "Finish the interview first.")
    await repo.log_event(db, pid, "report_exported", {"session_id": s.id, "format": "md"})
    await db.commit()
    return PlainTextResponse(reports.to_markdown(r.report_json, r.enrichment_json), media_type="text/markdown; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="neurocv-{s.id}.md"'})


@router.get("/{session_id}/export.json")
async def export_json(s: InterviewSession = Depends(owned_session), pid: str = Depends(profile_id),
                      db: AsyncSession = Depends(db_session)) -> dict:
    r = await repo.report_for(db, s.id)
    if not r:
        raise AppError(404, "REPORT_NOT_READY", "Finish the interview to export it.", "Finish the interview first.")
    await repo.log_event(db, pid, "report_exported", {"session_id": s.id, "format": "json"})
    await db.commit()
    return {"format": "neurocv-report", "report": r.report_json, "enrichment": r.enrichment_json}


@router.delete("/{session_id}")
async def delete(session_id: str, pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session),
                 st: AppState = Depends(state)) -> dict:
    counts = await repo.delete_session(db, pid, session_id)
    if not counts.get("sessions"):
        raise AppError(404, "NOT_FOUND", "Interview was not found.", "It may already be deleted.")
    st.cache.forget_memory_scope(f"owner:{pid}")
    return {"deleted": counts}
