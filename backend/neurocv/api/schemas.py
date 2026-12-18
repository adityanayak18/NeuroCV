"""Public /api/v1 request/response contracts (also consumed by future mobile clients)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

RoleKey = Literal["software_engineering", "ai_ml", "data_science", "product", "behavioral_hr", "custom"]
Seniority = Literal["intern", "junior", "mid", "senior"]
ModeKey = Literal["technical", "behavioral", "design", "mixed"]
Difficulty = Literal["easy", "standard", "hard"]
Practice = Literal["guided", "simulation"]
IdemKey = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_\-:.]+$")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SessionConfig(Strict):
    role: RoleKey
    custom_role_title: str | None = Field(default=None, max_length=60)
    seniority: Seniority = "junior"
    mode: ModeKey = "technical"
    difficulty: Difficulty = "standard"
    length: Literal[3, 5, 8] = 3
    practice: Practice = "guided"
    use_context: bool = False
    followups: bool = True
    show_timer: bool = True

    @model_validator(mode="after")
    def _custom(self) -> SessionConfig:
        if self.role == "custom" and not (self.custom_role_title or "").strip():
            raise ValueError("custom_role_title is required for a custom role")
        if self.role != "custom":
            self.custom_role_title = None
        return self


class CreateSession(Strict):
    config: SessionConfig
    idempotency_key: str = IdemKey


class SpeechMeta(Strict):
    source: Literal["typed", "speech", "mixed"] = "typed"
    speech_ms: int | None = Field(default=None, ge=0, le=3_600_000)
    spoken_words: int | None = Field(default=None, ge=0, le=20000)


class SubmitAnswer(Strict):
    text: str = Field(max_length=50000)
    idempotency_key: str = IdemKey
    speech: SpeechMeta | None = None
    elapsed_ms: int | None = Field(default=None, ge=0, le=86_400_000)


class SkipTurn(Strict):
    idempotency_key: str = IdemKey


class SaveDraft(Strict):
    text: str = Field(max_length=50000)
    revision: int = Field(ge=1)


class FinishSession(Strict):
    idempotency_key: str = IdemKey


class TelemetryMetrics(Strict):
    samples: int = Field(ge=0, le=100000)
    valid_samples: int = Field(ge=0, le=100000)
    face_present_ratio: float | None = Field(default=None, ge=0, le=1)
    centered_ratio: float | None = Field(default=None, ge=0, le=1)
    lighting_ok_ratio: float | None = Field(default=None, ge=0, le=1)
    facing_camera_ratio: float | None = Field(default=None, ge=0, le=1)
    movement_level: float | None = Field(default=None, ge=0, le=1)
    mic_active_ratio: float | None = Field(default=None, ge=0, le=1)

    @model_validator(mode="after")
    def _valid(self) -> TelemetryMetrics:
        if self.valid_samples > self.samples:
            raise ValueError("valid_samples cannot exceed samples")
        return self


class TelemetryBucket(Strict):
    start_ms: int = Field(ge=0, le=86_400_000)
    duration_ms: int = Field(ge=500, le=120_000)
    metrics: TelemetryMetrics


class TelemetryUpload(Strict):
    turn_id: str = Field(max_length=40)
    buckets: list[TelemetryBucket] = Field(max_length=200)


class Project(Strict):
    name: str = Field(min_length=1, max_length=80)
    summary: str = Field(default="", max_length=300)


class ProfileContext(Strict):
    target_role: str = Field(default="", max_length=80)
    skills: list[str] = Field(default_factory=list, max_length=40)
    projects: list[Project] = Field(default_factory=list, max_length=12)
    jd_requirements: list[str] = Field(default_factory=list, max_length=30)
    confirmed: bool = False

    @field_validator("skills", "jd_requirements")
    @classmethod
    def _items(cls, v: list[str]) -> list[str]:
        out, seen = [], set()
        for s in v:
            s = " ".join(s.split())[:80]
            if s and s.lower() not in seen:
                seen.add(s.lower())
                out.append(s)
        return out


class CloudConsent(Strict):
    granted: bool = False
    categories: list[Literal["answer_text", "question_text", "feedback_summary", "confirmed_context"]] = Field(
        default_factory=list
    )
    granted_at: str | None = None


class ServerSettings(Strict):
    processing_mode: Literal["local", "local_llm", "cloud"] = "local"
    cloud_consent: CloudConsent = Field(default_factory=CloudConsent)
    personalised_cache: bool = False
    presence_metrics_consent: bool = False


class CoachMessageIn(Strict):
    text: str = Field(default="", max_length=4000)
    action: Literal["ask", "star_rewrite", "restructure", "micro_drill", "study_plan", "explain"] = "ask"
    session_ids: list[str] = Field(default_factory=list, max_length=10)
    turn_ref: str | None = Field(default=None, max_length=40)
    idempotency_key: str = IdemKey


class CoachThreadIn(Strict):
    title: str = Field(default="Coaching", max_length=120)
    session_ids: list[str] = Field(default_factory=list, max_length=10)


class ProfileIn(Strict):
    display_name: str = Field(min_length=1, max_length=60)


class ErrorBody(BaseModel):
    code: str
    message: str
    recovery: str
    details: list[dict[str, Any]] = Field(default_factory=list)
