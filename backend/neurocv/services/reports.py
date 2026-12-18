"""Report generation (idempotent) and sanitised Markdown/JSON exports."""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv.core.errors import AppError
from neurocv.db import repository as repo
from neurocv.db.models import InterviewSession, Report, new_id, utcnow
from neurocv.services import bank
from neurocv.services.interview_engine import elapsed_ms, question_for, turn_active_ms
from neurocv.services.scoring import FIXES, RUBRICS, session_score

REPORT_SCHEMA_VERSION = 1
PRESENCE_MIN_COVERAGE = 0.4
PACE_MIN_SPEECH_MS = 10_000


def _presence(snaps: list, turns_by_id: dict[str, Any], turns: list) -> dict[str, Any]:  # noqa: ANN001
    """Aggregate consented compact telemetry. Never feeds the score."""
    pace_samples = []
    for t in turns:
        sp = t.speech_meta_json or {}
        if sp.get("speech_ms") and sp.get("spoken_words") and sp["speech_ms"] >= PACE_MIN_SPEECH_MS:
            pace_samples.append(sp["spoken_words"] / (sp["speech_ms"] / 60000))
    pace = None
    if pace_samples:
        wpm = round(sum(pace_samples) / len(pace_samples))
        pace = {"words_per_minute": wpm, "answers_measured": len(pace_samples),
                "note": "Measured from speech-recognition timing for spoken answers only."}
    if not snaps:
        return {"available": False, "reason": "No camera or microphone summaries were recorded for this session.",
                "pace": pace, "buckets": []}
    total = sum(s.metrics_json.get("samples", 0) for s in snaps)
    valid = sum(s.metrics_json.get("valid_samples", 0) for s in snaps)
    coverage = valid / total if total else 0.0

    def avg(key: str) -> float | None:
        num = den = 0.0
        for s in snaps:
            v = s.metrics_json.get(key)
            w = s.metrics_json.get("valid_samples", 0)
            if v is not None and w:
                num += v * w
                den += w
        return round(num / den, 2) if den else None

    buckets = [{
        "turn_id": s.turn_id,
        "turn_label": turns_by_id.get(s.turn_id, "?"),
        "start_ms": s.bucket_start_ms,
        "duration_ms": s.bucket_ms,
        "metrics": s.metrics_json,
    } for s in snaps]
    if coverage < PRESENCE_MIN_COVERAGE:
        return {"available": False, "coverage": round(coverage, 2), "pace": pace, "buckets": buckets,
                "reason": f"Only {round(coverage * 100)}% of camera samples were usable — too few for reliable observations."}
    metrics = {
        "face_visible": avg("face_present_ratio"),
        "centered_in_frame": avg("centered_ratio"),
        "lighting_ok": avg("lighting_ok_ratio"),
        "facing_camera_proxy": avg("facing_camera_ratio"),
        "movement_level": avg("movement_level"),
    }
    tips = []
    if metrics["centered_in_frame"] is not None and metrics["centered_in_frame"] < 0.6:
        tips.append("Your face was off-centre for much of the session. Adjust the camera so your head sits near the middle.")
    if metrics["lighting_ok"] is not None and metrics["lighting_ok"] < 0.6:
        tips.append("Lighting was often too dark or uneven. Face a window or lamp rather than sitting with light behind you.")
    if metrics["facing_camera_proxy"] is not None and metrics["facing_camera_proxy"] < 0.5:
        tips.append("Your head was often turned away from the camera (a rough proxy, not eye tracking). "
                    "Place notes near the camera to keep orientation natural.")
    if metrics["movement_level"] is not None and metrics["movement_level"] > 0.6:
        tips.append("There was frequent head movement. A stable seated position makes video calls easier to follow.")
    return {"available": True, "coverage": round(coverage, 2), "samples": total, "metrics": metrics, "tips": tips,
            "pace": pace, "buckets": buckets,
            "disclaimer": "Presence observations are rough visual proxies kept separate from answer quality. They never "
                          "affect the score and do not infer confidence, emotion or suitability."}


async def build_report(db: AsyncSession, s: InterviewSession) -> dict[str, Any]:
    turns = await repo.turns_for(db, s.id)
    snaps = await repo.telemetry_for(db, s.id)
    order = {e["qid"]: e for e in s.question_order_json}
    primaries = [t for t in turns if t.kind == "primary"]
    followups = {t.parent_turn_id: t for t in turns if t.kind == "followup"}
    planned = len(s.question_order_json)

    evals: list[dict[str, Any] | None] = []
    per_q = []
    labels: dict[str, str] = {}
    for t in primaries:
        qq = question_for(order[t.question_id])
        ref = f"Q{t.position + 1}"
        labels[t.id] = ref
        ev = t.evaluation_json if t.status in ("answered", "skipped") else None
        evals.append(ev)
        fu = followups.get(t.id)
        if fu:
            labels[fu.id] = ref + "-F"
        per_q.append({
            "ref": ref,
            "turn_id": t.id,
            "question_id": t.question_id,
            "prompt": t.prompt_text,
            "mode": t.question_mode,
            "competencies": qq.competencies,
            "status": t.status if t.status in ("answered", "skipped") else "not_reached",
            "answer": t.answer_text,
            "hints_used": t.hints_used,
            "elapsed_ms": t.elapsed_ms,
            "evaluation": ev,
            "anchors": qq.anchors(),
            "followup": {"ref": ref + "-F", "turn_id": fu.id, "prompt": fu.prompt_text, "status": fu.status,
                         "answer": fu.answer_text} if fu else None,
        })

    summary = session_score([e for e in evals if e is not None], planned)
    dims = summary["dimensions"]
    strengths = [f"{d['label']} (avg {d['average']}/4 across {d['samples']} answer(s))"
                 for d in sorted(dims, key=lambda d: -d["average"]) if d["average"] >= 3][:3]
    # Prioritise by weighted gap; attach the weakest question as evidence.
    weights: dict[str, int] = {}
    for r in RUBRICS.values():
        for d in r["dimensions"]:
            weights[d["key"]] = d["weight"]
    improvements = []
    for d in sorted(dims, key=lambda d: -((4 - d["average"]) * weights.get(d["key"], 10))):
        if d["average"] >= 3.5:
            continue
        worst = None
        for pq in per_q:
            ev = pq["evaluation"]
            if ev and ev["status"] == "assessed":
                for dd in ev["dims"]:
                    if dd["key"] == d["key"] and (worst is None or dd["score"] < worst[1]):
                        worst = (pq["ref"], dd["score"])
        # Only answered questions can have "missing" concepts (a skipped question is reported as skipped);
        # list the cited question's gaps first so the advice matches its evidence link.
        assessed = [pq for pq in per_q if pq["evaluation"] and pq["evaluation"]["status"] == "assessed"]
        assessed.sort(key=lambda pq: pq["ref"] != (worst[0] if worst else None))
        missing = ", ".join(list(dict.fromkeys(c for pq in assessed for c in pq["evaluation"]["concepts_missing"]))[:3])
        improvements.append({
            "key": d["key"], "label": d["label"], "average": d["average"],
            "action": FIXES[d["key"]].format(missing=missing or "the expected concepts"),
            "evidence_ref": worst[0] if worst else None,
        })
        if len(improvements) == 3:
            break
    cfg = s.config_json
    if summary["status"] == "incomplete" and summary.get("unassessed"):
        n = summary["unassessed"]
        next_action = {"title": "Give fuller answers in English",
                       "detail": f"{n} answer{'s were' if n != 1 else ' was'} too short or not in English, so the local rules couldn't "
                                 f"assess {'them' if n != 1 else 'it'}. A few clear sentences per question are enough for an estimate.",
                       "setup": {**cfg}}
    elif summary["status"] == "incomplete":
        next_action = {"title": "Complete more questions for a full estimate",
                       "detail": f"Answer at least {summary['minimum_for_estimate']} of {planned} questions to get a practice estimate.",
                       "setup": {**cfg}}
    elif improvements:
        top = improvements[0]
        drill_mode = next((m for m, r in RUBRICS.items() if any(x["key"] == top["key"] for x in r["dimensions"])), cfg["mode"])
        next_action = {"title": f"Drill: {top['label']}", "detail": top["action"],
                       "setup": {**cfg, "mode": drill_mode, "length": 3, "practice": "guided"}}
    else:
        harder = {"easy": "standard", "standard": "hard", "hard": "hard"}[cfg["difficulty"]]
        next_action = {"title": "Raise the difficulty", "detail": "You met the rubric well. Try a harder or longer simulation.",
                       "setup": {**cfg, "difficulty": harder, "practice": "simulation"}}

    # Timeline on the active-time axis (same basis as duration_ms): each finished turn occupies its measured span.
    timeline = []
    cursor = 0
    for t in sorted((t for t in turns if t.asked_at), key=lambda t: t.asked_at):
        lab = labels.get(t.id, "?")
        timeline.append({"t_ms": cursor, "event": "asked", "ref": lab})
        spent = turn_active_ms(t)
        if spent is not None:
            cursor += spent
            timeline.append({"t_ms": cursor, "event": t.status, "ref": lab})
    role_label = cfg.get("custom_role_title") or bank.ROLE_LABELS.get(cfg["role"], cfg["role"])
    return {
        "schema_version": REPORT_SCHEMA_VERSION,
        "rubric_version": s.rubric_version,
        "bank_version": s.bank_version,
        "generated_at": utcnow().isoformat() + "Z",
        "source": "local-rules",
        "session": {"id": s.id, "title": s.title, "role": cfg["role"], "role_label": role_label,
                    "seniority": cfg["seniority"], "mode": cfg["mode"], "difficulty": cfg["difficulty"],
                    "practice": cfg["practice"], "length": planned, "created_at": s.created_at.isoformat() + "Z",
                    "duration_ms": elapsed_ms(turns)},
        "summary": summary,
        "strengths": strengths,
        "improvements": improvements,
        "next_action": next_action,
        "questions": per_q,
        "timeline": timeline,
        "presence": _presence(snaps, labels, turns),
        "rubric": {m: RUBRICS[m] for m in sorted({pq["mode"] for pq in per_q})},
        "limits": "Local rules check structure, expected-concept coverage and stated misconceptions. They cannot fully "
                  "verify open-ended technical correctness. Treat the number as a practice estimate.",
    }


async def finish(db: AsyncSession, s: InterviewSession, idem: str) -> Report:
    existing = await repo.report_for(db, s.id)
    if existing:
        return existing
    if s.status == "paused" and s.paused_at:
        s.paused_ms += int((utcnow() - s.paused_at).total_seconds() * 1000)
        s.paused_at = None
    s.status, s.finished_at, s.updated_at = "completed", utcnow(), utcnow()
    # Any question still open is closed as not reached.
    for t in await repo.turns_for(db, s.id):
        if t.status == "asked":
            t.status = "pending" if t.kind == "primary" else "skipped"
    await db.flush()
    data = await build_report(db, s)
    r = Report(id=new_id("rep"), session_id=s.id, profile_id=s.profile_id, status=data["summary"]["status"],
               overall_score=data["summary"]["overall"], rubric_version=s.rubric_version,
               schema_version=REPORT_SCHEMA_VERSION, report_json=data, idempotency_key=idem)
    db.add(r)
    await repo.log_event(db, s.profile_id, "session_finished", {"session_id": s.id})
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        existing = await repo.report_for(db, s.id)
        if existing:
            return existing
        raise AppError(409, "REPORT_CONFLICT", "The report is being generated.", "Retry in a moment.") from exc
    return r


# --------------------------------------------------------------------- exports

_MD_SPECIAL = re.compile(r"([\\`*_{}\[\]<>#|])")
_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def md_escape(text: str | None) -> str:
    if not text:
        return ""
    return _MD_SPECIAL.sub(r"\\\1", _CTRL.sub("", text))


def to_markdown(report: dict[str, Any], enrichment: dict[str, Any] | None = None) -> str:
    s, sm = report["session"], report["summary"]
    out = [f"# NeuroCV interview report — {md_escape(s['title'])}", ""]
    out.append(f"- Date: {s['created_at'][:10]}")
    out.append(f"- Role: {md_escape(s['role_label'])} · {s['seniority']} · {s['mode']} · {s['difficulty']} · {s['practice']}")
    score = f"{sm['overall']}/100" if sm["overall"] is not None else "Not enough evidence"
    out.append(f"- Practice estimate: **{score}** ({sm['status']}) — {sm['label']}")
    unassessed = f", {sm['unassessed']} could not be assessed" if sm.get("unassessed") else ""
    out.append(f"- Coverage: {sm['assessed']} assessed, {sm['skipped']} skipped{unassessed}, {sm['not_reached']} not reached of {sm['planned']}")
    out.append(f"- Rubric {report['rubric_version']} · question bank {report['bank_version']} · report schema {report['schema_version']}")
    out += ["", "## Next action", f"**{md_escape(report['next_action']['title'])}** — {md_escape(report['next_action']['detail'])}", ""]
    if report["strengths"]:
        out += ["## Strengths", *[f"- {md_escape(x)}" for x in report["strengths"]], ""]
    if report["improvements"]:
        out.append("## Prioritised improvements")
        for i, imp in enumerate(report["improvements"], 1):
            ref = f" (see {imp['evidence_ref']})" if imp["evidence_ref"] else ""
            out.append(f"{i}. **{md_escape(imp['label'])}** — avg {imp['average']}/4{ref}. {md_escape(imp['action'])}")
        out.append("")
    if sm["dimensions"]:
        out += ["## Skill dimensions", "", "| Dimension | Average (0–4) | Answers |", "|---|---|---|"]
        out += [f"| {md_escape(d['label'])} | {d['average']} | {d['samples']} |" for d in sm["dimensions"]]
        out.append("")
    out.append("## Questions")
    for pq in report["questions"]:
        ev = pq["evaluation"]
        sc = f"{ev['score']}/100" if ev and ev.get("score") is not None else pq["status"].replace("_", " ")
        out += ["", f"### {pq['ref']}. {md_escape(pq['prompt'])}", f"*{pq['mode']} · {sc}*", ""]
        if pq["answer"]:
            out += ["**Your answer**", "", "> " + md_escape(pq["answer"]).replace("\n", "\n> "), ""]
        if pq["followup"] and pq["followup"]["answer"]:
            out += [f"**Follow-up:** {md_escape(pq['followup']['prompt'])}", "",
                    "> " + md_escape(pq["followup"]["answer"]).replace("\n", "\n> "), ""]
        if ev:
            if ev.get("evidence"):
                out.append(f"- Evidence: “{md_escape(ev['evidence']['excerpt'])}”")
            for key, lab in (("worked", "What worked"), ("gap", "Gap"), ("fix", "Fix")):
                if ev.get(key):
                    out.append(f"- {lab}: {md_escape(ev[key])}")
            if ev.get("dims"):
                out.append("- Scores: " + ", ".join(f"{md_escape(d['label'])} {d['score']}/4" for d in ev["dims"]))
            if ev.get("improved_example"):
                out += ["", "**Improved example**", "", md_escape(ev["improved_example"]).replace("\\*\\*", "**")]
    pr = report["presence"]
    out += ["", "## Presence observations (separate from score)"]
    if pr.get("available"):
        out.append(f"Sample coverage {round(pr['coverage'] * 100)}%. {pr['disclaimer']}")
        for k, v in pr["metrics"].items():
            if v is not None:
                out.append(f"- {k.replace('_', ' ')}: {round(v * 100)}%")
        out += [f"- Tip: {md_escape(t)}" for t in pr["tips"]]
    else:
        out.append(md_escape(pr.get("reason", "Not recorded.")))
    if pr.get("pace"):
        out.append(f"- Speaking pace: {pr['pace']['words_per_minute']} words/min ({pr['pace']['answers_measured']} spoken answer(s))")
    if enrichment:
        out += ["", f"## Enhanced feedback ({md_escape(enrichment.get('source', 'model'))})"]
        for item in enrichment.get("items", []):
            out.append(f"- {item['ref']}: {md_escape(item['advice'])}")
    out += ["", "---", md_escape(report["limits"]), ""]
    return "\n".join(out)
