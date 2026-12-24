# NeuroCV

Local-first AI mock interviews and career coaching. Practise realistic interviews for software, AI/ML, data, product, HR or your own role. Get a transparent, evidence-based review and turn it into a next practice step. Everything runs on your computer and costs nothing.

- **Private by default.** Answers, reports and history live in a SQLite file under `%LOCALAPPDATA%\NeuroCV`. The browser may only talk to the local server (enforced with a Content-Security-Policy and a same-origin guard). Raw audio, camera frames and face landmarks are never stored or sent.
- **Works offline** after the one-time setup. Fonts, icons, the interviewers and their voices, MediaPipe WASM and the face model are all stored locally.
- **Honest scoring.** Every 0–100 number is a *practice estimate* from a published rubric (0–4 per dimension, fixed weights) with a quoted excerpt from your own answer as evidence. Camera and microphone never affect scores, and nothing infers emotion, confidence or personality.
- **Optional models.** Feedback works fully without any model. You can add a local model (Ollama) or your own Gemini API key; cloud use needs explicit consent, has per-category controls, redacts personal details, and has a request budget of zero by default.

## Quick start (Windows, PowerShell)

Prerequisites: **Python 3.11–3.13** (3.12 recommended) and **Node.js 20+** (LTS). Both are free; no account, card or cloud service is needed.

```powershell
cd C:\path\to\NeuroCV
.\scripts\setup.ps1
```

```powershell
.\scripts\start.ps1
```

`setup.ps1` creates `backend\.venv`, installs dependencies, copies the MediaPipe runtime, downloads the face model (3.6 MB), the dictation model (31 MB) and the interviewer's voice (100 MB) once (checksum-verified), builds the web app and creates `backend\.env` from safe defaults. `start.ps1` runs one local process on <http://127.0.0.1:8000> and opens your browser.

If PowerShell blocks scripts, allow them for this window only:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

Other options:

```powershell
.\scripts\start.ps1 -Port 8010 -NoBrowser
```

```powershell
.\scripts\setup.ps1 -SkipModel
```

`-SkipModel` sets up without these downloads. The optional camera framing check and on-device dictation then stay off (unless the browser has its own on-device speech) and the interviewer uses your browser's voice; everything else works.

## Using it

1. **Home → Start interview** runs a 3-question Junior Software Engineering session in guided mode. You can also open **Practice** to choose:
   - role, seniority, difficulty and mode (technical / behavioral STAR / design / mixed);
   - length (3, 5 or 8 questions);
   - guided vs realistic simulation;
   - adaptive follow-ups (at most 1 per question and 2 per session).
2. **Optional resume / job description.** Upload a PDF or paste text, then review and edit the extracted skills, projects and requirements and confirm them. Only confirmed facts personalise questions, and nothing is invented about you.
3. **Interview room.**
   - Type or dictate answers. Drafts autosave and survive refreshes and crashes.
   - Use hints (guided mode), pause, or end early.
   - A person interviews you face to face: Maya, Claire, Daniel or Martin, picked at random for each interview, or choose one under **Your interviewer**. They ask out loud, their lips follow the speech, and they look at you and nod while you answer.
   - Slow computers, battery saver and **Still picture** show a portrait instead. Reduced motion is respected. **No person** brings back the abstract orb.
4. **Review.**
   - Overall estimate, the single highest-priority next action, strengths, prioritised improvements linked to evidence, and a skill radar.
   - A timeline, plus per-question grades with reasons, a quoted excerpt, a fix and an improved example.
   - Presence observations are shown separately and never feed the score.
   - Export to Markdown, JSON or Print / Save as PDF.
5. **Coach.** Explain a score, STAR-rewrite or restructure an answer, get micro-drills or a 5-day study plan. Each reply cites the saved sessions it used.
6. **History and Compare.** Search and filter, track progress, compare two sessions (with warnings when rubric versions or modes differ), and delete.
7. **Settings.**
   - Theme, contrast, motion and visual quality.
   - Strict local mode (on by default) and consents.
   - Profiles for a shared computer.
   - Delete all data.
   - Diagnostics: measured FPS, renderer, schema version, and blocked off-device requests.

### Speech

- **The interviewer's voice** is the Kokoro speech model, running inside NeuroCV's own server on this computer. Question text is not sent anywhere, stored or logged for this. English with American accents. If it isn't installed, your browser's voice is used; in strict local mode only voices the browser reports as on-device.
- After a page refresh browsers block sound until you click, so a **Tap to hear the question** button appears.
- **Dictation works on-device in any modern browser.** NeuroCV picks the first of these that is available:
  1. The browser's own on-device recognition (for example Chrome on desktop with its speech pack installed).
  2. NeuroCV's own speech model, Moonshine Tiny (English), running in a background worker via Transformers.js. The browser downloads it from NeuroCV once (about 45 MB with its runtime), caches it and then works offline. Microphone audio stays in memory, is cut into utterances at pauses, transcribed and discarded. Text appears a moment after each pause rather than word by word.
  3. The browser's online speech service, only if you turn off strict local mode and turn on **Use my browser's online speech recognition** in Settings → Privacy. That sends your voice to Google, Microsoft or Apple, and is usually more accurate.
- **Settings → Privacy** shows whether the speech model is downloaded and can remove it from the browser. Typing always works.

## Optional providers

Edit `backend\.env` (copied from `backend\.env.example`) and restart.

**Ollama (local model, free).** Install Ollama yourself and pull a small model (for example `ollama pull llama3.2:3b`). Then set:

```
NEUROCV_OLLAMA_ENABLED=true
NEUROCV_OLLAMA_MODEL=llama3.2:3b
```

Choose **Local model** in Settings. The URL must be a loopback address.

**Gemini (your own key, free tier).**

1. Create a key in Google AI Studio and check the current model names and free-tier limits there.
2. Set `NEUROCV_GEMINI_API_KEY` and `NEUROCV_GEMINI_PRIMARY_MODEL`.
3. Set non-zero `NEUROCV_CLOUD_DAILY_REQUEST_BUDGET` and `NEUROCV_CLOUD_PER_MINUTE_BUDGET` below the provider's limits. They default to 0, which means no requests at all.
4. Grant consent in Settings.

The key stays on the server and is never logged or sent to the browser. Before sending real answers, check whether free-tier inputs may be used by Google to improve its products.

Optional models only refine coaching text. Every output is validated: quotes must exist in your answer, and numbers not in your data are rejected. Anything invalid falls back to local feedback.

## Development

```powershell
.\scripts\dev.ps1
```

This starts the API with auto-reload on :8000 and Vite with hot reload on <http://127.0.0.1:5173>.

Run every check — pytest, ruff, ESLint, Vitest, type-check + build, Playwright:

```powershell
.\scripts\check.ps1
```

Run individual checks:

```powershell
cd backend; .\.venv\Scripts\python.exe -m pytest -q
```

```powershell
cd frontend; npm test; npm run lint; npm run build; npx playwright test
```

### The online edition

`npm run build:online` makes the public website: no Python, Google sign-in, interviews saved in the person's account. Cloudflare Pages builds it from GitHub on every push to `master` with `npm run build:cloudflare`, which also downloads the face and speech models. `scripts\deploy-online.ps1` publishes the database rules. To set it up, follow [docs/GO_LIVE.md](docs/GO_LIVE.md). To test everything and upload nothing:

```powershell
.\scripts\deploy-online.ps1 -Check
```

The database tests need Java 21. The copy inside Android Studio or Eclipse is used when there is one.

`npm run build:browser` makes the same without accounts, saving in the browser. `frontend/src/lib/edition.ts` explains the three editions.

The interviewers' lines are recordings. After adding or changing questions, record the new lines and delete unused ones:

```powershell
cd backend; .\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt; .\.venv\Scripts\python.exe tools\record_voices.py --prune
```

Python stays the source of truth. After changing scoring, questions, reports, the coach or resume reading, change both versions, then export and compare:

```powershell
cd backend; .\.venv\Scripts\python.exe tools\export_engine.py; cd ..\frontend; npm run parity
```

A backend test fails if the exported files are out of date.

Playwright uses your installed **Microsoft Edge** (`channel: msedge`), so no browser download is needed. It starts its own backend on port 8765 with a throwaway data folder (`frontend\.e2e-data`).

### Layout

```
backend/   FastAPI app (python -m neurocv)
  neurocv/core       settings, errors, capability policy (tiers)
  neurocv/db         SQLAlchemy models, versioned SQL migrations, repository
  neurocv/services   question bank (161 original questions, listed in docs/QUESTION_BANK.md), scoring, interview engine, reports,
                     resume/JD parser, coach, LLM router (budgets, retries, breaker, cache), providers
  neurocv/api        /api/v1 routes and schemas
  tests/             pytest suite
  tools/             export_engine.py: rules, questions and reference results for the browser engine
frontend/  React 19 + TypeScript (strict) + Vite + Tailwind 4 + Motion + three.js / R3F
  src/features       home, setup, interview, review, history/compare, coach, settings
  src/studio         3D/2D interviewer presence (sceneBus keeps per-frame data out of React); `characters.ts` lists the interviewers
  src/engine         the interview logic without a server (browser-only version); parity/ compares it with Python
  src/adapters       speech, microphone level, on-device face analysis (MediaPipe in a worker)
  e2e/               Playwright journeys; e2e-browser/ and e2e-online/ for the editions without a server
  src/online         sign-in, database, privacy pages (online edition only); recordings/ has the voices
hosting/   database rules and their tests, publishing tools, backups
scripts/   setup.ps1, start.ps1, dev.ps1, check.ps1, deploy-online.ps1
docs/      GO_LIVE.md, DEPLOYMENT_PLAN.md, LICENSES.md (third-party licence inventory)
```

The API surface is `/api/v1`. The machine-readable spec is at `/api/v1/openapi.json`. There is no interactive docs page, because FastAPI's default loads assets from a CDN.

## Data and privacy details

| What | Where | Notes |
|---|---|---|
| Sessions, answers, reports, coach threads, confirmed resume facts | `%LOCALAPPDATA%\NeuroCV\neurocv.db` | Deleted per session, or all at once from Settings |
| Drafts (backup), preferences | Browser local storage | Drafts are cleared on submit and on "Delete all my data" |
| Presence summaries | Database, only with consent | Per-question ratios only (face in frame, centred, lighting) |
| Uploaded PDFs | Not stored | Parsed in memory; size, page and time limits apply |
| Raw audio, video frames, landmarks | Never stored or sent | |

The server binds to `127.0.0.1`, checks Host and Origin headers, validates all input, and sets `connect-src 'self'` so the browser can't contact other hosts. Documents, transcripts and model output are treated as untrusted data.

## Troubleshooting

- **"The local NeuroCV service isn't reachable."** Start it with `.\scripts\start.ps1`. Your typed text is kept.
- **`npm ci` fails with EPERM / EBUSY inside OneDrive.** OneDrive can lock files in `node_modules`. Pause OneDrive syncing during setup, or move the project outside OneDrive.
- **Port 8000 is in use.** Run `.\scripts\start.ps1 -Port 8010`.
- **Camera check says the model is missing.** Run `cd frontend; npm run setup:assets` (needs internet once).
- **3D interviewer is slow.** Choose **Low** or **Still picture** in Settings → Interviewer, or turn on Battery saver. Auto quality also steps down when the measured FPS drops.

## Status

See [PROJECT_STATUS.md](PROJECT_STATUS.md) for what's done, verification results and known gaps, and [ANDROID_ROADMAP.md](ANDROID_ROADMAP.md) for the mobile plan.

## Licence and security

NeuroCV is MIT licensed: see [LICENSE](LICENSE). Third-party parts keep their own licences, listed in [docs/LICENSES.md](docs/LICENSES.md). The 3D interviewers come from Microsoft Rocketbox, under the MIT licence in `frontend/public/characters/LICENSE.txt`.

To report a security problem, see [SECURITY.md](SECURITY.md). Please don't open a public issue for it.
