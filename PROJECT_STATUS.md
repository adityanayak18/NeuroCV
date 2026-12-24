# PROJECT_STATUS

Hand-over document for the next developer or AI agent. The authoritative product spec is `NeuroCV-Master-Prompt.md`. Read that first, then this file.

_Last updated: 2026-12-24_

## Summary

All six milestones from the master prompt are implemented. The app runs end to end locally with zero cloud calls. Every automated check passes (see Verification).

The code is in the owner's **public** GitHub repo `adityanayak18/NeuroCV` (branch `master`, MIT licence, since 2026-12-24). GitHub runs the checks in `.github/workflows/check.yml` on every push. Commit and push only when the owner asks.

Since the milestones:

- **2026-12-24: the online edition is open to everyone** at https://neurocv.openarc.in, also https://neurocv.pages.dev (Firebase `neurocv-d9dfd`, Cloudflare Pages built from GitHub). Anyone with a confirmed Google account can sign up; the private test (step 6 of `docs/DEPLOYMENT_PLAN.md`) was skipped at the owner's request. Still open: a lawyer's read of the legal pages, weekly backups.
- **2026-12-21: the online edition is built and tested** (steps 1–4 of `docs/DEPLOYMENT_PLAN.md`). Publishing waits for the owner's Firebase and Cloudflare accounts: `docs/GO_LIVE.md`. See "Browser engine" and "Online edition" below.
- **2026-12-21: people interview you face to face.** Two women (Maya, Claire) and two men (Daniel, Martin), each with their own face, body and natural voice. One is picked at random per interview; the owner asked for this in place of the orb and the robotic browser voice. See "Interviewers" below.
- 2026-12-18: dictation works on-device in any modern browser through NeuroCV's own speech model.

A full QA pass followed on 2026-12-18 (an API sweep over 31 sessions covering every role, mode, length, seniority and difficulty, plus a screen walk-through on desktop and mobile). Glitches it found and fixed, each in its own commit:

- Blank answers were accepted by the API: now `422 EMPTY_ANSWER`, and the turn stays open.
- Answers not in English (or under three words) were counted as **skipped**. They now count as "not assessed" (`summary.unassessed`, status `unassessable` for non-Latin scripts), and the next action asks for fuller English answers.
- Review timeline: the question on screen when an interview ended early stuck out past the bar.
- Resume parsing gave a project the next project's line as its summary. Prose job descriptions came back as one long requirement and are now split into items.
- Concept matching was word-for-word only ("makes lookups faster" missed "Faster lookups"). Two- and three-word phrases now match in any order inside one sentence.
- The dimension "Why" column said "0 reasoning signal(s)…". It now reads e.g. "Trade-offs or limitations: none found".
- Questions from the last session could come straight back. The recency penalty is now graded by session age.
- The coach answered "What should I practise first?" with "I couldn't find anything related". Common requests (what to practise first, study plan, drills) are now detected and answered from the reports.

The question bank then grew from 108 to 161 questions (bank 2026.12.2):

- 25 computer-science fundamentals for software roles, common in campus interviews: data structures and algorithms (8), OOP (4), DBMS (5), operating systems (4) and computer networks (4).
- 17 more technical questions for the other roles, mostly harder ones: AI/ML 4, data science 4, product 3, HR 3, general 3.
- 7 design questions (two for software, one for each other role) and 4 behavioral questions.
- New questions must pass a test: their own reference answer hits every expected concept, and a vague answer scores low. 15 older questions now pass it too (5 software questions fixed, 10 more after a stemming fix so singular and plural forms match). 15 older technical/design questions in other roles still miss a concept on their own outline (find them by running `scoring.evaluate(q, q.outline)` for each question and listing `concepts_missing`); behavioral outlines are templates, not answers, so they are exempt.
- STAR scoring now recognises about 25 more everyday action verbs ("found", "sent", "followed up"…).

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
| 2 | All roles / modes / lengths / seniority / difficulty, follow-ups (≤1 per question, ≤2 per session), hints, resume/JD extraction with confirmation, scoring fixtures | Done. 161 original questions (bank 2026.12.2, full list in `docs/QUESTION_BANK.md`); bank coverage tested for every combination |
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
    - `bank/`: question bank, version 2026.12.2. `fundamentals.py` holds CS fundamentals (DSA, OOP, DBMS, OS, networks); `catalogue.py` regenerates `docs/QUESTION_BANK.md`.
- **Frontend (`frontend/src`).**
  - `lib/api.ts`: the single API client.
  - `features/*`: pages.
  - `studio/`: the presence (sceneBus is a mutable store, so no React re-render per frame).
  - `adapters/`: `naturalVoice.ts` (interviewer voice), speech (browser voice fallback, recognition), mic level, vision worker + pure aggregation.
  - `adapters/dictation/`: on-device dictation with NeuroCV's own model. `segmenter.ts` (pure pause detection), `modelEngine.ts` (mic capture via an inline AudioWorklet, 16 kHz resampling, worker lifecycle, cache status/removal), `speech.worker.ts` (Transformers.js + ONNX Runtime WASM), `protocol.ts`.
  - `features/interview/DictationNotice.tsx`: `chooseEngine()` decides which recogniser dictation uses; the notice explains when none is available.
  - `lib/networkGuard.ts`: blocks cross-origin requests in the page and the worker.
- **Data.** `%LOCALAPPDATA%\NeuroCV\neurocv.db` (overridable with `NEUROCV_DATA_DIR`). Browser local storage holds prefs, the draft backup and pending idempotency keys.

## Interviewers

- **Characters.** `studio/characters.ts` lists them. Models are Microsoft Rocketbox avatars (MIT, made by artists), converted by `frontend/tools/characters` to about 2 MB each and committed in `public/characters`. `interviewerFor()` derives the random pick from the interview id, so a refresh or resume keeps the same person.
- **Live view.** `studio/InterviewerPresence.tsx`: a motion-captured seated clip, with head and eyes steered back to the camera. `studio/face.ts` holds the acting rules (blinks, gaze, nods, moods, mouth easing) without three.js, so it has unit tests. It reacts only to the interview state and to whether the mic hears sound, never to the user's face or tone.
- **Fallbacks.** Portrait (`.webp`) while loading, without WebGL, on battery saver, with "Still picture", or when Low quality stays under 9 FPS for 5 s.
- **Voice.** `backend/neurocv/services/voice/`: `pronounce.py` (text → phonemes, no GPL code), `synth.py` (Kokoro on the CPU), `visemes.py` (model timings → 15 mouth shapes). API: `GET /voice`, `POST /voice/prepare`, `POST /voice/speech`. Clips live in memory only.
- **Why the server speaks, not the browser.** Measured on the owner's PC: about 2.4× faster than real time in Python, but about 3× slower than real time in the browser. It also saves each browser a 90 MB download.
- **Playback.** `adapters/naturalVoice.ts` splits text into sentences, requests one at a time (current line first), prepares the next question while the user answers, and exposes `sceneBus.mouth` from the audio clock for lip-sync.
- **Replacing them with real people later.** The interview only knows a character's id, name and voice. Add a `kind` to `Character` and a matching component in `Stage.tsx` (filmed clips or a scanned head); nothing else changes. Get written consent from anyone filmed.
- New technical words that sound wrong go in `SAY` in `pronounce.py`; a test fails if any bank question contains a word the engine has to guess.

## Key decisions and invariants (keep these)

- **Scores are deterministic local rules.** Optional models may only add validated coaching text: quotes must be substrings of the answer, unsupported numbers are rejected, and invalid output falls back to local feedback.
- **Presence metrics never affect the score.** Missing camera or mic never lowers it. Presence summaries are stored only with consent and below 40 % usable coverage they are suppressed. No emotion, confidence or personality inference.
- **Never persist or send raw audio, frames or landmarks.** Only per-bucket ratios leave the vision adapter.
- **Cloud is off by default.** It needs a key, non-zero budgets and explicit consent per category. Revoking consent returns to local mode immediately. Strict local mode (default on) blocks browser cloud speech recognition and non-local TTS voices.
- **Idempotency keys** apply to session create, answer, skip, finish and coach messages. Draft revisions reject stale writes. A stale tab gets `409 STALE_TURN` and reloads.
- **Session duration is active time**: the sum of finished turns' on-screen time, each capped at 20 min and bounded by the server's asked→answered interval. The timeline uses the same axis. Wall-clock time since creation is never used, so tabs left open for days don't inflate it.
- **No runtime CDN.** Fonts, icons, WASM and the model are local. FastAPI's Swagger page is disabled because it loads from a CDN.
- **Dictation engine order** (`chooseEngine`): the browser's own on-device recognition → NeuroCV's model (Moonshine Tiny, English) → the browser's online service only with strict local mode off **and** the explicit opt-in. Model audio stays in memory, is cut at pauses, transcribed in the worker and dropped. The model and its runtime are served by NeuroCV (`/models/moonshine-tiny-ONNX`, `/ort/`), remote model hubs are disabled in the worker, and the network guard runs there too.
- **Cross-origin isolation is on** (`COOP: same-origin`, `COEP: require-corp`) so the speech model can use multi-threaded WASM. Every resource is same-origin; adding any cross-origin resource later would need CORP headers.
- **Missing model/runtime files return 404**, not the app page (`ASSET_DIRS` in `main.py`), so the UI can tell "not installed" apart.
- **MediaPipe telemetry is blocked.** `@mediapipe/tasks-vision` 1.3.0 contains a usage logger that POSTs to `https://odml.pa.googleapis.com/v1/log` every 60 s and on close. It is blocked by the CSP header and by `installNetworkGuard()` in both the page and the worker. `e2e/privacy.spec.ts` confirms the attempt is blocked and zero requests leave 127.0.0.1. Re-check this whenever MediaPipe is upgraded.

## Browser engine (`frontend/src/engine`)

A TypeScript port of the Python logic, for the editions without a server. Python remains the source of truth and the PC version still uses it.

- **Build:** `npm run build:browser` (Vite mode `browser`) makes `dist-browser`. In that mode `lib/api.ts` answers every call from `engine/local.ts`; the normal build doesn't contain the engine.
- **Data:** `backend/tools/export_engine.py` writes `rules.json` (weights, word lists, messages), `bank.json` and the reference results in `frontend/parity/fixtures`. Never edit them by hand. `tests/test_browser_engine_export.py` fails when they are out of date.
- **Parity:** `frontend/parity` replays real Python results: answers with their full evaluation and follow-up, question selection (with a port of Python's random generator), documents, and whole histories recorded from the HTTP API (every call, result and error). `npm run parity` does the same with a fresh random set of about 6,700 answers, 1,500 selections, 2,000 documents and 7 histories.
- **`engine/py.ts`** holds the differences between the languages (rounding, `sum`, Unicode word boundaries, character counts). Use it rather than the JavaScript built-ins when porting.
- **Storage:** `engine/store.ts`. A `DocStore` is get, all and transactions over documents found by id: IndexedDB in the `browser` edition, Firestore in `online`. Reads come before writes in every transaction, as Firestore requires. An interview is one document including its answers. `app/index` lists all interviews in one document, so history and progress cost one read; every change to an interview's status or result must update it in the same transaction (`listed()`).
- Transformers.js requests each model file twice; a server that compresses them (as Vite's preview does) can make the browser drop one, so the speech worker now retries.
- **Not in it:** optional models and usage counts.

Porting exposed bugs in the Python version, fixed in both: accented Windows text files were read as gibberish, the coach and progress chart used the oldest interviews instead of the latest, and joined letters in PDFs ("Traﬃc") hid words from the skill search.

## Online edition (`--mode online`)

- **Editions** are chosen by Vite mode, see `src/lib/edition.ts`. Dynamic imports of `src/online` compare `import.meta.env.MODE` literally, otherwise the PC build would contain them.
- **Sign-in** (`src/online/firebase.ts`, `SignInPage.tsx`): Google pop-up. The app needs strict isolation headers (threads for dictation) that would break Google's window, so only `/signin` has looser headers and it is always a full page load. No other page loads any outside script.
- **Data:** `users/{uid}/{app|sessions|reports|telemetry|threads}/{id}`. Each document is one `json` text, or `gz` when longer than 4,000 characters, plus `at`. `hosting/firestore.rules` allows only the owner, only Google accounts with a confirmed address. `openToEveryone()` returns true since 2026-12-24; returning false limits it to the addresses in `config/access`.
- **Drafts** stay in the browser (`localDrafts`), which saves most of the free writes. Signing out removes them.
- **Voices:** `frontend/recordings`, made by `backend/tools/record_voices.py` (about an hour for all). `parity/recordings.test.ts` fails when a line is missing. Resume questions are spoken without the quoted fact (`engine/spoken.ts`); this text must match the recorder's.
- **Hosting:** `frontend/hosting.ts` writes `_headers`, copies the recordings and checks Cloudflare's limits. `hosting/serve.mjs` runs Cloudflare Pages locally; both no-server test suites use it.
- **Legal pages** (`LegalPages.tsx`) describe what the code does. Keep them true when changing what is stored, and raise `TERMS_VERSION`.
- **Checked on the live site (2026-12-24):** the real Google window and Firebase project. Before opening up, an invited account signed in and an uninvited one saw "NeuroCV is in a private test". The owner's phone works too. **Not verified yet:** other phones, Firefox and Safari. The automated tests use Firebase's local test copies.

## Verification (latest run, 2026-12-21, `scripts\check.ps1`)

| Check | Result |
|---|---|
| Backend tests — `pytest` | **540 passed**: interviewer pronunciation, mouth timing, voice API and real speech, scoring fixtures, bank coverage and rotation, model answers of new questions, sessions, idempotency, blank and unreadable answers, documents, migrations, providers/router, coach (incl. common requests), deletion, CSP, active time, cross-origin isolation, asset 404s, browser-engine export up to date |
| Backend lint — `ruff check` | clean |
| Frontend lint — `eslint .` | clean |
| Frontend unit tests — `vitest run` | **80 passed** in 20 files: browser engine against Python, every recorded line in four voices, interviewer choice and face behaviour, natural voice playback and queueing, portrait fallback, timeline placement, aggregation, Markdown safety, API errors, prefs, draft recovery and idempotent retry, coach retry, network guard, dictation engine choice and notices, browser speech-pack download (incl. timeout), pause segmenter |
| Type-check (`tsc` app + node configs) and `vite build` | pass |
| E2E — `playwright test` (installed Edge) | **11 passed, 5 skipped by design** (the full journey, the camera/privacy test and the dictation test run on the desktop project only; the QA walk-through is opt-in) |
| Database rules — `npm run test:rules` in `hosting` | **21 passed**: other people's data, unconfirmed or non-Google accounts, misuse of one's own space, anyone confirmed gets in; plus backup and restore |
| Online edition — `npm run e2e:online` | **7 passed**: sign-in, interview, second device, data download, account deletion (desktop and phone size), sign-up without an invitation, two people at one computer, lost connection, recorded voice, headers |
| Browser-only version — `npm run e2e:browser` | **8 passed**, with no Python running: full interview, history/compare/coach/delete all, two tabs, profiles, six sample PDFs, blocked storage, dictation with dropped downloads, camera. Every test also asserts zero server calls and zero off-device requests |

The E2E coverage is:

- **Full journey:** setup → answer → refresh (draft kept) → submit → skip → finish → report → Markdown and JSON download → delete (UI and API confirm gone).
- **Overflow check:** five screens at 1440 and 360 px have no horizontal overflow.
- **Error recovery:** a network failure on submit keeps the typed text and the retry succeeds.
- **Interviewer:** a person appears, greets and asks out loud, stays the same after a refresh, can be chosen or switched off, and makes no off-device requests (desktop and mobile).
- **Privacy:** the synthetic-camera face pipeline runs on-device, MediaPipe's telemetry attempt is blocked, and zero off-device requests are made.
- **Dictation:** a sentence spoken by Windows' offline voice is fed to Edge as a fake microphone (the browser's own recognition is removed to force the model). It is transcribed exactly into the answer box, submitted as `source: speech`, the model is cached in the browser, and zero off-device requests are made. Measured on this laptop: first use ready in ~10 s (download from the local server + WASM start + warm-up), ~3.6 s from cache when clicked immediately after a reload; text ~1 s after each pause. The interview page pre-loads a cached model in the background, so in normal use Dictate starts at once.

The journey passed three consecutive runs during development.

`e2e/qa-walkthrough.spec.ts` is an opt-in screen walk-through (skipped unless `QA_BASE` is set). It visits every screen at desktop and mobile sizes, saves full-page screenshots to `QA_OUT`, and fails on console errors, failed requests, overflow or unlabeled controls. Run it against a throwaway server with its own `NEUROCV_DATA_DIR`.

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
2. **Dictation is verified with synthetic speech only, not a real microphone or human voice.** The model path is tested end to end with a clean computer voice; accuracy with accents, background noise or fast speech is untested. Moonshine Tiny is English only. Not yet tried on a phone (speed on low-end devices unknown) or in Firefox/Safari. The browser's own on-device recognition and its speech-pack download (`SpeechRecognition.install()`, Chrome 139+, now with a 5-minute timeout) are tested with mocks only. TTS and the mic meter are also unverified with real devices.
3. **The face pipeline is verified with Chromium's synthetic camera (no face) only.** It has not been tried with a real face or webcam on the RTX 2050 machine. Calibration and the face-present ratios have unit tests (`aggregate.test.ts`).
4. **Weak graphics are untested.** The live interviewer measured 60 FPS on the RTX 2050 laptop (Edge, 2026-12-21). The switch to a portrait on slow devices has not been tried on a genuinely slow one.
5. **No service worker.** Offline use works because everything is served by the local backend, but the app isn't installable as a standalone PWA without the server running. A manifest and icons exist.
6. **Print / Save as PDF** uses print CSS (`details` are force-opened before printing) and has not been inspected visually.
7. **Profiles are local separators, not accounts.** There is no authentication by design (single-user local app).
8. **Deployed and open to everyone since 2026-12-24.** The step-by-step plan is in `docs/DEPLOYMENT_PLAN.md` (all steps done, the private test skipped; the site is `neurocv.openarc.in`). The owner chose Cloudflare hosting, Firebase for data and a domain registered at Vercel on 2026-12-21; the Python server doesn't fit Cloudflare's free limits, so the engine now also runs in the browser. The interviewer's voice needs server CPU (0.4–0.7 s per second of speech on the owner's laptop, one clip at a time; the last of five simultaneous requests waited 21 s), so the online edition plays recordings. A deployed site must use HTTPS (browsers only allow the microphone on secure origins), keep the COOP/COEP headers, and serve `/models/` and `/ort/` (~45 MB). `desktop.ini` (OneDrive) is git-ignored.

9. **Minor:** the browser console shows a `THREE.Clock` deprecation warning. It comes from inside `@react-three/fiber`, not NeuroCV's code; it should disappear when fiber is upgraded.
10. **Project titles from some PDFs need tidying.** When a PDF's bullet marks aren't readable text (e.g. printed from a browser), description lines can be listed as projects. The person reviews the list before it is used.
11. **The browser-only version is tested in Edge only**, not yet in Firefox, Safari or on a phone.
12. **Local scoring only understands English.** Answers in other languages are shown as "not assessed" rather than scored.

## Suggested next steps

- Listen to all four voices and note any word that is mispronounced (see "Interviewers"). Nobody has judged the voices by ear yet: tests check timing, loudness and pitch only.
- Try a real session with a microphone and webcam, then check Settings → Diagnostics for the measured FPS.
- If wanted, configure Ollama with a small model and run an "Enhance with optional model" review and a coach question.
- A lawyer's read of the privacy policy and terms, and weekly backups (`docs/GO_LIVE.md`).
- Try dictation with a real microphone, including on a phone; if accuracy is weak, consider Moonshine Base (~64 MB, slower) as an option.
