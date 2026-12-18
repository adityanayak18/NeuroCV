# PROJECT_STATUS

Hand-over document for the next developer or AI agent. The authoritative product spec is `NeuroCV-Master-Prompt.md`. Read that first, then this file.

_Last updated: 2026-12-14_

## Summary

All six milestones from the master prompt are implemented. The app runs end to end locally with zero cloud calls. Every automated check passes (see Verification).

Nothing has been committed. The repository is `git init`'d with no commits, and nothing has been pushed, published or deployed. The owner decides when to commit.

## How to run

```powershell
.\scripts\setup.ps1
.\scripts\start.ps1
```

`start.ps1` serves <http://127.0.0.1:8000>. For development use `.\scripts\dev.ps1`; for every check use `.\scripts\check.ps1`. See README.md.

## Milestones

| # | Scope | Status |
|---|---|---|
| 1 | Junior SWE 3-question end-to-end flow (setup → answer → review), persistence, restart recovery | Done. Covered by pytest (`test_milestone1_junior_swe_end_to_end`) and the Playwright journey |
| 2 | All roles / modes / lengths / seniority / difficulty, follow-ups (≤1 per question, ≤2 per session), hints, resume/JD extraction with confirmation, scoring fixtures | Done. 108 original questions; bank coverage tested for every combination |
| 3 | Providers (Ollama, Gemini), router (budgets default 0, Retry-After, backoff + jitter, breaker, deadline, concurrency, one repair, coalescing), cache (memory + SQLite, owner scope), consent and redaction | Done. Tested with fake providers; **no real provider call was made** (no Ollama installed, no key) |
| 4 | 3D studio (R3F shader presence, 2D fallback, context-loss handling, adaptive quality, measured FPS), speech in/out with locality gating, on-device face framing via MediaPipe in a worker | Done. Vision verified end to end with a synthetic camera in Edge; speech verified only at code level (see gaps) |
| 5 | Coach (explain, STAR rewrite, restructure, micro-drills, study plan, grounded Q&A with citations), history / progress / compare, Markdown / JSON / print exports, deletion cascades, capability policy (`core/tiers.py`), ANDROID_ROADMAP.md | Done |
| 6 | Full regression and design review at 360 / 768 / 1440 px | Done. Fixes listed below |

## Architecture (where to look)

- **Backend (`backend/neurocv`).** One FastAPI process.
  - `main.py`: app factory, security middleware (Host, Origin, CSP `connect-src 'self'`), SPA serving.
  - `db/migrations.py`: raw-SQL versioned migrations, HEAD = v2.
  - `services/`:
    - `scoring.py`: rubric r1.2, deterministic.
    - `interview_engine.py`: question selection, follow-ups, idempotent answer/skip, drafts, pause, active-time accounting.
    - `reports.py`, `coach_chatbot.py`.
    - `llm_router.py` + `providers.py` + `cache.py`.
    - `resume_parser.py`.
    - `bank/`: question bank, version 2026.12.1.
- **Frontend (`frontend/src`).**
  - `lib/api.ts`: the single API client.
  - `features/*`: pages.
  - `studio/`: the presence (sceneBus is a mutable store, so no React re-render per frame).
  - `adapters/`: speech, mic level, vision worker + pure aggregation.
  - `lib/networkGuard.ts`: blocks cross-origin requests in the page and the worker.
- **Data.** `%LOCALAPPDATA%\NeuroCV\neurocv.db` (overridable with `NEUROCV_DATA_DIR`). Browser local storage holds prefs, the draft backup and pending idempotency keys.

## Key decisions and invariants (keep these)

- **Scores are deterministic local rules.** Optional models may only add validated coaching text: quotes must be substrings of the answer, unsupported numbers are rejected, and invalid output falls back to local feedback.
- **Presence metrics never affect the score.** Missing camera or mic never lowers it. Presence summaries are stored only with consent and below 40 % usable coverage they are suppressed. No emotion, confidence or personality inference.
- **Never persist or send raw audio, frames or landmarks.** Only per-bucket ratios leave the vision adapter.
- **Cloud is off by default.** It needs a key, non-zero budgets and explicit consent per category. Revoking consent returns to local mode immediately. Strict local mode (default on) blocks browser cloud speech recognition and non-local TTS voices.
- **Idempotency keys** apply to session create, answer, skip, finish and coach messages. Draft revisions reject stale writes. A stale tab gets `409 STALE_TURN` and reloads.
- **Session duration is active time**: the sum of finished turns' on-screen time, each capped at 20 min and bounded by the server's asked→answered interval. The timeline uses the same axis. Wall-clock time since creation is never used, so tabs left open for days don't inflate it.
- **No runtime CDN.** Fonts, icons, WASM and the model are local. FastAPI's Swagger page is disabled because it loads from a CDN.
- **MediaPipe telemetry is blocked.** `@mediapipe/tasks-vision` 1.3.0 contains a usage logger that POSTs to `https://odml.pa.googleapis.com/v1/log` every 60 s and on close. It is blocked by the CSP header and by `installNetworkGuard()` in both the page and the worker. `e2e/privacy.spec.ts` confirms the attempt is blocked and zero requests leave 127.0.0.1. Re-check this whenever MediaPipe is upgraded.

## Verification (latest run, 2026-12-14, `scripts\check.ps1`)

| Check | Result |
|---|---|
| Backend tests — `pytest` | **355 passed**: scoring fixtures, bank coverage, sessions, idempotency, documents, migrations, providers/router, coach, deletion, CSP, active time |
| Backend lint — `ruff check` | clean |
| Frontend lint — `eslint .` | clean |
| Frontend unit tests — `vitest run` | **36 passed** in 9 files: aggregation, Markdown safety, API errors, prefs, draft recovery and idempotent retry, coach retry, network guard, dictation gating and on-device speech download (2026-12-18) |
| Type-check (`tsc` app + node configs) and `vite build` | pass |
| E2E — `playwright test` (installed Edge) | **6 passed, 2 skipped by design** (the full journey and the camera/privacy test run on the desktop project only) |

The E2E coverage is:

- **Full journey:** setup → answer → refresh (draft kept) → submit → skip → finish → report → Markdown and JSON download → delete (UI and API confirm gone).
- **Overflow check:** five screens at 1440 and 360 px have no horizontal overflow.
- **Error recovery:** a network failure on submit keeps the typed text and the retry succeeds.
- **Privacy:** the synthetic-camera face pipeline runs on-device, MediaPipe's telemetry attempt is blocked, and zero off-device requests are made.

The journey passed three consecutive runs during development.

Manual visual review in the in-app browser at 360 × 780, 768 × 1024 and ~800 px desktop widths. Playwright also checks 1440 × 900 and 360 × 780 for horizontal overflow. Fixes made during the review:

- Grid children could overflow narrow screens: added a global `.grid > * { min-width: 0 }` rule.
- Two-column content moved from the `md` to the `lg` breakpoint, because the tablet sidebar left them cramped.
- Radar labels were clipped: widened the viewBox.
- Raw `*why*` emphasis in feedback text.
- Missing table-header spacing.
- "All questions answered" was shown even when questions had been skipped.
- The interviewer stage was blank while shaders compiled: the 2D orb now stays until the 3D scene presents frames.
- The timer showed days for a reopened session: switched to active time.
- Improvement advice cited concepts from skipped questions.

## Known gaps / not verified

1. **Real model providers are untested against live services.** No Ollama install and no Gemini key exist on this machine. Router, validation, consent and budgets are covered with fake providers only. The Gemini model names must be set by the owner after checking current docs.
2. **Speech has not been exercised with a real microphone or voice in an automated test.** This covers dictation, TTS and the mic-level meter. The code paths compile and the gating logic is unit-level only. Locality detection relies on `SpeechRecognition.available({ processLocally: true })`, which is only present in recent Chromium. Elsewhere, recognition is treated as cloud and gated. When the browser reports the on-device pack as `downloadable` and exposes `SpeechRecognition.install()` (Chrome 139+), the Dictate notice and Device check offer **Download on-device speech** (`features/interview/DictationNotice.tsx`). Otherwise the notice explains the block and links to `/settings#s-privacy`, which offers a way back to the interview. The real Chrome download has not been exercised; only a mocked `install()` is tested.
3. **The face pipeline is verified with Chromium's synthetic camera (no face) only.** It has not been tried with a real face or webcam on the RTX 2050 machine. Calibration and the face-present ratios have unit tests (`aggregate.test.ts`).
4. **FPS on the target RTX 2050 laptop has not been measured.** The in-app browser rendered the 3D scene smoothly by eye. Settings → Diagnostics shows the real measured FPS when the interview room has been opened in the same visit.
5. **No service worker.** Offline use works because everything is served by the local backend, but the app isn't installable as a standalone PWA without the server running. A manifest and icons exist.
6. **Print / Save as PDF** uses print CSS (`details` are force-opened before printing) and has not been inspected visually.
7. **Profiles are local separators, not accounts.** There is no authentication by design (single-user local app).
8. **The repository has no commits.** `desktop.ini` (OneDrive) is git-ignored.

## Suggested next steps

- Try a real session with a microphone and webcam, then check Settings → Diagnostics for the measured FPS.
- If wanted, configure Ollama with a small model and run an "Enhance with optional model" review and a coach question.
- Decide on the Android engine strategy (ANDROID_ROADMAP.md recommends porting the engine to TypeScript with parity fixtures).
- Make a first commit once reviewed.
