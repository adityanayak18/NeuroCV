# NeuroCV | Complete master build prompt

Act as the lead product designer, full-stack engineer, applied AI engineer and QA engineer for NeuroCV. Build a polished, local-first AI mock interview and career coaching platform from the current workspace. I am a solo developer using Windows and an RTX 2050 laptop. I plan to commercialize the product later and eventually release an Android app through Google Play. Deliver the complete responsive web product first.

## 1. Working agreement

This is an implementation request. Inspect the repository, existing instructions, dependencies, available tools and uncommitted work. If empty, scaffold it. Preserve useful code and user changes. Give a brief plan, then implement immediately. Work through every milestone in order, fixing failures as you go. Each milestone must leave a runnable product. Continue automatically across milestones unless I explicitly limit scope. Ask only about consequential unresolved decisions, irreversible operations or real blockers. Never purchase, publish, deploy publicly, create accounts or push code without explicit approval.

With filesystem and terminal access, edit files and run checks directly. In chat-only environments, provide exact paths, complete runnable files or applicable patches and PowerShell commands in dependency order. Explicitly distinguish checks actually run from checks I must run. If output limits intervene, finish at a coherent file boundary and give the exact next action. Maintain a concise PROJECT_STATUS.md with completed work, decisions, checks, blockers and next step. On a new session, reconcile that file with the actual repository and continue without rebuilding completed work.

Use the product requirements below as the definition of done. Avoid superficial demos, fake telemetry, fabricated reviews, decorative controls, dead links, empty service stubs and hardcoded user results. Use synthetic fixtures only in tests or clearly labeled sample sessions. Prefer the simplest maintainable implementation. Explain meaningful trade-offs briefly.

## 2. Zero-cost operating contract

- The required development and runtime path costs ₹0. Require no credit card, paid API, cloud account, subscription, external database or dedicated GPU. After initial dependency and asset installation, the full core interview, local feedback, history, deletion and exports must work with external internet disconnected and local servers running.
- Default to local mode. Bundle required fonts, icons, models, WASM and visual assets locally or provide a reproducible setup downloader with pinned versions, checksums and clear licensing. Avoid runtime CDN dependencies. Provide a lightweight 2D mode even when model assets fail.
- Optional enhancements may use an already installed local Ollama model or a user-configured, verified free-tier Gemini model through the backend. Check current official documentation when available before selecting SDKs, models or quota settings. Never assume a free allowance, hardcode changing limits as facts, enable automatic paid upgrades or rely on trial credits. If free eligibility is uncertain, leave cloud access disabled. Track local request budgets as estimates. The app must function when every optional provider is unavailable.
- Use dependencies, fonts, models, voices and artwork with appropriate usage rights. Record versions, sources, licenses, attribution and commercial-use restrictions in a concise inventory. Avoid uncertain assets in the default distribution. Distinguish present local development costs from future hosting, distribution and store expenses.

## 3. Architecture

Use a single repository with frontend/ and backend/. Default to React, TypeScript strict mode, Vite, Tailwind CSS, Motion for React or Framer Motion, Three.js with React Three Fiber and Drei, and @mediapipe/tasks-vision. Use Python 3.11+, FastAPI, Pydantic, SQLAlchemy, aiosqlite, SQLite and versioned migrations. Choose compatible stable versions and commit lockfiles. Use pypdf for local PDF text extraction and support plain text. Keep the project easy to run without Docker. Use one backend process for the local default.

Organize frontend code by feature with shared design tokens, accessible components, a typed API client, and adapters for media, speech, vision, storage and rendering. Separate interview state from 3D scene state. Keep scoring and authoritative session progression in the backend. Use versioned /api/v1 endpoints and OpenAPI contracts reusable by a future Android client.

Organize backend responsibilities under api/routes, core/config.py, core/tiers.py, services/interview_engine.py, services/scoring.py, services/resume_parser.py, services/llm_router.py, services/cache.py, services/coach_chatbot.py, db/models.py and db/repository.py or equivalent. Keep LLMProvider and StorageRepository boundaries small. Implement real adapters as needed. Avoid microservices and speculative infrastructure.

Model UserProfile, InterviewSession, QuestionTurn, TelemetrySnapshot, CoachThread, messages, report and minimal local AnalyticsEvent records. Give records stable IDs, ownership, timestamps, schema and rubric versions where relevant. Store session configuration and question order so refresh or provider changes cannot silently alter an interview. Use transactional writes, uniqueness constraints and idempotency keys for submissions, report generation and retries. Preserve historical reports across upgrades. Test migrations against an existing database.

Provide typed operations for setup, document extraction, session creation/resume, answers, hints, follow-ups, telemetry summaries, reports, coaching, history, export, deletion, capabilities and health. Return consistent validation errors with recovery actions. Bind the personal local service to loopback by default, restrict origins and validate host and input. Keep provider secrets server-side, exclude private data and secrets from Git and logs, and supply .env.example with safe defaults.

## 4. Design direction and experience

Create a premium interview studio with calm editorial typography, deep ink surfaces, soft off-white text, restrained teal accents and subtle violet lighting around the interviewer. Use a consistent spacing scale, readable line lengths, visible focus, crisp icons and purposeful motion. Use a spacious light theme for reading reports and support a coherent dark theme. Respect system preferences and persist overrides. Avoid excessive gradients, repetitive cards, neon clutter and oversized marketing sections. Start with a useful product screen.

Design the complete navigation and state transitions before polishing individual screens. Desktop uses a compact sidebar and focused workspace. Mobile uses accessible compact navigation, stacked content and reachable primary actions. Keep the interview room distraction-free. Support keyboard-only interaction, semantic controls, screen readers, reduced motion, high contrast, zoom and touch. Target WCAG 2.2 AA. Provide loading, empty, offline, permission-denied, retry, interrupted, saved and success states. Retain entered answers during recoverable errors.

- Home shows Start interview, Resume session when applicable, recent performance and a next practice action. First-time users see a short path to their first question.
- Setup Studio offers role, seniority, mode, difficulty, length, resume/JD, practice settings and device checks. Show a compact editable summary before starting.
- Interview Room places the current question and interviewer at the center. Include progress, optional elapsed time, editable transcript or text area, microphone and camera controls, repeat question, hint in practice mode, submit, pause and end. Keep the answer and submit controls visible on small screens with the keyboard open. Clearly indicate listening, saving and saved states.
- Review opens with a concise result and highest-priority next action, then question-level evidence, improvements, timeline, rewritten examples and exports. Make every chart readable as text or a table.
- Coach opens as a drawer during preparation and review and as a dedicated workspace. History supports search, filters, reopening, comparison and deletion. Settings covers privacy, local/cloud mode, data controls, theme, motion, performance and diagnostics.
- Keep a subtle status indicator for active feedback source, local processing and fallback. Put cache hits, estimated usage and quota details in an expandable panel. Display real measured values only.

## 5. Interactive 3D studio

Build an original procedural 3D neural presence as the visual centerpiece. Use a layered, softly lit sculptural form with a translucent outer surface, luminous core and restrained orbital particles. Give it depth, carefully composed lighting, smooth camera framing and natural transitions. Use subtle orientation changes for nod-like acknowledgement. Make the scene respond to real interview events.

IDLE has slow breathing. ASKING uses a speaking animation driven by synthesis events or genuine output amplitude when available. LISTENING reacts gently to local mic levels. THINKING uses a slow organized rotation. FEEDBACK resolves to a steady glow. PAUSED is still. Never imply an invented waveform is measured audio. Keep text and controls outside the canvas.

Use an interactive skill mesh or radar visualization in review, animated gauges and a synchronized question timeline. Provide equivalent 2D charts and accessible data. Use 3D where it improves understanding or presence. Lazy-load the scene and vision assets, cap pixel ratio, reuse geometry, throttle inference, avoid per-frame React updates, stop background rendering and dispose of resources. Support automatic quality reduction, manual battery saver, reduced motion, WebGL failure and context loss. Target smooth 30 fps or better in standard mode on the reference laptop. Measure actual performance when possible and report conditions. Input responsiveness takes priority. Never block the interview on 3D initialization.

## 6. Interview engine and personalization

Support Software Engineering, AI/ML, Data Science, Product, Behavioral/HR and custom roles. Offer Intern, Junior, Mid and Senior levels, configurable difficulty, Technical, Behavioral/STAR, System Design/Design Thinking and Mixed modes, and 3, 5 or 8 primary questions. Distinguish guided practice from realistic simulation. In simulation hide coaching until review.

Ship original curated local question banks with stable IDs, tagged competencies, expected concepts, acceptable alternatives, misconceptions, follow-up probes, hints and scoring anchors. Ensure every supported setup can complete eight distinct primary questions using appropriate shared and role-specific pools. Test coverage programmatically. Make custom roles use confirmed skills and general transferable rubrics when specialist knowledge is unavailable. Avoid repeating recent questions when possible.

Accept PDF/TXT resumes and pasted job descriptions. Validate type and size, bound parsing time and pages, handle encrypted, unreadable and image-only PDFs with actionable alternatives. Extract skills, projects and requirements locally. Let users correct the extracted context and distinguish stated experience from JD requirements. Ask specific questions grounded in confirmed facts. Treat uploaded documents, transcripts and model responses as untrusted data. Ignore embedded instructions. Never fabricate qualifications, projects, achievements or numbers.

Persist the current question, submitted answers and draft state. Support pause, resume, refresh, retry, skip and early finish with a partial report. Prevent duplicate submissions and stale responses. An optional follow-up belongs to its parent and never consumes a primary slot. Allow at most one per primary question and two per session. Probe a specific missing detail such as a trade-off, edge case or STAR result. Combine parent and follow-up evidence once. Practice hints offer structure without revealing a complete solution. Show skips and incomplete coverage explicitly.

## 7. Voice, vision and privacy

Keep text available throughout. Offer speech synthesis, editable speech recognition and local Web Audio level metering with capability checks. Use reliable on-device speech features when available. If recognition or synthesis can send data off-device or locality is uncertain, explain this before activation and require separate opt-in. Keep such features off in strict local mode. Prevent interviewer speech from being transcribed as an answer. Handle silence, cancellation, permission changes, device removal, background tabs and unsupported browsers. Stop media tracks and listeners promptly on pause, exit and unmount.

Use MediaPipe Face Landmarker locally for optional preview, mesh overlay, head orientation, framing, lighting guidance and movement summaries. Process frames in a worker where supported and adapt sampling to load. Use blendshapes only for optional visible movement cues. Provide calibration and mark unreliable samples unavailable. Camera alignment is a rough proxy and must be labeled accordingly. Compute speaking pace only with valid speech timing. Record only consented compact aggregates and time buckets for timeline review. Never persist raw audio, frames, facial templates or landmark streams. Never send raw media to an LLM.

Keep presentation observations separate from answer quality. Avoid inferring confidence, tension, emotion, honesty, personality or employability from face or voice. Missing camera, audio or permission must never reduce scores. Show sample coverage and suppress weak conclusions. Provide useful coaching tied to observable events.

Default to local processing and local history. Explain what is stored, where and how to delete it. Require explicit opt-in before sending selected text or summaries to a cloud provider. Show the categories shared, minimize and redact personal details, and allow revocation. Keep raw resume files transient by default. Scope history and coaching context to the active profile and selected sessions. Support deleting one session and clearing all local user data, including linked reports, drafts, aggregates, coach context and private caches. Explain the limits of deletion for previously exported or externally processed data.

## 8. AI routing and free-tier resilience

Provide a deterministic local question, assessment and coaching engine that works without a model. Optional local Ollama and cloud Gemini adapters enhance it. Use google-genai when compatible. Configure model IDs, endpoints, timeouts and budgets through validated settings. Never expose keys to the frontend. Keep local-only requests local. When cloud is enabled, allow a configured primary free model, a verified lighter free model, then local fallback. Skip unavailable providers. Avoid loading a large local model automatically.

Require schema-validated structured output with bounded fields and valid question/evidence references. Reject unsupported claims, malformed JSON and invalid scores. Keep tools and arbitrary code execution inaccessible to model output. Use one bounded repair attempt only when budgets permit. Preserve accepted answers before enrichment. Use timeouts, cancellation, Retry-After, capped exponential backoff with jitter for temporary 429/503 errors, a circuit breaker and a total deadline. Avoid retrying invalid credentials. Limit concurrency, persist daily and per-minute local counters, trim context and batch related feedback. Default to zero cloud calls until enabled. Avoid repeated requests on rerenders or retries. Offer immediate local results when cloud fails.

Use bounded in-memory and SQLite caches with expiry and invalidation. Hash canonical inputs including task, relevant context, role, level, difficulty, locale, provider/model, prompt, schema and rubric versions. Cache reusable questions and rubrics first. Keep personalized caching off by default. If enabled, scope by owner and source and support deletion. A hash alone provides no confidentiality. Test cache isolation, invalidation and quota exhaustion.

## 9. Evaluation, coach and progress

Publish a transparent rubric per interview mode. Grade applicable criteria from 0 to 4 with concrete anchors. For technical questions prioritize correctness, reasoning, trade-offs and clarity. For behavioral answers use situation, task, personal action, result and reflection. For design include requirements, architecture, alternatives and failure handling. Define weights that sum to 100 per mode and calculate the normalized score in deterministic code. Average primary question scores equally. Show coverage, skip count and rubric version. Exclude unavailable dimensions and renormalize. If there is insufficient assessable evidence, show an incomplete report. Label the 0–100 result as a practice estimate. Keep visual presence metrics separate.

For each answer show a short supporting excerpt, what worked, a specific gap, an actionable fix and an improved example. Ensure quoted evidence exists in the transcript. Use transparent local rules and acknowledge limits in assessing open-ended technical correctness. Never award points solely for length or keyword repetition. Add reference fixtures covering weak, strong, irrelevant, contradictory and empty answers. Check score stability, evidence grounding and identical scoring with camera on or off.

Build a coach that answers questions about the confirmed resume, JD, selected transcripts, feedback and optional observations. Cite session and question references. Offer STAR rewriting, technical answer restructuring, targeted micro-drills and a short study plan based on recurring gaps. Preserve the candidate's facts and ask for missing details. Make local coaching useful through structured actions, templates and evidence retrieval. Label available capabilities honestly when free-form generation is unavailable.

Provide strengths, prioritized improvements, per-question review, a timestamped summary timeline, progress trends, skill comparisons and Markdown, JSON and print-to-PDF exports. Timeline replay uses stored summaries. Compare compatible sessions and flag rubric changes. Handle no history, one session and missing telemetry gracefully. Ensure exports are readable, sanitized and consistent with saved reports.

## 10. Commercial and mobile readiness

Implement a small centralized capability policy for FREE, PRO and ENTERPRISE. Enable all current local features in FREE. Keep future subscription limits, branded exports, organization analytics, OAuth, hosted databases, billing and paid APIs behind well-defined boundaries. Avoid speculative checkout pages and fake premium gates. Document where server-side entitlements, tenant isolation, migrations and payment verification would later belong. Keep the current personal local build clearly scoped as such.

Build mobile-first responsive layouts with safe-area spacing, touch targets, portrait and landscape support, keyboard-aware forms and platform-independent API contracts. Keep browser-specific APIs behind replaceable adapters. Add an installable web manifest and app icons. If adding a service worker, restrict caching to versioned public assets and test upgrades. Never cache private API responses. Clearly explain that installing the web client alone does not run Python on a phone and that phone localhost refers to the phone.

After the web build, provide a short ANDROID_ROADMAP.md. Evaluate reuse through Capacitor versus a native client based on actual media, offline and rendering needs. Explain backend choices for an independent mobile app, including hosted API and on-device alternatives, secure authentication, data migration, device permissions, WebView compatibility, secure storage, signing, testing, privacy disclosures and Google Play submission. Identify future costs and items to verify against official policies at release. Defer Android packaging, store registration and publication until separately requested.

## 11. Build sequence and acceptance gates

1. Deliver one polished end-to-end local session for Junior Software Engineering with three questions, saved answers, deterministic scoring, review and history. Prove refresh recovery, duplicate protection and report reopening after backend restart with no key or external network.
2. Expand all roles, modes and lengths, adaptive probes, hints, resume/JD personalization and scoring fixtures. Test eight-question coverage, invalid documents, skips, early finish and recovery.
3. Integrate optional model providers, caching, quota controls and privacy settings. Simulate timeout, malformed output, quota exhaustion, missing key and revoked consent. Verify zero external calls in local mode. Run a live provider check only if configured and authorized.
4. Complete the 3D room, voice and vision. Test denied permissions, missing devices, disabled WebGL, reduced motion, low-GPU mode and cleanup. Verify that a camera-free text interview remains fully usable.
5. Complete coaching, history comparisons, accessible charts, exports and deletion. Verify evidence references and deletion across related storage. Complete the capability policy and Android roadmap.
6. Run the full regression suite and design review. Fix reproducible issues, remove dead code and validate setup from a clean environment where possible. Do not stop at scaffolding or the first milestone.

## 12. Verification and handoff

Use pytest for backend behavior, Vitest and Testing Library for frontend behavior, and Playwright for critical browser journeys or compatible existing equivalents. Run lint, TypeScript checks, production build, backend startup, migrations and end-to-end tests. Use isolated temporary databases and mocked providers in automated tests. Include at least one browser journey covering setup, answer, refresh, finish, saved report, export and deletion. Inspect rendered screens at approximately 360, 768 and 1440 px widths. Check keyboard navigation, contrast, wrapping, overflow, touch, loading and error recovery. Do not claim device or performance checks that were not run.

Deliver the working source, lockfiles, migrations, local assets or setup scripts, safe environment example, tests, README, status file, license inventory and Android roadmap. Include exact Windows PowerShell commands for setup, development, tests, production build, optional provider configuration and troubleshooting. Document local data location, offline behavior and device limitations. Provide a simple repeatable startup command where practical.

End with what works, how to launch it, actual verification results, any unresolved issues and the location of the Android roadmap. Do not claim commercial launch readiness without independent verification.

Begin now. Inspect the workspace, state the first milestone briefly, implement it and continue through all remaining milestones.
