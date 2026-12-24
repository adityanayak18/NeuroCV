# Third-party licence inventory

Generated from installed package metadata on 2026-12-11, interviewer and voice entries added 2026-12-21 (`frontend/node_modules/*/package.json`, Python `importlib.metadata`).
Re-check before any commercial release: transitive dependencies are not listed here, and licences can change between versions.

NeuroCV itself is MIT licensed (`LICENSE`). All direct dependencies use permissive licences (MIT, ISC, BSD-3-Clause, Apache-2.0, SIL OFL 1.1). None are copyleft.

## Shipped in the web app (bundled into `frontend/dist`)

| Package | Version | Licence | Notes |
|---|---|---|---|
| react, react-dom | 19.3.1 | MIT | |
| react-router-dom | 7.18.7 | MIT | |
| motion | 15.0.1 | MIT | UI animation |
| three | 0.187.0 | MIT | 3D interviewer presence |
| @react-three/fiber | 9.8.2 | MIT | |
| @react-three/drei | 10.7.9 | MIT | `PerformanceMonitor` only |
| lucide-react | 1.88.0 | ISC | Icons (tree-shaken) |
| @fontsource-variable/inter | 5.3.1 | SIL OFL 1.1 | Font files bundled locally |
| @fontsource-variable/fraunces | 5.3.1 | SIL OFL 1.1 | Font files bundled locally |
| @mediapipe/tasks-vision | 1.3.0 | Apache-2.0 | JS + WASM runtime copied to `public/mediapipe/wasm` |
| Face Landmarker model (`face_landmarker.task`, float16 v1) | — | Apache-2.0 (per the MediaPipe model card) | Downloaded once by `npm run setup:assets` from `storage.googleapis.com/mediapipe-models`, SHA-256 pinned. Not committed. |
| @huggingface/transformers (Transformers.js) | 4.3.2 | Apache-2.0 | On-device dictation, in a worker |
| onnxruntime-web | 1.31.0-dev.20260914 (via Transformers.js) | MIT | CPU WASM runtime copied to `public/ort` |
| Interviewer characters (`public/characters/*.glb`, `*.webp`) | Microsoft Rocketbox, 2026-12-21 | MIT, © 2020 Microsoft | Business_Female_01/02, Business_Male_04/06 and two seated animations, converted with `frontend/tools/characters`. Licence text ships as `public/characters/LICENSE.txt` |
| firebase | 13.5.1 | Apache-2.0 | Sign-in and database, online edition only |
| pdfjs-dist (PDF.js) | 6.5.438 | Apache-2.0 | Reads resume PDFs in the browser-only version |
| Moonshine Tiny speech model (`onnx-community/moonshine-tiny-ONNX`, 8-bit) | rev `a6da124` | MIT (Useful Sensors; ONNX export by onnx-community) | Downloaded once by `npm run setup:assets` from huggingface.co, every file SHA-256 pinned (~31 MB). Not committed. Served by NeuroCV itself; the browser caches it. |

Apache-2.0 components require keeping their licence and NOTICE text when redistributed. `node_modules/@mediapipe/tasks-vision/LICENSE` and `NOTICE`, and `node_modules/@huggingface/transformers/LICENSE`, should be included in any packaged distribution (desktop installer, Android app).

## Backend runtime (Python)

| Package | Version | Licence |
|---|---|---|
| fastapi | 0.165.2 | MIT |
| starlette | 1.10.0 | BSD-3-Clause |
| uvicorn | 0.55.0 | BSD-3-Clause |
| pydantic / pydantic-settings | 2.14.4 / 2.16.4 | MIT |
| SQLAlchemy | 2.1.10 | MIT |
| aiosqlite | 0.22.1 | MIT |
| pypdf | 7.3.0 | BSD-3-Clause |
| python-multipart | 0.0.34 | Apache-2.0 |
| httpx | 0.29.0 | BSD-3-Clause |
| onnxruntime | 1.32.0 | MIT |
| numpy | 2.5.5 | BSD-3-Clause |
| Kokoro-82M voice model (`onnx-community/Kokoro-82M-v1.0-ONNX-timestamped`, 8-bit) and 4 voices | revs `dd4401a`, `1939ad2` | Apache-2.0 (hexgrad) |
| Misaki pronunciation dictionaries (`us_gold.json`, `us_silver.json`) | rev `fba1236` | Apache-2.0 (hexgrad) |
| google-genai (optional, only used with your own key) | 3.7.0 | Apache-2.0 |

Full pinned set: `backend/requirements.lock`. The voice files are downloaded once by `python -m neurocv.voice_setup`, SHA-256 pinned, and are not in the repository.

**Do not add `kokoro-js`, `phonemizer` or eSpeak NG.** They are the usual way to run Kokoro, but eSpeak NG is GPL-3.0 even inside packages labelled Apache-2.0. NeuroCV has its own pronunciation code (`services/voice/pronounce.py`) so the app stays free of copyleft code.

## Development and test only (not shipped)

| Package | Version | Licence |
|---|---|---|
| vite | 8.4.1 | MIT |
| @vitejs/plugin-react | 6.3.1 | MIT |
| tailwindcss, @tailwindcss/vite | 4.3.5 | MIT |
| typescript | 6.0.3 | Apache-2.0 |
| eslint, @eslint/js, typescript-eslint, eslint-plugin-react-hooks, globals | various | MIT |
| vitest | 5.1.2 | MIT |
| jsdom | 29.1.1 | MIT |
| @testing-library/react, jest-dom, user-event | various | MIT |
| @playwright/test | 1.65.2 | Apache-2.0 |
| @types/* | various | MIT |
| pytest, pytest-asyncio | 9.2.0, 1.5.0 | MIT, Apache-2.0 |
| ruff | 0.17.6 | MIT |

## External services (optional, off by default)

- **Google Gemini API.** Used only when you add your own API key to `backend/.env`, set a non-zero local budget, and grant consent in Settings. Google's API terms apply to that use. Check whether free-tier inputs may be used to improve Google's products before sending real interview answers.
- **Ollama.** Optional local model runtime (MIT), installed separately by you. Each model has its own licence; check it before commercial use.
- **Browser speech services.** Some browsers' `SpeechRecognition` sends audio to the browser vendor. NeuroCV blocks it unless you leave strict local mode and opt in.

## Original content

The question bank (161 questions), rubric text, hints, reference outlines, UI copy, icon and 3D presence design are original to this project.

## Tools that are not part of the app

| Package | Licence | Use |
|---|---|---|
| firebase-tools (15.40.0), @firebase/rules-unit-testing, firebase-admin | MIT / Apache-2.0 | Local test copies, publishing the database rules, backups (`hosting/`) |
| wrangler | MIT OR Apache-2.0 | Local copy of Cloudflare Pages for the browser tests (`hosting/serve.mjs`) |
| soundfile (libsndfile, LAME) | BSD-3-Clause (LGPL-2.1 libraries) | Makes the MP3 recordings (`backend/tools/record_voices.py`) |

The online edition ships the licence texts of its JavaScript packages as `/licenses.md`, made at build time.
