from __future__ import annotations

import itertools
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from neurocv.core.config import Settings
from neurocv.main import create_app

_counter = itertools.count(1)


def key(prefix: str = "k") -> str:
    return f"{prefix}-{next(_counter):08d}"


@pytest.fixture(autouse=True)
def no_network(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Fail any test that tries a real HTTP call; record attempted URLs."""
    attempts: list[str] = []

    async def blocked(self, request, *a, **kw):  # noqa: ANN001, ANN002, ANN003
        attempts.append(str(request.url))
        raise httpx.ConnectError("network disabled in tests", request=request)

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", blocked)
    return attempts


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(database_url=f"sqlite+aiosqlite:///{(tmp_path / 't.db').as_posix()}", data_dir=tmp_path,
                    frontend_dist=tmp_path / "nodist", voice_dir=tmp_path / "novoice", _env_file=None)


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    with TestClient(create_app(settings)) as c:
        yield c


def start(client: TestClient, **cfg) -> dict:  # noqa: ANN003
    base = {"role": "software_engineering", "seniority": "junior", "mode": "technical", "length": 3}
    base.update(cfg)
    r = client.post("/api/v1/sessions", json={"config": base, "idempotency_key": key("s")})
    assert r.status_code == 201, r.text
    return r.json()


def answer(client: TestClient, s: dict, text: str, idem: str | None = None) -> dict:
    r = client.post(f"/api/v1/sessions/{s['id']}/turns/{s['current_turn_id']}/answer",
                    json={"text": text, "idempotency_key": idem or key("a")})
    assert r.status_code == 200, r.text
    return r.json()


STRONG_TECH = ("First, the core idea is explained directly because it matters for correctness. "
               "For example, consider the trade-off between speed and memory; however the worst case depends on input. "
               "As a result we choose the simpler option unless the edge case appears.")
