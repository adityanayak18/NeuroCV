from __future__ import annotations

import re
from collections.abc import AsyncIterator
from dataclasses import dataclass

from fastapi import Depends, Header, Request
from sqlalchemy.ext.asyncio import AsyncSession

from neurocv.core.config import Settings
from neurocv.core.errors import AppError, not_found
from neurocv.db import repository as repo
from neurocv.db.database import Database
from neurocv.db.models import InterviewSession
from neurocv.services.cache import Cache
from neurocv.services.llm_router import Router
from neurocv.services.voice import VoiceEngine


@dataclass
class AppState:
    settings: Settings
    db: Database
    cache: Cache
    router: Router
    voice: VoiceEngine


def state(request: Request) -> AppState:
    return request.app.state.neurocv


async def db_session(st: AppState = Depends(state)) -> AsyncIterator[AsyncSession]:
    async with st.db.sessionmaker() as s:
        yield s


_PID = re.compile(r"^prof_[a-z0-9]{1,30}$")


async def profile_id(x_profile_id: str | None = Header(default=None), db: AsyncSession = Depends(db_session)) -> str:
    pid = x_profile_id or repo.DEFAULT_PROFILE_ID
    if not _PID.match(pid):
        raise AppError(400, "BAD_PROFILE", "Invalid profile id.", "Reload the app to reset the active profile.")
    await repo.get_profile(db, pid)
    return pid


async def owned_session(session_id: str, pid: str = Depends(profile_id),
                        db: AsyncSession = Depends(db_session)) -> InterviewSession:
    s = await repo.get_session(db, pid, session_id)
    if s is None:
        raise not_found("Interview")
    return s
