"""Centralised capability policy.

The personal local build runs as FREE with every current local feature on.
PRO / ENTERPRISE are defined boundaries only: nothing here sells, gates or
checks payments. When a hosted product exists, entitlements must be verified
server-side (signed licence or billing webhook -> tenant record), never from a
client-supplied tier, and this module becomes the single lookup point.
"""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel


class Tier(StrEnum):
    FREE = "FREE"
    PRO = "PRO"
    ENTERPRISE = "ENTERPRISE"


class Capability(StrEnum):
    LOCAL_INTERVIEW = "local_interview"
    LOCAL_SCORING = "local_scoring"
    RESUME_JD = "resume_jd"
    VOICE = "voice"
    VISION = "vision"
    STUDIO_3D = "studio_3d"
    LOCAL_COACH = "local_coach"
    HISTORY = "history"
    EXPORTS = "exports"
    OPTIONAL_LOCAL_LLM = "optional_local_llm"
    OPTIONAL_CLOUD_LLM = "optional_cloud_llm"
    # Future boundaries — intentionally disabled in every tier of this build.
    BRANDED_EXPORTS = "branded_exports"
    ORG_ANALYTICS = "org_analytics"
    SSO_OAUTH = "sso_oauth"
    HOSTED_DATABASE = "hosted_database"
    BILLING = "billing"


_LOCAL = {
    Capability.LOCAL_INTERVIEW,
    Capability.LOCAL_SCORING,
    Capability.RESUME_JD,
    Capability.VOICE,
    Capability.VISION,
    Capability.STUDIO_3D,
    Capability.LOCAL_COACH,
    Capability.HISTORY,
    Capability.EXPORTS,
    Capability.OPTIONAL_LOCAL_LLM,
    Capability.OPTIONAL_CLOUD_LLM,
}

POLICY: dict[Tier, frozenset[Capability]] = {
    Tier.FREE: frozenset(_LOCAL),
    # Hosted tiers are not implemented. They inherit FREE so no current feature
    # is ever moved behind a paywall by accident.
    Tier.PRO: frozenset(_LOCAL),
    Tier.ENTERPRISE: frozenset(_LOCAL),
}

BUILD_TIER = Tier.FREE
BUILD_SCOPE = "personal-local"


class CapabilityReport(BaseModel):
    tier: Tier
    build_scope: str
    enabled: list[str]
    future_boundaries: list[str]


def is_enabled(cap: Capability, tier: Tier = BUILD_TIER) -> bool:
    return cap in POLICY[tier]


def report(tier: Tier = BUILD_TIER) -> CapabilityReport:
    enabled = sorted(c.value for c in POLICY[tier])
    future = sorted(c.value for c in Capability if c not in POLICY[tier])
    return CapabilityReport(tier=tier, build_scope=BUILD_SCOPE, enabled=enabled, future_boundaries=future)
