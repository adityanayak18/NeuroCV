"""The browser engine (frontend/src/engine) works from files exported by this one. They must not fall behind."""

import importlib.util
from pathlib import Path

TOOL = Path(__file__).resolve().parents[1] / "tools" / "export_engine.py"


def test_exported_rules_questions_and_reference_results_are_current() -> None:
    spec = importlib.util.spec_from_file_location("export_engine", TOOL)
    assert spec and spec.loader
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    stale = [p.name for p, v in tool.committed().items() if not p.exists() or p.read_text(encoding="utf-8") != tool.text_of(v)]
    assert not stale, "Run: python tools/export_engine.py, then `npm test` in frontend"
