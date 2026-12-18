"""Small LLMProvider boundary with optional local Ollama and cloud Gemini adapters.

Neither adapter is used unless explicitly enabled. Providers only return text that
the router validates against a schema; model output can never call tools or run code.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from neurocv.core.config import Settings


class ProviderError(Exception):
    def __init__(self, kind: str, message: str, retry_after: float | None = None) -> None:
        super().__init__(message)
        self.kind = kind  # timeout | rate_limited | unavailable | auth | invalid_output | budget | config
        self.retry_after = retry_after

    @property
    def temporary(self) -> bool:
        return self.kind in ("timeout", "rate_limited", "unavailable")


class LLMProvider(Protocol):
    name: str
    model: str
    is_local: bool

    async def available(self) -> tuple[bool, str]: ...

    async def generate_json(self, system: str, user: str, schema: dict[str, Any], timeout: float) -> str: ...


def _retry_after(headers: Any) -> float | None:
    v = headers.get("retry-after") if headers else None
    try:
        return float(v) if v is not None else None
    except ValueError:
        return None


@dataclass
class OllamaProvider:
    base_url: str
    model: str
    timeout: float
    name: str = "ollama"
    is_local: bool = True

    async def available(self) -> tuple[bool, str]:
        if not self.model:
            return False, "No Ollama model configured (NEUROCV_OLLAMA_MODEL)."
        try:
            async with httpx.AsyncClient(timeout=2.0) as c:
                r = await c.get(f"{self.base_url}/api/tags")
                r.raise_for_status()
                names = {m.get("name", "") for m in r.json().get("models", [])}
        except (httpx.HTTPError, ValueError):
            return False, "Ollama is not running on this computer."
        if self.model not in names and f"{self.model}:latest" not in names:
            return False, f"Model '{self.model}' is not installed in Ollama (it is never downloaded automatically)."
        return True, "ready"

    async def generate_json(self, system: str, user: str, schema: dict[str, Any], timeout: float) -> str:
        body = {"model": self.model, "stream": False, "format": schema, "options": {"temperature": 0.2},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
        try:
            async with httpx.AsyncClient(timeout=timeout) as c:
                r = await c.post(f"{self.base_url}/api/chat", json=body)
        except httpx.TimeoutException as e:
            raise ProviderError("timeout", "Ollama timed out") from e
        except httpx.HTTPError as e:
            raise ProviderError("unavailable", "Ollama unreachable") from e
        if r.status_code in (429, 503):
            raise ProviderError("rate_limited" if r.status_code == 429 else "unavailable", f"Ollama {r.status_code}",
                                _retry_after(r.headers))
        if r.status_code >= 400:
            raise ProviderError("unavailable", f"Ollama error {r.status_code}")
        try:
            return r.json()["message"]["content"]
        except (KeyError, ValueError) as e:
            raise ProviderError("invalid_output", "Unexpected Ollama response") from e


@dataclass
class GeminiProvider:
    api_key: str
    model: str
    timeout: float
    name: str = "gemini"
    is_local: bool = False

    async def available(self) -> tuple[bool, str]:
        if not self.api_key or not self.model:
            return False, "Gemini key or model is not configured."
        try:
            import google.genai  # noqa: F401
        except ImportError:
            return False, "The optional google-genai package is not installed."
        return True, "configured (availability is confirmed only by a real call)"

    async def generate_json(self, system: str, user: str, schema: dict[str, Any], timeout: float) -> str:
        from google import genai
        from google.genai import errors as genai_errors
        from google.genai import types

        client = genai.Client(api_key=self.api_key)
        cfg = types.GenerateContentConfig(system_instruction=system, response_mime_type="application/json",
                                          response_json_schema=schema, temperature=0.2)
        import asyncio

        try:
            resp = await asyncio.wait_for(client.aio.models.generate_content(model=self.model, contents=user, config=cfg), timeout)
        except TimeoutError as e:
            raise ProviderError("timeout", "Gemini timed out") from e
        except genai_errors.APIError as e:
            code = getattr(e, "code", 0) or 0
            if code in (401, 403):
                raise ProviderError("auth", "Gemini rejected the API key or permissions") from e
            if code == 429:
                raise ProviderError("rate_limited", "Gemini quota or rate limit reached") from e
            if code in (500, 503, 504):
                raise ProviderError("unavailable", f"Gemini unavailable ({code})") from e
            raise ProviderError("unavailable", f"Gemini error {code}") from e
        except Exception as e:  # noqa: BLE001 - network stack errors vary
            raise ProviderError("unavailable", "Gemini request failed") from e
        text = getattr(resp, "text", None)
        if not text:
            raise ProviderError("invalid_output", "Empty Gemini response")
        return text


def build_providers(settings: Settings, processing_mode: str) -> list[LLMProvider]:
    """Ordered fallback chain. 'local' mode returns an empty chain: zero network calls."""
    chain: list[LLMProvider] = []
    if processing_mode == "cloud" and settings.gemini_configured:
        key = settings.gemini_api_key.get_secret_value() if settings.gemini_api_key else ""
        chain.append(GeminiProvider(key, settings.gemini_primary_model, settings.gemini_timeout_seconds))
        if settings.gemini_light_model and settings.gemini_light_model != settings.gemini_primary_model:
            chain.append(GeminiProvider(key, settings.gemini_light_model, settings.gemini_timeout_seconds, name="gemini-light"))
    if processing_mode in ("local_llm", "cloud") and settings.ollama_enabled and settings.ollama_model:
        chain.append(OllamaProvider(settings.ollama_base_url, settings.ollama_model, settings.ollama_timeout_seconds))
    return chain
