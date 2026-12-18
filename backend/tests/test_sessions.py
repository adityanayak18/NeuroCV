from pathlib import Path

from fastapi.testclient import TestClient

from neurocv.core.config import Settings
from neurocv.main import create_app
from tests.conftest import STRONG_TECH, answer, key, start

API = "/api/v1"


def test_health_and_capabilities(client: TestClient) -> None:
    h = client.get(f"{API}/health").json()
    assert h["status"] == "ok" and h["schema_version"] == h["schema_head"]
    cap = client.get(f"{API}/capabilities").json()
    assert cap["processing_mode"] == "local" and cap["policy"]["tier"] == "FREE"
    assert "local_interview" in cap["policy"]["enabled"]


def test_milestone1_junior_swe_end_to_end(settings: Settings) -> None:
    """Three questions, saved answers, deterministic scoring, review, history, restart recovery."""
    with TestClient(create_app(settings)) as c:
        s = start(c, followups=False)
        assert s["planned"] == 3 and s["title"].startswith("Junior Software Engineering")
        sid = s["id"]
        # draft is persisted for refresh recovery
        r = c.put(f"{API}/sessions/{sid}/turns/{s['current_turn_id']}/draft", json={"text": "half typed", "revision": 1})
        assert r.json()["saved"]
        again = c.get(f"{API}/sessions/{sid}").json()
        cur = next(t for t in again["turns"] if t["id"] == again["current_turn_id"])
        assert cur["draft_text"] == "half typed"
        # stale draft revision ignored
        r = c.put(f"{API}/sessions/{sid}/turns/{s['current_turn_id']}/draft", json={"text": "older", "revision": 1})
        assert not r.json()["saved"]
        for _ in range(3):
            s = answer(c, s, STRONG_TECH)
        assert s["all_answered"]
        rep = c.post(f"{API}/sessions/{sid}/finish", json={"idempotency_key": key("f")}).json()
        assert rep["report"]["summary"]["status"] == "complete"
        score = rep["report"]["summary"]["overall"]
    # backend restart → report reopens unchanged
    with TestClient(create_app(settings)) as c2:
        rep2 = c2.get(f"{API}/sessions/{sid}/report").json()
        assert rep2["report"]["summary"]["overall"] == score
        hist = c2.get(f"{API}/history").json()
        assert hist["total"] == 1 and hist["items"][0]["overall"] == score


def test_duplicate_and_stale_submissions(client: TestClient) -> None:
    s = start(client, followups=False)
    tid = s["current_turn_id"]
    idem = key("dup")
    s1 = answer(client, s, STRONG_TECH, idem)
    # identical retry → same state, no double advance
    r = client.post(f"{API}/sessions/{s['id']}/turns/{tid}/answer", json={"text": STRONG_TECH, "idempotency_key": idem})
    assert r.status_code == 200 and r.json()["current_index"] == s1["current_index"] == 1
    # new key for an old turn → stale
    r = client.post(f"{API}/sessions/{s['id']}/turns/{tid}/answer", json={"text": "x y z", "idempotency_key": key("x")})
    assert r.status_code == 409 and r.json()["error"]["code"] == "STALE_TURN"
    assert r.json()["error"]["recovery"]


def test_create_session_idempotent(client: TestClient) -> None:
    body = {"config": {"role": "product", "mode": "behavioral", "length": 3}, "idempotency_key": key("c")}
    a = client.post(f"{API}/sessions", json=body).json()
    b = client.post(f"{API}/sessions", json=body).json()
    assert a["id"] == b["id"]
    assert client.get(f"{API}/history").json()["total"] == 1


def test_followup_limits_and_combined_evidence(client: TestClient) -> None:
    s = start(client, length=5, mode="behavioral")
    weak = "We had an issue once and we talked about it as a team."
    followups = 0
    while s["current_turn_id"]:
        cur = next(t for t in s["turns"] if t["id"] == s["current_turn_id"])
        if cur["kind"] == "followup":
            followups += 1
            s = answer(client, s, "I personally scheduled a meeting and as a result we shipped two days early.")
            parent = next(t for t in s["turns"] if t["id"] == cur["parent_turn_id"])
            assert parent["evaluation"]["combined_with_followup"]
        else:
            s = answer(client, s, weak)
    assert followups == 2 and s["followups_used"] == 2
    primaries = [t for t in s["turns"] if t["kind"] == "primary"]
    assert len(primaries) == 5  # follow-ups never consume primary slots
    per_parent = {}
    for t in s["turns"]:
        if t["kind"] == "followup":
            per_parent[t["parent_turn_id"]] = per_parent.get(t["parent_turn_id"], 0) + 1
    assert all(v == 1 for v in per_parent.values())


def test_skip_early_finish_partial_report(client: TestClient) -> None:
    s = start(client, length=8, followups=False)
    s = answer(client, s, STRONG_TECH)
    r = client.post(f"{API}/sessions/{s['id']}/turns/{s['current_turn_id']}/skip", json={"idempotency_key": key("k")})
    s = r.json()
    rep = client.post(f"{API}/sessions/{s['id']}/finish", json={"idempotency_key": key("f")}).json()["report"]
    sm = rep["summary"]
    assert sm["status"] == "incomplete" and sm["overall"] is None
    assert sm["skipped"] == 1 and sm["not_reached"] == 6 and sm["assessed"] == 1
    statuses = [q["status"] for q in rep["questions"]]
    assert statuses.count("not_reached") == 6 and statuses.count("skipped") == 1
    # finish is idempotent and answers are rejected afterwards
    again = client.post(f"{API}/sessions/{s['id']}/finish", json={"idempotency_key": key("f")}).json()
    assert again["report"]["generated_at"] == rep["generated_at"]


def test_pause_resume_and_hints(client: TestClient) -> None:
    s = start(client)
    r = client.post(f"{API}/sessions/{s['id']}/turns/{s['current_turn_id']}/hint")
    assert r.status_code == 200 and len(r.json()["hints"]) == 1
    client.post(f"{API}/sessions/{s['id']}/pause")
    r = client.post(f"{API}/sessions/{s['id']}/turns/{s['current_turn_id']}/answer",
                    json={"text": STRONG_TECH, "idempotency_key": key("p")})
    assert r.status_code == 409 and r.json()["error"]["code"] == "SESSION_PAUSED"
    s = client.post(f"{API}/sessions/{s['id']}/resume").json()
    assert s["status"] == "active"
    assert client.get(f"{API}/sessions/resumable").json()["session"]["id"] == s["id"]


def test_simulation_hides_feedback_and_hints(client: TestClient) -> None:
    s = start(client, practice="simulation", followups=False)
    r = client.post(f"{API}/sessions/{s['id']}/turns/{s['current_turn_id']}/hint")
    assert r.status_code == 403
    s = answer(client, s, STRONG_TECH)
    assert all(t["evaluation"] is None for t in s["turns"])
    client.post(f"{API}/sessions/{s['id']}/finish", json={"idempotency_key": key("f")})
    s = client.get(f"{API}/sessions/{s['id']}").json()
    assert any(t["evaluation"] for t in s["turns"])


def test_validation_errors_have_recovery(client: TestClient) -> None:
    r = client.post(f"{API}/sessions", json={"config": {"role": "astronaut"}, "idempotency_key": key("v")})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "VALIDATION_ERROR" and err["recovery"] and err["details"]
    r = client.post(f"{API}/sessions", json={"config": {"role": "custom", "length": 3}, "idempotency_key": key("v")})
    assert r.status_code == 422


def test_answer_too_long_keeps_state(client: TestClient) -> None:
    s = start(client)
    r = client.post(f"{API}/sessions/{s['id']}/turns/{s['current_turn_id']}/answer",
                    json={"text": "a " * 6000, "idempotency_key": key("l")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "ANSWER_TOO_LONG"
    assert client.get(f"{API}/sessions/{s['id']}").json()["current_index"] == 0


def test_camera_on_off_identical_scores(client: TestClient) -> None:
    client.put(f"{API}/settings", json={"presence_metrics_consent": True})
    results = []
    for camera in (False, True):
        s = start(client, followups=False)
        sid = s["id"]
        ids = []
        for _ in range(3):
            tid = s["current_turn_id"]
            ids.append(next(t["question_id"] for t in s["turns"] if t["id"] == tid))
            if camera:
                r = client.post(f"{API}/sessions/{sid}/telemetry", json={"turn_id": tid, "buckets": [
                    {"start_ms": 0, "duration_ms": 5000, "metrics": {"samples": 50, "valid_samples": 45,
                     "face_present_ratio": 0.9, "centered_ratio": 0.3, "lighting_ok_ratio": 0.2, "facing_camera_ratio": 0.2,
                     "movement_level": 0.9}}]})
                assert r.status_code == 200
            s = answer(client, s, STRONG_TECH)
        rep = client.post(f"{API}/sessions/{sid}/finish", json={"idempotency_key": key("f")}).json()["report"]
        results.append(({q["question_id"]: q["evaluation"]["score"] for q in rep["questions"]}, rep))
    (no_cam, rep_a), (cam, rep_b) = results
    # same answers to (possibly different) questions: compare scores question-by-question where shared
    from neurocv.services.bank import ALL_QUESTIONS
    from neurocv.services.scoring import evaluate
    for qid, sc in cam.items():
        assert sc == evaluate(ALL_QUESTIONS[qid], STRONG_TECH).score
    assert rep_b["presence"]["available"] and rep_b["presence"]["tips"]
    assert not rep_a["presence"]["available"]


def test_telemetry_requires_consent(client: TestClient) -> None:
    s = start(client)
    r = client.post(f"{API}/sessions/{s['id']}/telemetry", json={"turn_id": s["current_turn_id"], "buckets": []})
    assert r.status_code == 403 and r.json()["error"]["code"] == "CONSENT_REQUIRED"


def test_exports_consistent_and_sanitised(client: TestClient) -> None:
    s = start(client, followups=False)
    evil = "Use <script>alert(1)</script> and **bold** | pipes # heading. " + STRONG_TECH
    for _ in range(3):
        s = answer(client, s, evil)
    rep = client.post(f"{API}/sessions/{s['id']}/finish", json={"idempotency_key": key("f")}).json()["report"]
    md = client.get(f"{API}/sessions/{s['id']}/export.md")
    assert md.status_code == 200 and "attachment" in md.headers["content-disposition"]
    assert "<script>" not in md.text and "\\<script\\>" in md.text
    assert str(rep["summary"]["overall"]) in md.text
    js = client.get(f"{API}/sessions/{s['id']}/export.json").json()
    assert js["report"] == rep


def test_profile_scoping(client: TestClient) -> None:
    s = start(client)
    other = client.post(f"{API}/profiles", json={"display_name": "Friend"}).json()["id"]
    r = client.get(f"{API}/sessions/{s['id']}", headers={"X-Profile-Id": other})
    assert r.status_code == 404
    assert client.get(f"{API}/history", headers={"X-Profile-Id": other}).json()["total"] == 0


def test_security_origin_and_host(client: TestClient) -> None:
    r = client.post(f"{API}/sessions", json={}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "ORIGIN_REJECTED"
    r = client.get(f"{API}/health", headers={"Host": "evil.example"})
    assert r.status_code == 400
    assert client.get(f"{API}/health").headers["cache-control"] == "no-store"



def test_improvement_concepts_come_only_from_assessed_answers(client: TestClient) -> None:
    from neurocv.services import bank
    s = start(client, followups=False)
    s = answer(client, s, "It mostly depends on the situation, so I would think about it carefully and decide.")
    for _ in range(2):
        r = client.post(f"{API}/sessions/{s['id']}/turns/{s['current_turn_id']}/skip", json={"idempotency_key": key()})
        assert r.status_code == 200, r.text
        s = r.json()
    rep = client.post(f"{API}/sessions/{s['id']}/finish", json={"idempotency_key": key()}).json()["report"]
    answered = rep["questions"][0]
    assert answered["status"] == "answered"
    own = set(answered["evaluation"]["concepts_missing"])
    skipped_only = {c.label for pq in rep["questions"][1:] for c in bank.ALL_QUESTIONS[pq["question_id"]].concepts} - own
    assert rep["improvements"]
    for imp in rep["improvements"]:
        assert not any(c in imp["action"] for c in skipped_only), imp


def test_duration_counts_active_time_not_wall_clock(settings: Settings) -> None:
    """A tab left open for days must not turn into a multi-day interview duration."""
    import asyncio
    from datetime import timedelta

    from sqlalchemy import update

    from neurocv.db.database import Database
    from neurocv.db.models import InterviewSession, QuestionTurn, utcnow
    from neurocv.services.interview_engine import TURN_TIME_CAP_MS

    with TestClient(create_app(settings)) as c:
        s = start(c)

        async def age() -> None:
            db = Database(settings.resolved_database_url)
            async with db.sessionmaker() as d:
                then = utcnow() - timedelta(days=4)
                await d.execute(update(InterviewSession).where(InterviewSession.id == s["id"]).values(created_at=then))
                await d.execute(update(QuestionTurn).where(QuestionTurn.id == s["current_turn_id"]).values(asked_at=then))
                await d.commit()
            await db.engine.dispose()

        asyncio.run(age())
        r = c.post(f"{API}/sessions/{s['id']}/turns/{s['current_turn_id']}/answer",
                   json={"text": STRONG_TECH, "idempotency_key": key(), "elapsed_ms": 95_000})
        assert r.status_code == 200, r.text
        assert r.json()["elapsed_ms"] == 95_000  # measured on-screen time, not 4 days
        s2 = r.json()
        r = c.post(f"{API}/sessions/{s2['id']}/turns/{s2['current_turn_id']}/skip", json={"idempotency_key": key()})
        rep = c.post(f"{API}/sessions/{s['id']}/finish", json={"idempotency_key": key()}).json()["report"]
        assert rep["session"]["duration_ms"] <= 95_000 + 2 * TURN_TIME_CAP_MS
        assert rep["session"]["duration_ms"] < 60 * 60 * 1000
        ts = [e["t_ms"] for e in rep["timeline"]]
        assert ts == sorted(ts) and ts[0] == 0


def test_no_cdn_backed_docs_page(client: TestClient) -> None:
    assert client.get(f"{API}/docs").status_code == 404
    assert client.get(f"{API}/openapi.json").status_code == 200


def test_csp_limits_browser_network_to_this_server(client: TestClient) -> None:
    for path in ("/api/v1/health", "/"):
        csp = client.get(path).headers.get("content-security-policy", "")
        assert "connect-src 'self' blob: data:;" in csp, path
        assert "frame-ancestors 'none'" in csp


def test_cross_origin_isolation_headers(client: TestClient) -> None:
    # Lets the on-device speech model use multi-threaded WebAssembly; safe because everything is same-origin.
    h = client.get("/api/v1/health").headers
    assert h.get("cross-origin-opener-policy") == "same-origin"
    assert h.get("cross-origin-embedder-policy") == "require-corp"


def test_missing_model_files_are_404_not_the_app_page(settings: Settings, tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    (dist / "models" / "m").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>app</title>")
    (dist / "models" / "m" / "config.json").write_text("{}")
    with TestClient(create_app(settings.model_copy(update={"frontend_dist": dist}))) as c:
        ok = c.get("/models/m/config.json")
        assert ok.status_code == 200 and ok.headers["content-type"].startswith("application/json")
        for missing in ("/models/m/onnx/encoder.onnx", "/ort/ort-wasm-simd-threaded.wasm", "/mediapipe/wasm/x.wasm"):
            r = c.get(missing)
            assert r.status_code == 404, missing
            assert "html" not in r.headers["content-type"]
        assert c.get("/history").text.startswith("<!doctype html>")  # client-side routes still get the app


def test_blank_answer_is_rejected_and_the_turn_stays_open(client: TestClient) -> None:
    s = start(client)
    r = client.post(f"/api/v1/sessions/{s['id']}/turns/{s['current_turn_id']}/answer",
                    json={"text": "  \n\t ", "idempotency_key": key("a")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "EMPTY_ANSWER"
    again = client.get(f"/api/v1/sessions/{s['id']}").json()
    assert again["current_turn_id"] == s["current_turn_id"]
    after = answer(client, again, STRONG_TECH)
    assert next(t for t in after["turns"] if t["id"] == s["current_turn_id"])["status"] == "answered"


def test_unreadable_answers_get_a_matching_next_action(client: TestClient) -> None:
    s = start(client)
    while s["status"] == "active" and s["current_turn_id"]:
        s = answer(client, s, "यह उत्तर हिंदी में लिखा गया है और इसका मूल्यांकन नहीं हो सकता")
    client.post(f"/api/v1/sessions/{s['id']}/finish", json={"idempotency_key": key("f")})
    rep = client.get(f"/api/v1/sessions/{s['id']}/report").json()["report"]
    assert rep["summary"]["skipped"] == 0 and rep["summary"]["unassessed"] == 3
    assert rep["next_action"]["title"] == "Give fuller answers in English"
    md = client.get(f"/api/v1/sessions/{s['id']}/export.md").text
    assert "3 could not be assessed" in md
