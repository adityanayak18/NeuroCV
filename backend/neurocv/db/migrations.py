"""Versioned, forward-only SQLite migrations.

Each migration is an ordered list of SQL statements applied inside one
transaction and recorded in ``schema_migrations``. Never edit a released
migration: append a new one. Historical report JSON is stored verbatim with its
own schema/rubric versions so upgrades never rewrite past results.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    statements: tuple[str, ...]


MIGRATIONS: tuple[Migration, ...] = (
    Migration(
        1,
        "initial_core",
        (
            """CREATE TABLE user_profiles (
                id VARCHAR(40) PRIMARY KEY,
                display_name VARCHAR(80) NOT NULL,
                is_default BOOLEAN NOT NULL DEFAULT 0,
                context_json JSON NOT NULL DEFAULT '{}',
                settings_json JSON NOT NULL DEFAULT '{}',
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            )""",
            """CREATE TABLE interview_sessions (
                id VARCHAR(40) PRIMARY KEY,
                profile_id VARCHAR(40) NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
                idempotency_key VARCHAR(80) NOT NULL,
                title VARCHAR(160) NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'active',
                config_json JSON NOT NULL,
                question_order_json JSON NOT NULL,
                current_index INTEGER NOT NULL DEFAULT 0,
                followups_used INTEGER NOT NULL DEFAULT 0,
                rubric_version VARCHAR(20) NOT NULL,
                schema_version INTEGER NOT NULL DEFAULT 1,
                bank_version VARCHAR(20) NOT NULL,
                paused_ms INTEGER NOT NULL DEFAULT 0,
                paused_at DATETIME,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL,
                finished_at DATETIME,
                CONSTRAINT uq_session_idem UNIQUE (profile_id, idempotency_key)
            )""",
            "CREATE INDEX ix_interview_sessions_profile_id ON interview_sessions(profile_id)",
            """CREATE TABLE question_turns (
                id VARCHAR(40) PRIMARY KEY,
                session_id VARCHAR(40) NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                kind VARCHAR(12) NOT NULL,
                parent_turn_id VARCHAR(40),
                question_id VARCHAR(60) NOT NULL,
                prompt_text TEXT NOT NULL,
                question_mode VARCHAR(20) NOT NULL,
                status VARCHAR(12) NOT NULL DEFAULT 'pending',
                answer_text TEXT,
                draft_text TEXT,
                draft_revision INTEGER NOT NULL DEFAULT 0,
                hints_used INTEGER NOT NULL DEFAULT 0,
                answer_idempotency_key VARCHAR(80),
                speech_meta_json JSON,
                evaluation_json JSON,
                asked_at DATETIME,
                answered_at DATETIME,
                elapsed_ms INTEGER,
                CONSTRAINT uq_turn_slot UNIQUE (session_id, position, kind),
                CONSTRAINT uq_turn_answer_idem UNIQUE (answer_idempotency_key)
            )""",
            "CREATE INDEX ix_question_turns_session_id ON question_turns(session_id)",
            """CREATE TABLE telemetry_snapshots (
                id VARCHAR(40) PRIMARY KEY,
                session_id VARCHAR(40) NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
                turn_id VARCHAR(40) NOT NULL,
                bucket_start_ms INTEGER NOT NULL,
                bucket_ms INTEGER NOT NULL,
                metrics_json JSON NOT NULL,
                created_at DATETIME NOT NULL,
                CONSTRAINT uq_telemetry_bucket UNIQUE (session_id, turn_id, bucket_start_ms)
            )""",
            "CREATE INDEX ix_telemetry_snapshots_session_id ON telemetry_snapshots(session_id)",
            """CREATE TABLE reports (
                id VARCHAR(40) PRIMARY KEY,
                session_id VARCHAR(40) NOT NULL UNIQUE REFERENCES interview_sessions(id) ON DELETE CASCADE,
                profile_id VARCHAR(40) NOT NULL,
                status VARCHAR(16) NOT NULL,
                overall_score FLOAT,
                rubric_version VARCHAR(20) NOT NULL,
                schema_version INTEGER NOT NULL,
                report_json JSON NOT NULL,
                idempotency_key VARCHAR(80) NOT NULL,
                created_at DATETIME NOT NULL
            )""",
            "CREATE INDEX ix_reports_profile_id ON reports(profile_id)",
            """CREATE TABLE coach_threads (
                id VARCHAR(40) PRIMARY KEY,
                profile_id VARCHAR(40) NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
                title VARCHAR(160) NOT NULL,
                session_ids_json JSON NOT NULL DEFAULT '[]',
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            )""",
            "CREATE INDEX ix_coach_threads_profile_id ON coach_threads(profile_id)",
            """CREATE TABLE coach_messages (
                id VARCHAR(40) PRIMARY KEY,
                thread_id VARCHAR(40) NOT NULL REFERENCES coach_threads(id) ON DELETE CASCADE,
                role VARCHAR(12) NOT NULL,
                content TEXT NOT NULL,
                payload_json JSON NOT NULL DEFAULT '{}',
                source VARCHAR(20) NOT NULL DEFAULT 'local',
                idempotency_key VARCHAR(80),
                created_at DATETIME NOT NULL,
                CONSTRAINT uq_coach_msg_idem UNIQUE (thread_id, idempotency_key)
            )""",
            "CREATE INDEX ix_coach_messages_thread_id ON coach_messages(thread_id)",
            """CREATE TABLE analytics_events (
                id VARCHAR(40) PRIMARY KEY,
                profile_id VARCHAR(40) NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
                name VARCHAR(60) NOT NULL,
                props_json JSON NOT NULL DEFAULT '{}',
                created_at DATETIME NOT NULL
            )""",
            "CREATE INDEX ix_analytics_events_profile_id ON analytics_events(profile_id)",
        ),
    ),
    Migration(
        2,
        "provider_cache_usage_enrichment",
        (
            "ALTER TABLE reports ADD COLUMN enrichment_json JSON",
            """CREATE TABLE cache_entries (
                key VARCHAR(64) PRIMARY KEY,
                scope VARCHAR(60) NOT NULL,
                task VARCHAR(40) NOT NULL,
                value_json JSON NOT NULL,
                created_at DATETIME NOT NULL,
                expires_at DATETIME NOT NULL,
                hits INTEGER NOT NULL DEFAULT 0
            )""",
            "CREATE INDEX ix_cache_entries_scope ON cache_entries(scope)",
            """CREATE TABLE usage_counters (
                provider VARCHAR(30) NOT NULL,
                window_kind VARCHAR(10) NOT NULL,
                window_start VARCHAR(20) NOT NULL,
                count INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (provider, window_kind, window_start)
            )""",
        ),
    ),
)

HEAD = MIGRATIONS[-1].version


async def current_version(engine: AsyncEngine) -> int:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS schema_migrations ("
                "version INTEGER PRIMARY KEY, name VARCHAR(80) NOT NULL, applied_at DATETIME NOT NULL)"
            )
        )
        row = (await conn.execute(text("SELECT MAX(version) FROM schema_migrations"))).scalar()
        return int(row or 0)


async def migrate(engine: AsyncEngine, target: int | None = None) -> list[int]:
    """Apply pending migrations up to ``target`` (default: head). Returns applied versions."""
    target = HEAD if target is None else target
    applied: list[int] = []
    start = await current_version(engine)
    for m in MIGRATIONS:
        if m.version <= start or m.version > target:
            continue
        async with engine.begin() as conn:
            for stmt in m.statements:
                await conn.execute(text(stmt))
            await conn.execute(
                text("INSERT INTO schema_migrations (version, name, applied_at) VALUES (:v, :n, datetime('now'))"),
                {"v": m.version, "n": m.name},
            )
        applied.append(m.version)
    return applied
