from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv.api.deps import db_session, profile_id
from neurocv.core.errors import AppError, not_found
from neurocv.db import repository as repo

router = APIRouter(tags=["history"])


@router.get("/history")
async def history(q: str | None = Query(default=None, max_length=80), role: str | None = Query(default=None, max_length=30),
                  mode: str | None = Query(default=None, max_length=20), status: str | None = Query(default=None, max_length=20),
                  limit: int = Query(default=20, ge=1, le=100), offset: int = Query(default=0, ge=0),
                  pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    rows, total = await repo.history(db, pid, q, role, mode, status, limit, offset)
    items = []
    for s, r in rows:
        items.append({
            "id": s.id, "title": s.title, "status": s.status, "created_at": s.created_at.isoformat() + "Z",
            "role": s.config_json["role"], "mode": s.config_json["mode"], "practice": s.config_json["practice"],
            "length": len(s.question_order_json), "rubric_version": s.rubric_version,
            "report_status": r.status if r else None, "overall": r.overall_score if r else None,
        })
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.get("/progress")
async def progress(pid: str = Depends(profile_id), db: AsyncSession = Depends(db_session)) -> dict:
    rows = await repo.reports_for_profile(db, pid, limit=100)
    points = []
    for s, r in rows:
        points.append({"session_id": s.id, "title": s.title, "date": s.created_at.isoformat() + "Z",
                       "mode": s.config_json["mode"], "overall": r.overall_score, "status": r.status,
                       "rubric_version": r.rubric_version,
                       "dimensions": {d["key"]: d["average"] for d in r.report_json["summary"]["dimensions"]}})
    versions = sorted({p["rubric_version"] for p in points})
    return {"points": points, "rubric_versions": versions,
            "note": "Scores from different rubric versions are not directly comparable." if len(versions) > 1 else None}


@router.get("/compare")
async def compare(a: str = Query(max_length=40), b: str = Query(max_length=40), pid: str = Depends(profile_id),
                  db: AsyncSession = Depends(db_session)) -> dict:
    out = []
    for sid in (a, b):
        s = await repo.get_session(db, pid, sid)
        if not s:
            raise not_found("Interview")
        r = await repo.report_for(db, sid)
        if not r:
            raise AppError(409, "REPORT_NOT_READY", "Both interviews need a report to compare.", "Finish the interview first.")
        out.append((s, r))
    (sa, ra), (sb, rb) = out
    dims_a = {d["key"]: d for d in ra.report_json["summary"]["dimensions"]}
    dims_b = {d["key"]: d for d in rb.report_json["summary"]["dimensions"]}
    rows = []
    for k in sorted(set(dims_a) | set(dims_b)):
        da, db_ = dims_a.get(k), dims_b.get(k)
        rows.append({"key": k, "label": (da or db_)["label"], "a": da["average"] if da else None,
                     "b": db_["average"] if db_ else None,
                     "delta": round(db_["average"] - da["average"], 2) if da and db_ else None})
    warnings = []
    if ra.rubric_version != rb.rubric_version:
        warnings.append(f"Rubric changed ({ra.rubric_version} → {rb.rubric_version}); differences may reflect scoring changes.")
    if sa.config_json["mode"] != sb.config_json["mode"]:
        warnings.append("Different interview modes; only shared dimensions are directly comparable.")
    if sa.config_json["role"] != sb.config_json["role"]:
        warnings.append("Different roles; question pools differ.")
    def side(s, r):  # noqa: ANN001, ANN202
        return {"id": s.id, "title": s.title, "date": s.created_at.isoformat() + "Z", "overall": r.overall_score,
                "status": r.status, "rubric_version": r.rubric_version, "mode": s.config_json["mode"]}
    delta = round(rb.overall_score - ra.overall_score, 1) if ra.overall_score is not None and rb.overall_score is not None else None
    return {"a": side(sa, ra), "b": side(sb, rb), "overall_delta": delta, "dimensions": rows, "warnings": warnings}
