from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv import __version__
from neurocv.api.deps import AppState, db_session, profile_id, state
from neurocv.api.schemas import ProfileContext, ProfileIn, ServerSettings
from neurocv.core import tiers
from neurocv.core.errors import AppError
from neurocv.db import repository as repo
from neurocv.db.migrations import HEAD, current_version
from neurocv.db.models import utcnow
from neurocv.services import bank, resume_parser
from neurocv.services.providers import build_providers
from neurocv.services.scoring import RUBRIC_VERSION, RUBRICS

router = APIRouter(tags=["system"])


@router.get("/health")
async def health(st: AppState = Depends(state), db: AsyncSession = Depends(db_session)) -> dict:
    await db.execute(text("SELECT 1"))
    return {"status": "ok", "version": __version__, "schema_version": await current_version(st.db.engine),
            "schema_head": HEAD, "time": datetime.now(UTC).isoformat()}


@router.get("/capabilities")
async def capabilities(st: AppState = Depends(state), pid: str = Depends(profile_id),
                       db: AsyncSession = Depends(db_session)) -> dict:
    profile = await repo.get_profile(db, pid)
    mode = (profile.settings_json or {}).get("processing_mode", "local")
    providers = []
    for p in build_providers(st.settings, "cloud" if st.settings.gemini_configured else "local_llm"):
        ok, why = await p.available()
        providers.append({"name": p.name, "model": p.model, "local": p.is_local, "available": ok, "detail": why})
    return {
        "policy": tiers.report().model_dump(),
        "processing_mode": mode,
        "active_feedback_source": "local-rules" if mode == "local" or not build_providers(st.settings, mode) else
        "local-rules + optional model",
        "providers": providers,
        "ollama_enabled": st.settings.ollama_enabled,
        "gemini_configured": st.settings.gemini_configured,
        "rubric_version": RUBRIC_VERSION,
        "bank_version": bank.BANK_VERSION,
        "roles": bank.ROLE_LABELS,
        "limits": {"max_upload_bytes": st.settings.max_upload_bytes, "max_pdf_pages": st.settings.max_pdf_pages,
                   "max_answer_chars": st.settings.max_answer_chars},
    }


@router.get("/rubrics")
async def rubrics() -> dict:
    return {"version": RUBRIC_VERSION, "rubrics": RUBRICS,
            "scoring": "Each applicable dimension is graded 0–4. Question score = Σ(weight × grade/4) ÷ Σ(applicable weights) × 100. "
                       "Session estimate = equal average of reached primary questions (skipped = 0); needs at least half "
                       "of planned questions assessed. Presence observations never affect scores."}


@router.get("/usage")
async def usage(st: AppState = Depends(state)) -> dict:
    providers = {}
    for name in ("gemini", "gemini-light"):
        providers[name] = await st.router.usage(name)
    return {"cache": st.cache.snapshot(), "router": st.router.snapshot(), "cloud_requests_estimate": providers,
            "budgets": {"daily": st.settings.cloud_daily_request_budget, "per_minute": st.settings.cloud_per_minute_budget},
            "note": "Counts are local estimates of requests this app sent; they are not provider quota figures."}


@router.get("/settings")
async def get_settings(pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    p = await repo.get_profile(db, pid)
    return ServerSettings.model_validate(p.settings_json or {}).model_dump()


@router.put("/settings")
async def put_settings(body: ServerSettings, pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session),
                       st: AppState = Depends(state)) -> dict:
    p = await repo.get_profile(db, pid)
    prev = ServerSettings.model_validate(p.settings_json or {})
    if body.processing_mode == "cloud" and not st.settings.gemini_configured:
        raise AppError(422, "CLOUD_NOT_CONFIGURED", "No cloud provider is configured on this computer.",
                       "Add a Gemini key and model to backend/.env (see README), restart, then try again.")
    if body.processing_mode == "local_llm" and not st.settings.ollama_enabled:
        raise AppError(422, "OLLAMA_NOT_ENABLED", "Local model support is not enabled.",
                       "Set NEUROCV_OLLAMA_ENABLED=true and NEUROCV_OLLAMA_MODEL in backend/.env, then restart.")
    if body.processing_mode == "cloud" and not body.cloud_consent.granted and not prev.cloud_consent.granted:
        raise AppError(422, "CLOUD_CONSENT_REQUIRED", "Cloud processing needs your explicit consent first.",
                       "Review what is shared, tick the categories you allow, and confirm consent.")
    if body.cloud_consent.granted and not prev.cloud_consent.granted:
        body.cloud_consent.granted_at = utcnow().isoformat() + "Z"
    if not body.cloud_consent.granted:
        body.cloud_consent.categories, body.cloud_consent.granted_at = [], None
        if body.processing_mode == "cloud":
            body.processing_mode = "local"  # revoking consent always returns to local processing
    if prev.personalised_cache and not body.personalised_cache:
        await st.cache.invalidate(scope=f"owner:{pid}")
        st.cache.forget_memory_scope(f"owner:{pid}")
    p.settings_json, p.updated_at = body.model_dump(), utcnow()
    await db.commit()
    return p.settings_json


@router.get("/profiles")
async def profiles(db: AsyncSession = Depends(db_session)) -> dict:
    return {"profiles": [{"id": p.id, "display_name": p.display_name, "is_default": p.is_default}
                         for p in await repo.list_profiles(db)]}


@router.post("/profiles", status_code=201)
async def create_profile(body: ProfileIn, db: AsyncSession = Depends(db_session)) -> dict:
    p = await repo.create_profile(db, body.display_name)
    return {"id": p.id, "display_name": p.display_name, "is_default": False}


@router.get("/profile/context")
async def get_context(pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    p = await repo.get_profile(db, pid)
    return ProfileContext.model_validate(p.context_json or {}).model_dump()


@router.put("/profile/context")
async def put_context(body: ProfileContext, pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    p = await repo.get_profile(db, pid)
    p.context_json, p.updated_at = body.model_dump(), utcnow()
    await db.commit()
    return p.context_json


@router.delete("/profile/context")
async def clear_context(pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    p = await repo.get_profile(db, pid)
    p.context_json = {}
    await db.commit()
    return {"cleared": True}


@router.post("/documents/extract")
async def extract(kind: str = Form(...), file: UploadFile | None = File(default=None), text_body: str | None = Form(default=None),
                  st: AppState = Depends(state)) -> dict:
    if kind not in ("resume", "jd"):
        raise AppError(422, "BAD_KIND", "Document kind must be 'resume' or 'jd'.", "Choose resume or job description.")
    if file is None and not (text_body or "").strip():
        raise AppError(422, "NO_DOCUMENT", "Provide a file or paste text.", "Upload a PDF/TXT or paste the text.")
    if file is not None:
        data = await file.read(st.settings.max_upload_bytes + 1)
        return await resume_parser.extract(data, file.filename or "", file.content_type, kind, st.settings.max_pdf_pages,
                                           st.settings.parse_timeout_seconds, st.settings.max_upload_bytes)
    body = (text_body or "")[:60000]
    result = resume_parser.analyse(body, kind)
    result["meta"] = {"source": "pasted"}
    return result


@router.delete("/data")
async def clear_all(pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session), st: AppState = Depends(state)) -> dict:
    counts = await repo.clear_profile_data(db, pid)
    st.cache.forget_memory_scope(f"owner:{pid}")
    return {"deleted": counts, "note": "Local data for this profile was deleted. Files you exported earlier and any text "
                                       "previously sent to an external provider are outside this app's control."}
