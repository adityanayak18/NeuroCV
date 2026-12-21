"""The interviewer's voice. Text is spoken by a model on this computer and is never stored or logged."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator

from neurocv.api.deps import AppState, state
from neurocv.core.errors import AppError
from neurocv.services.voice import MAX_CHARS, VOICES, VoiceUnavailable
from neurocv.services.voice.visemes import SHAPES

router = APIRouter(prefix="/voice", tags=["voice"])
_MISSING = AppError(503, "VOICE_NOT_INSTALLED", "The interviewer's natural voice isn't installed.",
                    "Run scripts\\setup.ps1 once to install it. Until then your browser's own voice is used.")


class SpeechIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_CHARS)
    voice: Literal["af_heart", "af_bella", "am_michael", "am_fenrir"]

    @field_validator("text")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not (v := " ".join(v.split())):
            raise ValueError("text is empty")
        return v


@router.get("")
async def status(st: AppState = Depends(state)) -> dict:
    return {"available": st.voice.installed(), "voices": list(VOICES), "shapes": list(SHAPES), "max_chars": MAX_CHARS}


@router.post("/prepare")
async def prepare(st: AppState = Depends(state)) -> dict:
    """Loads the model ahead of the first question so it can be spoken without a delay."""
    try:
        await st.voice.warm()
    except VoiceUnavailable:
        return {"ready": False}
    return {"ready": True}


@router.post("/speech")
async def speech(body: SpeechIn, st: AppState = Depends(state)) -> dict:
    try:
        return await st.voice.speak(body.text, body.voice)
    except VoiceUnavailable as e:
        raise _MISSING from e
