from fastapi.testclient import TestClient

from neurocv.core import tiers
from tests.conftest import STRONG_TECH, answer, key, start

API = "/api/v1"
BEH = "We had a disagreement once and we discussed it as a team and it was fine."


def finished(client: TestClient, **cfg) -> dict:  # noqa: ANN003
    s = start(client, followups=False, **cfg)
    while s["current_turn_id"]:
        s = answer(client, s, BEH)
    client.post(f"{API}/sessions/{s['id']}/finish", json={"idempotency_key": key("f")})
    return s


def msg(client: TestClient, tid: str, **body) -> dict:  # noqa: ANN003
    r = client.post(f"{API}/coach/threads/{tid}/messages", json={"idempotency_key": key("m"), **body})
    assert r.status_code == 200, r.text
    return r.json()


def test_coach_actions_cite_real_sessions(client: TestClient) -> None:
    s = finished(client, mode="behavioral")
    t = client.post(f"{API}/coach/threads", json={"session_ids": [s["id"]]}).json()
    turn = s["turns"][0]["id"]
    star = msg(client, t["id"], action="star_rewrite", turn_ref=turn)["coach"]
    assert "Situation" in star["content"] and star["citations"][0]["session_id"] == s["id"]
    assert star["citations"][0]["turn_id"] == turn
    explain = msg(client, t["id"], action="explain", turn_ref=turn)["coach"]
    assert "/4" in explain["content"]
    drill = msg(client, t["id"], action="micro_drill")["coach"]
    assert "micro-drills" in drill["content"] and drill["citations"]
    plan = msg(client, t["id"], action="study_plan")["coach"]
    assert "Day 1" in plan["content"]
    ask = msg(client, t["id"], text="disagreement with a teammate")["coach"]
    assert ask["citations"] and all(c["session_id"] == s["id"] for c in ask["citations"] if c["session_id"])
    assert ask["source"] == "local"


def test_coach_message_idempotent(client: TestClient) -> None:
    t = client.post(f"{API}/coach/threads", json={}).json()
    k = key("m")
    a = client.post(f"{API}/coach/threads/{t['id']}/messages", json={"text": "hello there", "idempotency_key": k}).json()
    b = client.post(f"{API}/coach/threads/{t['id']}/messages", json={"text": "hello there", "idempotency_key": k}).json()
    assert a["user"]["id"] == b["user"]["id"]
    assert len(client.get(f"{API}/coach/threads/{t['id']}").json()["messages"]) == 2


def test_delete_session_cascades(client: TestClient) -> None:
    client.put(f"{API}/settings", json={"presence_metrics_consent": True})
    s = finished(client, mode="behavioral")
    keep = finished(client, mode="behavioral")
    t = client.post(f"{API}/coach/threads", json={"session_ids": [s["id"], keep["id"]]}).json()
    msg(client, t["id"], action="star_rewrite", turn_ref=s["turns"][0]["id"])
    r = client.delete(f"{API}/sessions/{s['id']}")
    counts = r.json()["deleted"]
    assert counts["sessions"] == 1 and counts["reports"] == 1 and counts["turns"] >= 3 and counts["coach_messages"] >= 1
    assert client.get(f"{API}/sessions/{s['id']}").status_code == 404
    assert client.get(f"{API}/sessions/{s['id']}/report").status_code == 404
    th = client.get(f"{API}/coach/threads/{t['id']}").json()
    assert th["session_ids"] == [keep["id"]]
    assert all(s["id"] not in str(m) for m in th["messages"])
    assert client.get(f"{API}/history").json()["total"] == 1


def test_clear_all_data(client: TestClient) -> None:
    client.put(f"{API}/profile/context", json={"skills": ["Python"], "confirmed": True})
    finished(client)
    client.post(f"{API}/coach/threads", json={})
    r = client.delete(f"{API}/data").json()
    assert r["deleted"]["sessions"] == 1 and "outside this app" in r["note"]
    assert client.get(f"{API}/history").json()["total"] == 0
    assert client.get(f"{API}/coach/threads").json()["threads"] == []
    assert client.get(f"{API}/profile/context").json()["skills"] == []
    assert client.get(f"{API}/settings").json()["processing_mode"] == "local"


def test_history_filters_progress_compare(client: TestClient) -> None:
    a = finished(client, mode="behavioral")
    b = finished(client, mode="technical")
    assert client.get(f"{API}/history", params={"mode": "technical"}).json()["total"] == 1
    assert client.get(f"{API}/history", params={"q": "behavioral"}).json()["total"] == 1
    prog = client.get(f"{API}/progress").json()
    assert len(prog["points"]) == 2
    cmp = client.get(f"{API}/compare", params={"a": a["id"], "b": b["id"]}).json()
    assert any("modes" in w for w in cmp["warnings"])


def test_capability_policy() -> None:
    rep = tiers.report()
    assert rep.tier == "FREE" and "billing" in rep.future_boundaries
    assert all(tiers.is_enabled(c) for c in tiers.POLICY[tiers.Tier.FREE])
    assert not tiers.is_enabled(tiers.Capability.BILLING, tiers.Tier.ENTERPRISE)


def test_coach_answers_common_questions_from_reports(client: TestClient) -> None:
    from neurocv.services.coach_chatbot import detect_intent
    assert detect_intent("What should I practise first?") == "priority"
    assert detect_intent("what are my weaknesses") == "priority"
    assert detect_intent("Can you make me a study plan?") == "study_plan"
    assert detect_intent("give me some drills") == "micro_drill"
    assert detect_intent("disagreement with a teammate") is None

    s = finished(client, mode="behavioral")
    t = client.post(f"{API}/coach/threads", json={"session_ids": [s["id"]]}).json()
    first = msg(client, t["id"], text="What should I practise first?")["coach"]
    assert first["content"].startswith("**Practise ") and "couldn't find" not in first["content"]
    assert first["citations"] and all(c["session_id"] == s["id"] for c in first["citations"])
    plan = msg(client, t["id"], text="make me a study plan")["coach"]
    assert "Day 1" in plan["content"]

    # Without attached sessions the coach uses the profile's recent reports.
    bare = client.post(f"{API}/coach/threads", json={"session_ids": []}).json()
    assert msg(client, bare["id"], text="where should I start?")["coach"]["content"].startswith("**Practise ")


def test_coach_and_progress_use_the_latest_interviews(client) -> None:  # noqa: ANN001
    ids = []
    for _ in range(11):
        s = start(client)
        client.post(f"/api/v1/sessions/{s['id']}/finish", json={"idempotency_key": key("f")})
        ids.append(s["id"])
    pts = client.get("/api/v1/progress").json()["points"]
    assert [p["session_id"] for p in pts] == ids
    s = start(client)
    s = answer(client, s, STRONG_TECH)
    s = answer(client, s, STRONG_TECH)
    s = answer(client, s, STRONG_TECH)
    client.post(f"/api/v1/sessions/{s['id']}/finish", json={"idempotency_key": key("f")})
    t = client.post("/api/v1/coach/threads", json={"title": "t"}).json()
    r = client.post(f"/api/v1/coach/threads/{t['id']}/messages",
                    json={"text": "what should I practise first?", "idempotency_key": key("m")}).json()
    assert r["coach"]["citations"] and r["coach"]["citations"][0]["session_id"] == s["id"]
