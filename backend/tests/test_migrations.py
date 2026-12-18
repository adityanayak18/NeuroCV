import asyncio
import json
from pathlib import Path

from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import create_async_engine

from neurocv.db.migrations import HEAD, current_version, migrate
from neurocv.db.models import Base


def test_upgrade_existing_v1_database_preserves_reports(tmp_path: Path) -> None:
    url = f"sqlite+aiosqlite:///{(tmp_path / 'old.db').as_posix()}"

    async def run() -> None:
        eng = create_async_engine(url)
        assert await migrate(eng, target=1) == [1]
        report = {"schema_version": 1, "summary": {"overall": 72.5}}
        async with eng.begin() as c:
            await c.execute(text("INSERT INTO user_profiles VALUES ('prof_default','Me',1,'{}','{}',datetime('now'),datetime('now'))"))
            await c.execute(text(
                "INSERT INTO interview_sessions (id, profile_id, idempotency_key, title, status, config_json, question_order_json, "
                "rubric_version, bank_version, created_at, updated_at) VALUES ('ses_old','prof_default','k-1','Old','completed',"
                "'{}','[]','r1.0','2025.1',datetime('now'),datetime('now'))"))
            await c.execute(text(
                "INSERT INTO reports (id, session_id, profile_id, status, overall_score, rubric_version, schema_version, "
                "report_json, idempotency_key, created_at) VALUES ('rep_old','ses_old','prof_default','complete',72.5,'r1.0',1,"
                ":r,'f-1',datetime('now'))"), {"r": json.dumps(report)})
        assert await migrate(eng) == [2]
        assert await current_version(eng) == HEAD
        assert await migrate(eng) == []  # idempotent
        async with eng.connect() as c:
            row = (await c.execute(text("SELECT report_json, rubric_version, enrichment_json FROM reports"))).one()
            assert json.loads(row[0]) == report and row[1] == "r1.0" and row[2] is None

            def cols(sync_conn):  # noqa: ANN001, ANN202
                insp = inspect(sync_conn)
                return {t: {c["name"] for c in insp.get_columns(t)} for t in insp.get_table_names()}
            db_cols = await c.run_sync(cols)
        for table in Base.metadata.sorted_tables:
            assert {c.name for c in table.columns} == db_cols[table.name], table.name
        await eng.dispose()

    asyncio.run(run())
