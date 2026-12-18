"""Bounded two-level cache (in-memory LRU + SQLite) with expiry, scopes and stats.

Keys hash a canonical JSON of every input that can change an output: task, context,
role, level, difficulty, locale, provider/model, prompt/schema/rubric versions.
A hash is not encryption: private (owner-scoped) entries are stored in the same local
database and are deleted with the owner's data. Personalised caching is off by default.
"""

from __future__ import annotations

import hashlib
import json
from collections import OrderedDict
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from neurocv.db.models import CacheEntry, utcnow

PROMPT_VERSION = "p1"


def cache_key(task: str, parts: dict[str, Any]) -> str:
    canonical = json.dumps({"task": task, "prompt_version": PROMPT_VERSION, **parts}, sort_keys=True, separators=(",", ":"),
                           ensure_ascii=False)
    return hashlib.sha256(canonical.encode()).hexdigest()


class Cache:
    def __init__(self, sessionmaker: async_sessionmaker, ttl_seconds: int, memory_entries: int, db_entries: int) -> None:
        self.sm = sessionmaker
        self.ttl = timedelta(seconds=ttl_seconds)
        self.mem_max = memory_entries
        self.db_max = db_entries
        self.mem: OrderedDict[tuple[str, str], tuple[Any, Any]] = OrderedDict()
        self.stats = {"hits": 0, "misses": 0, "writes": 0}

    async def get(self, key: str, scope: str) -> Any | None:
        now = utcnow()
        mk = (scope, key)
        if mk in self.mem:
            exp, val = self.mem[mk]
            if exp > now:
                self.mem.move_to_end(mk)
                self.stats["hits"] += 1
                return val
            del self.mem[mk]
        async with self.sm() as db:
            row = await db.get(CacheEntry, key)
            if row and row.scope == scope and row.expires_at > now:
                row.hits += 1
                await db.commit()
                self._remember(mk, row.expires_at, row.value_json)
                self.stats["hits"] += 1
                return row.value_json
            if row and row.expires_at <= now:
                await db.delete(row)
                await db.commit()
        self.stats["misses"] += 1
        return None

    def _remember(self, mk: tuple[str, str], exp: Any, val: Any) -> None:
        if self.mem_max <= 0:
            return
        self.mem[mk] = (exp, val)
        self.mem.move_to_end(mk)
        while len(self.mem) > self.mem_max:
            self.mem.popitem(last=False)

    async def set(self, key: str, scope: str, task: str, value: Any) -> None:
        exp = utcnow() + self.ttl
        self._remember((scope, key), exp, value)
        self.stats["writes"] += 1
        if self.db_max <= 0:
            return
        async with self.sm() as db:
            row = await db.get(CacheEntry, key)
            if row:
                row.scope, row.task, row.value_json, row.expires_at = scope, task, value, exp
            else:
                db.add(CacheEntry(key=key, scope=scope, task=task, value_json=value, expires_at=exp))
            await db.flush()
            count = (await db.execute(select(func.count()).select_from(CacheEntry))).scalar_one()
            if count > self.db_max:
                oldest = (await db.execute(select(CacheEntry.key).order_by(CacheEntry.created_at).limit(count - self.db_max))).scalars().all()
                await db.execute(delete(CacheEntry).where(CacheEntry.key.in_(oldest)))
            await db.commit()

    async def invalidate(self, scope: str | None = None, task: str | None = None) -> int:
        self.mem = OrderedDict((k, v) for k, v in self.mem.items() if not (
            (scope is None or k[0] == scope) and task is None))
        async with self.sm() as db:
            stmt = delete(CacheEntry)
            if scope is not None:
                stmt = stmt.where(CacheEntry.scope == scope)
            if task is not None:
                stmt = stmt.where(CacheEntry.task == task)
            n = (await db.execute(stmt)).rowcount
            await db.execute(delete(CacheEntry).where(CacheEntry.expires_at <= utcnow()))
            await db.commit()
        return n or 0

    def forget_memory_scope(self, scope: str) -> None:
        self.mem = OrderedDict((k, v) for k, v in self.mem.items() if k[0] != scope)

    def snapshot(self) -> dict[str, Any]:
        total = self.stats["hits"] + self.stats["misses"]
        return {**self.stats, "memory_entries": len(self.mem), "hit_ratio": round(self.stats["hits"] / total, 2) if total else None}
