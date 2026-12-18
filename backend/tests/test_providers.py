"""Mocked-provider resilience tests. No real network calls are made."""

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from neurocv.core.config import Settings
from neurocv.db.database import Database
from neurocv.main import create_app
from neurocv.services.cache import Cache, cache_key
from neurocv.services.enrichment import Enrichment, validator
from neurocv.services.llm_router import Router, redact
from neurocv.services.providers import ProviderError, build_providers
from tests.conftest import STRONG_TECH, answer, key, start


class FakeProvider:
    def __init__(self, outputs: list[Any], name: str = "gemini", local: bool = False, model: str = "m") -> None:
        self.outputs = list(outputs)
        self.name, self.model, self.is_local = name, model, local
        self.calls = 0

    async def available(self) -> tuple[bool, str]:
        return True, "ok"

    async def generate_json(self, system: str, user: str, schema: dict, timeout: float) -> str:
        self.calls += 1
        out = self.outputs.pop(0) if self.outputs else self.outputs_last
        if isinstance(out, Exception):
            raise out
        if out == "SLOW":
            await asyncio.sleep(10)
        return out

    outputs_last: Any = ProviderError("unavailable", "exhausted")


ANSWERS = {"Q1": "I would use a hash set because lookups are fast."}
QUESTIONS = {"Q1": "Find duplicates"}
GOOD = json.dumps({"items": [{"ref": "Q1", "quote": "use a hash set", "advice": "Explain the memory trade-off of the hash set."}]})


async def make_router(tmp_path: Path, **kw: Any) -> Router:
    s = Settings(database_url=f"sqlite+aiosqlite:///{(tmp_path / 'r.db').as_posix()}", data_dir=tmp_path, _env_file=None,
                 cloud_daily_request_budget=kw.pop("daily", 50), cloud_per_minute_budget=kw.pop("minute", 10),
                 provider_total_deadline_seconds=kw.pop("deadline", 5), **kw)
    db = Database(s.resolved_database_url)
    await db.init()
    cache = Cache(db.sessionmaker, 3600, 10, 100)

    async def nosleep(_: float) -> None:
        return None
    r = Router(s, db.sessionmaker, cache, sleep=nosleep)
    r.test_db = db  # type: ignore[attr-defined]
    return r


def go_run(coro_fn):  # noqa: ANN001, ANN201
    async def wrapper() -> None:
        r = await coro_fn()
        if r is not None:
            await r.test_db.dispose()
    asyncio.run(wrapper())


def run(router: Router, providers: list, parts: dict | None = None, use_cache: bool = True):  # noqa: ANN201
    return router.run(task="t", providers=providers, user_prompt="p", schema=Enrichment, validate=validator(ANSWERS, QUESTIONS),
                      cache_parts=parts or {"x": 1}, scope="global", use_cache=use_cache)


def test_local_mode_builds_no_providers() -> None:
    s = Settings(_env_file=None, ollama_enabled=True, ollama_model="x", gemini_api_key=SecretStr("k"), gemini_primary_model="m")
    assert build_providers(s, "local") == []
    assert [p.name for p in build_providers(s, "local_llm")] == ["ollama"]
    assert [p.name for p in build_providers(s, "cloud")] == ["gemini", "ollama"]
    assert build_providers(Settings(_env_file=None), "cloud") == []  # missing key → nothing


def test_success_then_cache_hit(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path)
        p = FakeProvider([GOOD])
        res = await run(r, [p])
        assert res.value and res.source == "gemini:m"
        res2 = await run(r, [p])
        assert res2.meta["cache"] == "hit" and p.calls == 1
        return r
    go_run(go)


def test_malformed_output_one_repair_then_fallback(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path)
        p = FakeProvider(["not json", "{\"items\": []}", GOOD])
        res = await run(r, [p])
        assert res.value is None and res.source == "local"
        assert p.calls == 2  # original + exactly one repair
        p2 = FakeProvider(["not json", GOOD])
        res = await run(r, [p2], parts={"y": 2})
        assert res.value is not None and p2.calls == 2
        return r
    go_run(go)


def test_ungrounded_quote_and_numbers_rejected() -> None:
    check = validator(ANSWERS, QUESTIONS)
    bad_quote = Enrichment.model_validate({"items": [{"ref": "Q1", "quote": "I led a team of 40", "advice": "Good leadership shown here."}]})
    assert check(bad_quote)
    bad_num = Enrichment.model_validate({"items": [{"ref": "Q1", "quote": "use a hash set", "advice": "Say it cut latency by 73 percent."}]})
    assert any("unsupported numbers" in p for p in check(bad_num))
    unknown = Enrichment.model_validate({"items": [{"ref": "Q9", "quote": "x", "advice": "Something useful here."}]})
    assert check(unknown)


def test_timeout_falls_back(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path, deadline=0.8)
        res = await run(r, [FakeProvider(["SLOW"])])
        assert res.value is None and res.source == "local"
        return r
    go_run(go)


def test_rate_limit_retries_with_backoff_then_next_provider(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path)
        slept: list[float] = []

        async def rec(t: float) -> None:
            slept.append(t)
        r.sleep = rec
        p1 = FakeProvider([ProviderError("rate_limited", "429", retry_after=2.0)] * 3)
        p2 = FakeProvider([GOOD], name="gemini-light")
        res = await run(r, [p1, p2])
        assert res.source == "gemini-light:m" and p1.calls == 3
        assert len(slept) == 2 and slept[0] >= 2.0  # honours Retry-After
        return r
    go_run(go)


def test_invalid_credentials_not_retried(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path)
        p = FakeProvider([ProviderError("auth", "401")])
        res = await run(r, [p])
        assert res.value is None and p.calls == 1
        res = await run(r, [p], parts={"z": 1})
        assert p.calls == 1  # skipped afterwards
        return r
    go_run(go)


def test_quota_budget_exhaustion(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path, daily=1, minute=5)
        p = FakeProvider([GOOD, GOOD])
        assert (await run(r, [p], use_cache=False)).value
        res = await run(r, [p], parts={"n": 2}, use_cache=False)
        assert res.value is None and p.calls == 1
        assert (await r.usage("gemini"))["day"] == 1
        # local provider ignores the cloud budget
        lp = FakeProvider([GOOD], name="ollama", local=True)
        assert (await run(r, [lp], parts={"n": 3})).value
        return r
    go_run(go)


def test_zero_budget_means_zero_cloud_calls(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path, daily=0, minute=0)
        p = FakeProvider([GOOD])
        res = await run(r, [p])
        assert res.value is None and p.calls == 0
        return r
    go_run(go)


def test_circuit_breaker_opens(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path)
        p = FakeProvider([ProviderError("unavailable", "503")] * 20)
        await run(r, [p], parts={"a": 1})
        calls = p.calls
        await run(r, [p], parts={"a": 2})
        assert p.calls == calls  # breaker open: no further calls
        assert r.snapshot()["breakers"]["gemini:m"]["state"] == "open"
        return r
    go_run(go)


def test_cache_isolation_and_invalidation(tmp_path: Path) -> None:
    async def go():  # noqa: ANN202
        r = await make_router(tmp_path)
        c = r.cache
        k = cache_key("t", {"a": 1})
        assert k == cache_key("t", {"a": 1}) and k != cache_key("t", {"a": 2})
        await c.set(k, "owner:prof_a", "t", {"v": 1})
        assert await c.get(k, "owner:prof_b") is None
        assert await c.get(k, "owner:prof_a") == {"v": 1}
        await c.invalidate(scope="owner:prof_a")
        c.forget_memory_scope("owner:prof_a")
        assert await c.get(k, "owner:prof_a") is None
        return r
    go_run(go)


def test_redaction() -> None:
    out = redact("Mail jane@x.com or call +91 98765 43210, see https://x.dev. I am Jane.", ["Jane"])
    assert "jane@x.com" not in out and "98765" not in out and "https://" not in out and "Jane" not in out


def test_local_mode_makes_zero_external_calls(client: TestClient, no_network: list[str]) -> None:
    s = start(client, followups=False)
    for _ in range(3):
        s = answer(client, s, STRONG_TECH)
    client.post(f"/api/v1/sessions/{s['id']}/finish", json={"idempotency_key": key("f")})
    r = client.post(f"/api/v1/sessions/{s['id']}/report/enrich")
    assert r.json()["source"] == "local"
    t = client.post("/api/v1/coach/threads", json={"session_ids": [s["id"]]}).json()
    client.post(f"/api/v1/coach/threads/{t['id']}/messages", json={"text": "how do I improve trade-offs?",
                                                                   "idempotency_key": key("m")})
    client.get("/api/v1/capabilities")
    assert no_network == []


def test_cloud_mode_requires_config_and_consent(tmp_path: Path) -> None:
    s = Settings(database_url=f"sqlite+aiosqlite:///{(tmp_path / 'c.db').as_posix()}", data_dir=tmp_path, _env_file=None)
    with TestClient(create_app(s)) as c:
        r = c.put("/api/v1/settings", json={"processing_mode": "cloud"})
        assert r.status_code == 422 and r.json()["error"]["code"] == "CLOUD_NOT_CONFIGURED"
    s2 = Settings(database_url=f"sqlite+aiosqlite:///{(tmp_path / 'd.db').as_posix()}", data_dir=tmp_path, _env_file=None,
                  gemini_api_key=SecretStr("test-key"), gemini_primary_model="test-model")
    with TestClient(create_app(s2)) as c:
        r = c.put("/api/v1/settings", json={"processing_mode": "cloud"})
        assert r.status_code == 422 and r.json()["error"]["code"] == "CLOUD_CONSENT_REQUIRED"
        # consent that excludes answer text → enrichment refused
        assert c.put("/api/v1/settings", json={"processing_mode": "cloud", "cloud_consent": {
            "granted": True, "categories": ["feedback_summary"]}}).status_code == 200
        ses = start(c, followups=False)
        for _ in range(3):
            ses = answer(c, ses, STRONG_TECH)
        c.post(f"/api/v1/sessions/{ses['id']}/finish", json={"idempotency_key": key("f")})
        r = c.post(f"/api/v1/sessions/{ses['id']}/report/enrich")
        assert r.status_code == 403 and r.json()["error"]["code"] == "CLOUD_CONSENT_REQUIRED"
        ok = c.get("/api/v1/settings").json()
        assert ok["cloud_consent"]["granted_at"]
        revoked = c.put("/api/v1/settings", json={"processing_mode": "cloud", "cloud_consent": {"granted": False}}).json()
        assert revoked["processing_mode"] == "local" and revoked["cloud_consent"]["categories"] == []


@pytest.mark.parametrize("mode", ["local_llm"])
def test_ollama_mode_requires_enable(tmp_path: Path, mode: str) -> None:
    s = Settings(database_url=f"sqlite+aiosqlite:///{(tmp_path / 'o.db').as_posix()}", data_dir=tmp_path, _env_file=None)
    with TestClient(create_app(s)) as c:
        r = c.put("/api/v1/settings", json={"processing_mode": mode})
        assert r.status_code == 422 and r.json()["error"]["code"] == "OLLAMA_NOT_ENABLED"
