from __future__ import annotations

from typing import Any


class AppError(Exception):
    """A user-facing error with a stable code and a recovery action."""

    def __init__(self, status: int, code: str, message: str, recovery: str, details: list[dict[str, Any]] | None = None,
                 extra: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.recovery = recovery
        self.details = details or []
        self.extra = extra or {}

    def body(self) -> dict[str, Any]:
        b: dict[str, Any] = {"code": self.code, "message": self.message, "recovery": self.recovery, "details": self.details}
        b.update(self.extra)
        return {"error": b}


def not_found(what: str) -> AppError:
    return AppError(404, "NOT_FOUND", f"{what} was not found.", "Return to History and choose another item.")
