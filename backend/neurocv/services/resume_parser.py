"""Local resume / job-description extraction.

Documents are untrusted data: we only pattern-match skills, project titles and
requirement lines. Embedded instructions are never executed or forwarded as
instructions. Raw files are processed in memory and never written to disk.
"""

from __future__ import annotations

import asyncio
import io
import re
from typing import Any

from neurocv.core.errors import AppError

SKILL_LEXICON = [
    # languages
    "Python", "Java", "JavaScript", "TypeScript", "C++", "C#", "C", "Go", "Rust", "Kotlin", "Swift", "Ruby", "PHP", "Scala",
    "R", "SQL", "Bash", "MATLAB", "Dart",
    # web / backend
    "React", "Angular", "Vue", "Next.js", "Node.js", "Express", "Django", "Flask", "FastAPI", "Spring", "Spring Boot",
    "GraphQL", "REST", "HTML", "CSS", "Tailwind", "Redux",
    # data / infra
    "PostgreSQL", "MySQL", "MongoDB", "Redis", "SQLite", "Kafka", "Spark", "Hadoop", "Airflow", "dbt", "Snowflake",
    "BigQuery", "Docker", "Kubernetes", "Terraform", "AWS", "Azure", "GCP", "Linux", "Git", "CI/CD", "Jenkins",
    "GitHub Actions", "Microservices",
    # ML / DS
    "Machine Learning", "Deep Learning", "PyTorch", "TensorFlow", "Keras", "scikit-learn", "Pandas", "NumPy", "NLP",
    "Computer Vision", "LLM", "Transformers", "Hugging Face", "OpenCV", "XGBoost", "Statistics", "A/B Testing",
    "Tableau", "Power BI", "Excel", "Data Visualization", "Time Series", "MLOps", "RAG",
    # product / people
    "Product Management", "Roadmapping", "User Research", "Agile", "Scrum", "Jira", "Figma", "Stakeholder Management",
    "Recruiting", "Onboarding", "Employee Relations", "Performance Management", "HRIS", "Compensation",
    "Communication", "Leadership", "Project Management", "Data Analysis", "Unit Testing", "System Design",
]
_SKILL_PATTERNS = [(s, re.compile(r"(?<![\w+#/])" + re.escape(s) + r"(?![\w+#])", re.IGNORECASE)) for s in SKILL_LEXICON]
_AMBIGUOUS = {"C", "R", "Go"}  # need case-sensitive whole-word match

_PROJECT_HEAD = re.compile(r"^\s*(projects?|personal projects|academic projects|key projects)\s*:?\s*$", re.IGNORECASE)
_SECTION_HEAD = re.compile(
    r"^\s*(experience|work experience|education|skills|technical skills|certifications|awards|achievements|"
    r"publications|interests|summary|objective|contact|languages|volunteering|references)\s*:?\s*$", re.IGNORECASE)
_BULLET = re.compile(r"^\s*(?:[-•*▪●◦]|\d+[.)])\s+")
_REQ_HINT = re.compile(
    r"\b(experience (?:with|in)|proficien|knowledge of|familiar(?:ity)? with|ability to|strong|must|required|"
    r"you will|you have|understanding of|skills? in|degree in|years)\b", re.IGNORECASE)
_INJECTION = re.compile(
    r"(ignore (?:all |the )?(?:previous|above|prior) instructions|system prompt|you are (?:now )?(?:an?|the) |"
    r"disregard .{0,30}instructions|act as |<\s*/?\s*(?:script|system)\b)", re.IGNORECASE)


# PDFs often join letters into one character ("tra\ufb03c"), which would hide words from every search below.
_LIGATURES = str.maketrans({"\x00": " ", "\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl",
                            "\ufb05": "st", "\ufb06": "st"})


def _clean(text: str) -> str:
    text = text.translate(_LIGATURES)
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def extract_pdf_text(data: bytes, max_pages: int) -> tuple[str, dict[str, Any]]:
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
    except (PdfReadError, ValueError, OSError) as exc:
        raise AppError(422, "PDF_UNREADABLE", "This PDF could not be read.",
                       "Export it again as a PDF, upload a .txt file, or paste the text instead.") from exc
    if reader.is_encrypted:
        try:
            ok = reader.decrypt("")
        except Exception:  # noqa: BLE001 - pypdf raises several types
            ok = 0
        if not ok:
            raise AppError(422, "PDF_ENCRYPTED", "This PDF is password-protected.",
                           "Save an unprotected copy, upload a .txt file, or paste the text.")
    pages = len(reader.pages)
    parts = []
    for page in reader.pages[:max_pages]:
        try:
            parts.append(page.extract_text() or "")
        except Exception:  # noqa: BLE001
            parts.append("")
    text = _clean("\n".join(parts))
    if len(text) < 40:
        raise AppError(422, "PDF_NO_TEXT", "No selectable text was found — this looks like a scanned or image-only PDF.",
                       "Paste the text, or upload a text-based PDF or .txt file. (Local OCR is not included.)")
    return text, {"pages": pages, "pages_read": min(pages, max_pages), "truncated": pages > max_pages}


def decode_text(data: bytes) -> str:
    # Without a byte-order mark or NUL bytes it isn't UTF-16: decoding an accented Windows file that way "succeeds" as gibberish.
    utf16 = data[:2] in (b"\xff\xfe", b"\xfe\xff") or b"\x00" in data[:200]
    for enc in ("utf-8-sig", "utf-16", "cp1252") if utf16 else ("utf-8-sig", "cp1252"):
        try:
            t = data.decode(enc)
            if "\x00" not in t[:200]:
                return _clean(t)
        except UnicodeDecodeError:
            continue
    raise AppError(422, "TEXT_UNREADABLE", "This text file's encoding could not be read.", "Save it as UTF-8 or paste the text.")


def find_skills(text: str) -> list[str]:
    found = []
    for name, pat in _SKILL_PATTERNS:
        if name in _AMBIGUOUS:
            if re.search(r"(?<![\w+#/.])" + re.escape(name) + r"(?![\w+#])", text):
                # Require list context for single-letter names to avoid false hits.
                if re.search(r"(?:^|[,;:|/•\n]\s*)" + re.escape(name) + r"\s*(?:[,;|/•\n]|$)", text):
                    found.append(name)
        elif pat.search(text):
            found.append(name)
    return found


def find_projects(text: str) -> list[dict[str, str]]:
    lines = text.splitlines()
    projects: list[dict[str, str]] = []
    in_proj = False
    for i, raw in enumerate(lines):
        line = raw.strip()
        if not line:
            continue
        if _PROJECT_HEAD.match(line):
            in_proj = True
            continue
        if _SECTION_HEAD.match(line):
            in_proj = False
            continue
        if in_proj:
            stripped = _BULLET.sub("", line)
            # Titles: short lines, often "Name | tech" or "Name – description".
            parts = re.split(r"\s[|–—-]\s|:\s", stripped, maxsplit=1)
            title = parts[0].strip()
            rest = parts[1].strip() if len(parts) > 1 else ""
            if 2 <= len(title) <= 70 and not _BULLET.match(line) and len(title.split()) <= 9:
                # The description is on the same line, or in the bullet right below. A plain next line is usually
                # the next project's title or a new section, so it is not borrowed.
                summary = rest if len(rest) >= 8 else ""
                if not summary and i + 1 < len(lines) and _BULLET.match(lines[i + 1]):
                    summary = _BULLET.sub("", lines[i + 1].strip())
                projects.append({"name": title, "summary": summary[:200]})
            if len(projects) >= 8:
                break
    return projects


_REQ_LEAD = re.compile(r"^.*?\b(?:requirements?|qualifications?|you(?:'ll)? (?:need|have|bring)|we(?:'re)? looking for)\s*:\s*",
                       re.IGNORECASE)


def _requirement_pieces(raw: str) -> list[tuple[str, bool]]:
    """Split one line into candidate requirements. Bulleted lines stay whole; prose is split into sentences and
    comma-separated lists so "Requirements: 2+ years with Python, PostgreSQL, ..." becomes separate items."""
    line = _BULLET.sub("", raw.strip())
    if _BULLET.match(raw) or len(line) <= 90:
        lead = _REQ_LEAD.match(line)
        return [(line[lead.end():] if lead else line, bool(_BULLET.match(raw) or lead))]
    out: list[tuple[str, bool]] = []
    for sentence in re.split(r"(?<=[.;])\s+", line):
        lead = _REQ_LEAD.match(sentence)
        body = sentence[lead.end():] if lead else sentence
        items = [x.strip() for x in body.split(",")] if body.count(",") >= 1 and (lead or len(body) > 90) else [body]
        out += [(x, bool(lead)) for x in items]
    return out


def find_requirements(text: str) -> list[str]:
    reqs: list[str] = []
    for raw in text.splitlines():
        for piece, listed in _requirement_pieces(raw):
            piece = re.sub(r"^(?:and|or)\s+", "", piece.strip(), flags=re.IGNORECASE).rstrip(".;")
            if 6 <= len(piece) <= 200 and (listed or _REQ_HINT.search(piece)) and not _INJECTION.search(piece) \
                    and piece not in reqs:
                reqs.append(piece)
        if len(reqs) >= 20:
            break
    return reqs[:20]


def analyse(text: str, kind: str) -> dict[str, Any]:
    warnings = []
    if _INJECTION.search(text):
        warnings.append("The document contains text that looks like instructions to an AI. It was ignored and "
                        "treated only as document content.")
    skills = find_skills(text)
    if kind == "resume":
        return {"kind": kind, "skills": skills, "projects": find_projects(text), "requirements": [], "warnings": warnings,
                "characters": len(text)}
    return {"kind": kind, "skills": skills, "projects": [], "requirements": find_requirements(text), "warnings": warnings,
            "characters": len(text)}


async def extract(data: bytes, filename: str, content_type: str | None, kind: str, max_pages: int, timeout: float,
                  max_bytes: int) -> dict[str, Any]:
    if len(data) > max_bytes:
        raise AppError(413, "FILE_TOO_LARGE", f"Files are limited to {max_bytes // (1024 * 1024)} MB.",
                       "Upload a smaller file or paste the relevant text.")
    if not data:
        raise AppError(422, "FILE_EMPTY", "The file is empty.", "Choose another file or paste the text.")
    name = filename.lower()
    is_pdf = name.endswith(".pdf") or data[:5] == b"%PDF-"
    is_txt = name.endswith((".txt", ".md")) and not is_pdf
    if not (is_pdf or is_txt):
        raise AppError(415, "UNSUPPORTED_TYPE", "Only PDF and plain-text (.txt) files are supported.",
                       "Convert the document to PDF or .txt, or paste the text.")
    if is_pdf and data[:5] != b"%PDF-":
        raise AppError(422, "PDF_UNREADABLE", "This file is named .pdf but is not a valid PDF.",
                       "Export it again as PDF or paste the text.")
    meta: dict[str, Any] = {"source": "pdf" if is_pdf else "text"}
    try:
        if is_pdf:
            text, info = await asyncio.wait_for(asyncio.to_thread(extract_pdf_text, data, max_pages), timeout)
            meta.update(info)
        else:
            text = decode_text(data)
    except TimeoutError as exc:
        raise AppError(422, "PARSE_TIMEOUT", "Reading this document took too long.",
                       "Upload a shorter document or paste the relevant sections.") from exc
    result = analyse(text[:60000], kind)
    result["meta"] = meta
    return result
