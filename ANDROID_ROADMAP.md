# Android roadmap

Goal: ship NeuroCV as an Android app without giving up its core properties. It should stay local-first, cost nothing to run, work offline after install, never store raw media, and keep the same transparent scores.

This is a plan, not implemented work. Nothing Android-specific exists in the repository yet.

## What is already Android-ready

- **Responsive UI.** Verified at 360 px wide with no horizontal scrolling (a Playwright check covers this). It uses a bottom navigation bar, touch targets of at least 44 px, safe-area insets, `interactive-widget=resizes-content` so the on-screen keyboard doesn't cover the answer box, and a sticky Start bar on Setup.
- **Platform seams.** Speech (`src/adapters/speech.ts`), microphone level (`audioLevel.ts`) and face analysis (`adapters/vision/*`) sit behind small adapter modules. The 3D presence reads a plain mutable store (`studio/sceneBus.ts`), so it doesn't need React or the DOM. A 2D fallback exists for weak GPUs.
- **One API client.** All network access goes through `src/lib/api.ts`, so swapping the transport (HTTP → in-process) is a one-file change.
- **Deterministic engine.** Scoring, question selection, follow-up rules and report building are pure functions with fixture tests (`backend/tests/test_scoring.py`, `test_bank.py`). These tests become the parity suite for any port.
- **Offline assets.** Fonts, icons, WASM and the face model are all local; no CDN.
- **Capability policy.** `core/tiers.py` already separates "personal-local" features from future boundaries (sync, org analytics, billing).

## The main decision: where the engine runs

The web build uses a local Python process. Android can't host that conveniently, so pick one of:

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Port the engine to TypeScript (recommended)** | Move the bank, scoring, follow-ups, reports and coach templates into a shared `engine/` TS package. Store data in SQLite via a Capacitor plugin. | Single runtime, fully offline, small APK. The web app can use the same engine (backend becomes optional). | Porting effort. Needs a parity guarantee. |
| B. Embed Python (Chaquopy) | Run the existing FastAPI app in-process on Android | Reuses the code as is | Large APK, slow start, awkward lifecycle, licence/cost review of Chaquopy |
| C. Hosted backend | Phone talks to a server | Simple client | Breaks local-first and ₹0 operation. Needs accounts, a privacy policy and hosting cost. Rejected for now. |

**Parity strategy for option A:** export every scoring fixture (question, answer, expected dimension grades and score) from the Python tests to JSON. Run the same JSON through both engines in CI, and block any release where scores differ. Bump the rubric version whenever scoring changes intentionally.

## Phases

1. **Shared engine (web first).** Extract a TypeScript `engine/` package and generate parity fixtures from pytest. The web app keeps using the backend until parity is green.
2. **Storage adapter.** Implement the repository interface over `@capacitor-community/sqlite` with the same versioned migrations (v1, v2…) and the same deletion cascades. Keep using `%LOCALAPPDATA%`-style app-private storage; never external storage.
3. **Capacitor shell.** Wrap the Vite build. Use `androidScheme: https` and bundle assets in the APK (no remote URL). Add a back-button handler that respects open dialogs and the interview's "End" confirmation.
4. **Speech.**
   - Recognition: use Android's `SpeechRecognizer` through a plugin, with `EXTRA_PREFER_OFFLINE=true`. Report locality honestly; if the device lacks an offline language pack, treat recognition as cloud and keep the existing opt-in gate.
   - Synthesis: use on-device `TextToSpeech` voices only in strict mode.
5. **Vision.** Keep `@mediapipe/tasks-vision` WASM in the WebView, or switch to MediaPipe Tasks for Android (native) behind the same `FrameResult` interface. The same privacy rule applies either way: only per-bucket ratios leave the adapter.
6. **Performance budget.** Target mid-range phones: 2D presence by default on low-memory devices (`navigator.deviceMemory` ≤ 4). Cap the 3D canvas at DPR 1, and pause rendering when the screen is off. Measure real FPS with the existing `sceneBus.perf` counter.
7. **Permissions and privacy.** Request microphone and camera only at the moment of use, with the same explanations as on the web. Declare no internet permission unless cloud mode is ever enabled. The Play Store data-safety form should say nothing is collected or shared.
8. **Release.** Signing keys, a Play Console account, store listing and privacy policy all need the owner's explicit approval and action. Nothing is published automatically.

## Open questions for the owner

- Is dropping the Python backend for the TypeScript engine acceptable? It would also simplify the desktop build.
- Should there be Android-only features (e.g. practice reminders via local notifications)?
- Monetisation model. This affects whether `tiers.py` needs real entitlement checks (Play Billing) — none exist today, deliberately.
