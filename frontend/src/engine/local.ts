/** The whole of `lib/api.ts` answered inside the browser: same calls, same results and same errors as the Python server. */
import { ApiError } from '../lib/errors'
import type { Api } from '../lib/api'
import type {
  Capabilities, CoachMessage, HistoryItem, ProfileContext, Report, ReportResponse, ServerSettings, SessionConfig, SessionView,
} from '../lib/types'
import { BANK_VERSION } from './bank'
import { detectIntent, localReply, type SavedReport } from './coach'
import { extract } from './documents'
import {
  createSession, iso, MAX_ANSWER_CHARS, notFound, requestHint, saveDraft, sessionView, setPaused, skipTurn, submitAnswer,
  type Env, type StoredSession, type TelemetryBucket,
} from './interview'
import { collapse, compare, head, len, round, sha1, strip } from './py'
import { buildReport, toMarkdown } from './reports'
import { COACH_CAPABILITY, RULES } from './rules'
import { RECENT_WINDOW } from './selection'
import type { DocStore, Tx } from './store'

export interface LocalEnv extends Env {
  /** The storage of one profile. */
  store(profile: string): DocStore
  profile(): string
  setProfile(id: string): void
  /** The profile is a signed-in account rather than one of several people sharing this browser. */
  account?: boolean
  /** Text that isn't submitted yet stays in this browser (useInterview keeps it) instead of being saved each time. */
  localDrafts?: boolean
}

/** What lists, charts and question choice need from every interview, in one document, so they don't read every answer. */
interface Entry extends Pick<StoredSession, 'id' | 'title' | 'status' | 'config' | 'rubric_version' | 'created_at' | 'updated_at' | 'result'> {
  length: number
  question_ids: string[]
}
interface Index { id: string; sessions: Entry[] }
interface StoredReport { id: string; report: Report }
interface StoredTelemetry { id: string; buckets: TelemetryBucket[] }
interface StoredMessage extends Omit<CoachMessage, 'created_at'> { created_at: number; key: string; session_ids: string[] }
interface StoredThread { id: string; title: string; session_ids: string[]; updated_at: number; messages: StoredMessage[] }
interface StoredProfile { id: string; context?: ProfileContext; settings?: ServerSettings }
interface ProfileList { id: string; profiles: { id: string; display_name: string }[] }

const DEFAULT_PROFILE = 'prof_default'
/** Holds the list of profiles, apart from any profile's own data. */
const SHARED = '_shared'
const COLLECTIONS = ['sessions', 'reports', 'telemetry', 'threads'] as const

const noContext = (): ProfileContext => ({ target_role: '', skills: [], projects: [], jd_requirements: [], confirmed: false })
const defaultSettings = (): ServerSettings => ({ processing_mode: 'local', cloud_consent: { granted: false, categories: [], granted_at: null },
  personalised_cache: false, presence_metrics_consent: false })
const byNewest = (a: Entry, b: Entry) => b.created_at - a.created_at
/** Unfinished interviews to look through for the one to continue. */
const MAX_OPEN = 10

const entryOf = (s: StoredSession): Entry => ({
  id: s.id, title: s.title, status: s.status, config: s.config, rubric_version: s.rubric_version, created_at: s.created_at,
  updated_at: s.updated_at, result: s.result, length: s.order.length, question_ids: [...new Set(s.turns.map((t) => t.question_id))],
})

// ------------------------------------------------------------------- validation

const invalid = (field: string, message: string): ApiError =>
  new ApiError(422, 'VALIDATION_ERROR', 'Some fields are invalid.', 'Correct the highlighted fields and try again.', [{ field, message }])

function text(value: string, field: string, max: number, min = 0): string {
  const v = strip(value)
  if (len(v) > max) throw invalid(field, `String should have at most ${max} characters`)
  if (len(v) < min) throw invalid(field, `String should have at least ${min} character${min === 1 ? '' : 's'}`)
  return v
}
function atMost<T>(list: T[], field: string, max: number): T[] {
  if (list.length > max) throw invalid(field, `List should have at most ${max} items`)
  return list
}

function cleanConfig(c: SessionConfig): SessionConfig {
  const custom = c.role === 'custom' ? text(c.custom_role_title ?? '', 'config.custom_role_title', 60, 1) : null
  return { ...c, custom_role_title: custom }
}

function cleanContext(c: ProfileContext): ProfileContext {
  const items = (list: string[], field: string, max: number) => {
    const seen = new Map<string, string>()
    for (const s of atMost(list, field, max).map((x) => head(collapse(x), 80))) if (s && !seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s)
    return [...seen.values()]
  }
  return {
    target_role: text(c.target_role, 'target_role', 80),
    skills: items(c.skills, 'skills', 40),
    projects: atMost(c.projects, 'projects', 12).map((p, i) =>
      ({ name: text(p.name, `projects.${i}.name`, 80, 1), summary: text(p.summary, `projects.${i}.summary`, 300) })),
    jd_requirements: items(c.jd_requirements, 'jd_requirements', 30),
    confirmed: c.confirmed,
  }
}

// -------------------------------------------------------------------------- api

export function createLocalApi(env: LocalEnv): Api {
  const shared = () => env.store(SHARED)
  const profiles = async () => (await shared().get<ProfileList>('app', 'profiles'))?.profiles ?? []

  /** The active profile's storage. */
  async function mine(): Promise<DocStore> {
    const id = env.profile()
    if (!env.account && id !== DEFAULT_PROFILE && !(await profiles()).some((p) => p.id === id)) {
      env.setProfile(DEFAULT_PROFILE)
      throw new ApiError(404, 'PROFILE_NOT_FOUND', 'The active profile no longer exists.', 'Reload the app; it will switch to the default profile.')
    }
    return env.store(id)
  }
  const me = async (t: DocStore | Tx): Promise<StoredProfile> => (await t.get<StoredProfile>('app', 'me')) ?? { id: 'me' }

  async function sessionIn(t: DocStore | Tx, id: string): Promise<StoredSession> {
    const s = await t.get<StoredSession>('sessions', id)
    if (!s) throw notFound('Interview')
    return s
  }
  /** Loads an interview, changes it and saves it in one step, so two tabs can't overwrite each other. */
  async function change<T>(id: string, run: (s: StoredSession, t: Tx) => T | Promise<T>): Promise<{ s: StoredSession; value: T }> {
    return (await mine()).tx(async (t) => {
      const s = await sessionIn(t, id)
      const value = await run(s, t)
      t.put('sessions', s)
      return { s, value }
    })
  }
  const changed = async (id: string, run: (s: StoredSession) => void): Promise<SessionView> => sessionView((await change(id, run)).s)

  const index = async (t: DocStore | Tx): Promise<Entry[]> => (await t.get<Index>('app', 'index'))?.sessions ?? []
  const putIndex = (t: Tx, sessions: Entry[]) => t.put('app', { id: 'index', sessions } as Index)
  const listed = (sessions: Entry[], s: StoredSession): Entry[] => [...sessions.filter((e) => e.id !== s.id), entryOf(s)]
  const paused = (id: string, on: boolean): Promise<SessionView> => mine().then((store) => store.tx(async (t) => {
    const s = await sessionIn(t, id)
    const sessions = await index(t)
    setPaused(env, s, on)
    t.put('sessions', s)
    putIndex(t, listed(sessions, s))
    return sessionView(s)
  }))

  async function reportIn(store: DocStore, id: string, message: string, recovery = 'Finish the interview first.', status = 404): Promise<Report> {
    const r = await store.get<StoredReport>('reports', id)
    if (!r) throw new ApiError(status, 'REPORT_NOT_READY', message, recovery)
    return r.report
  }
  const response = (report: Report): ReportResponse => ({ report, enrichment: null, status: report.summary.status })
  async function threadIn(t: DocStore | Tx, id: string): Promise<StoredThread> {
    const th = await t.get<StoredThread>('threads', id)
    if (!th) throw notFound('Coaching thread')
    return th
  }
  const messageView = (m: StoredMessage): CoachMessage =>
    ({ id: m.id, role: m.role, content: m.content, source: m.source, created_at: iso(m.created_at), citations: m.citations, actions: m.actions })

  return {
    // ---------------------------------------------------------------- app and profile
    health: async () => ({ status: 'ok', version: __APP_VERSION__, schema_version: 1, schema_head: 1 }),
    capabilities: async (): Promise<Capabilities> => ({
      policy: RULES.policy, processing_mode: 'local', active_feedback_source: 'local-rules', providers: [], ollama_enabled: false,
      gemini_configured: false, rubric_version: RULES.rubric_version, bank_version: BANK_VERSION, roles: RULES.role_labels,
      limits: { max_upload_bytes: 5 * 1024 * 1024, max_pdf_pages: 12, max_answer_chars: MAX_ANSWER_CHARS },
    }),
    rubrics: async () => ({ version: RULES.rubric_version, rubrics: RULES.rubrics, scoring: RULES.scoring_note }),
    usage: async () => ({}),
    settings: async () => (await me(await mine())).settings ?? defaultSettings(),
    saveSettings: async (next) => {
      if (next.processing_mode === 'cloud') {
        throw new ApiError(422, 'CLOUD_NOT_CONFIGURED', 'No cloud provider is configured on this computer.',
          'Add a Gemini key and model to backend/.env (see README), restart, then try again.')
      }
      if (next.processing_mode === 'local_llm') {
        throw new ApiError(422, 'OLLAMA_NOT_ENABLED', 'Local model support is not enabled.',
          'Set NEUROCV_OLLAMA_ENABLED=true and NEUROCV_OLLAMA_MODEL in backend/.env, then restart.')
      }
      return (await mine()).tx(async (t) => {
        const p = await me(t)
        const { granted, categories, granted_at } = next.cloud_consent
        const isNew = granted && !p.settings?.cloud_consent.granted
        const settings: ServerSettings = { ...next, cloud_consent: granted
          ? { granted, categories, granted_at: isNew ? iso(env.now()) : granted_at } : { granted: false, categories: [], granted_at: null } }
        t.put('app', { ...p, settings })
        return settings
      })
    },
    profiles: async () => ({ profiles: [{ id: DEFAULT_PROFILE, display_name: 'Me', is_default: true },
      ...(await profiles()).map((p) => ({ ...p, is_default: false }))] }),
    createProfile: async (name) => {
      const p = { id: env.id('prof'), display_name: text(name, 'display_name', 60, 1) }
      await shared().tx(async (t) => {
        const list = (await t.get<ProfileList>('app', 'profiles'))?.profiles ?? []
        t.put('app', { id: 'profiles', profiles: [...list, p] } as ProfileList)
      })
      return p
    },
    context: async () => (await me(await mine())).context ?? noContext(),
    saveContext: async (c) => {
      const context = cleanContext(c)
      await (await mine()).tx(async (t) => t.put('app', { ...(await me(t)), context } as StoredProfile))
      return context
    },
    clearContext: async () => {
      await (await mine()).tx(async (t) => t.put('app', { ...(await me(t)), context: undefined } as StoredProfile))
      return { cleared: true }
    },
    extract,

    // --------------------------------------------------------------------- interview
    createSession: async (config, key) => {
      const cfg = cleanConfig(config)
      const store = await mine()
      // The id comes from the request's key, so a double click opens the same interview instead of a second one.
      const id = `ses_${sha1(`${env.profile()} ${key}`).slice(0, 20)}`
      const recent = new Map<string, number>()
      ;(await index(store)).sort(byNewest).slice(0, RECENT_WINDOW).forEach((s, age) => {
        for (const q of s.question_ids) if (!recent.has(q)) recent.set(q, age)
      })
      return sessionView(await store.tx(async (t) => {
        const existing = await t.get<StoredSession>('sessions', id)
        if (existing) return existing
        const sessions = await index(t)
        const s = createSession(env, id, cfg, (await me(t)).context ?? null, recent)
        t.put('sessions', s)
        putIndex(t, listed(sessions, s))
        return s
      }))
    },
    resumable: async () => {
      const store = await mine()
      const open = (await index(store)).filter((e) => e.status !== 'completed').sort((a, b) => b.updated_at - a.updated_at).slice(0, MAX_OPEN)
      const loaded = await Promise.all(open.map((e) => store.get<StoredSession>('sessions', e.id)))
      const [s] = loaded.flatMap((x) => x ?? []).sort((a, b) => b.updated_at - a.updated_at)
      return { session: s ? sessionView(s) : null }
    },
    session: async (id) => sessionView(await sessionIn(await mine(), id)),
    answer: (id, turn, body) => changed(id, (s) => submitAnswer(env, s, turn, body)),
    skip: (id, turn, key) => changed(id, (s) => skipTurn(env, s, turn, key)),
    hint: async (id, turn) => ({ hints: (await change(id, (s) => requestHint(s, turn))).value }),
    draft: async (id, turn, draft, revision) => env.localDrafts ? { saved: true, revision } : (await change(id, (s) => saveDraft(s, turn, draft, revision))).value,
    pause: (id) => paused(id, true),
    resume: (id) => paused(id, false),
    telemetry: async (id, turnId, buckets) => (await mine()).tx(async (t) => {
      const s = await sessionIn(t, id)
      if (!(await me(t)).settings?.presence_metrics_consent) {
        throw new ApiError(403, 'CONSENT_REQUIRED', 'Presence summaries are not saved without your consent.',
          'Enable presence summaries in Settings → Privacy, or continue without them.')
      }
      if (s.status === 'completed') {
        throw new ApiError(409, 'SESSION_COMPLETED', 'This interview is finished.', 'Telemetry is only accepted during a session.')
      }
      if (!s.turns.some((x) => x.id === turnId)) throw new ApiError(422, 'BAD_TURN', 'Unknown question for telemetry.', 'Reload the interview.')
      const saved = (await t.get<StoredTelemetry>('telemetry', id)) ?? { id, buckets: [] }
      for (const b of buckets) {
        const next = { turn_id: turnId, ...b }
        const at = saved.buckets.findIndex((x) => x.turn_id === turnId && x.start_ms === b.start_ms)
        if (at < 0) saved.buckets.push(next)
        else saved.buckets[at] = next
      }
      t.put('telemetry', saved)
      return { saved: buckets.length }
    }),

    // ----------------------------------------------------------------------- reports
    finish: async (id) => (await mine()).tx(async (t) => {
      const s = await sessionIn(t, id)
      const existing = await t.get<StoredReport>('reports', id)
      if (existing) return response(existing.report)
      const telemetry = await t.get<StoredTelemetry>('telemetry', id)
      const sessions = await index(t)
      const now = env.now()
      s.status = 'completed'
      s.updated_at = now
      // A question still open was never answered.
      for (const x of s.turns) if (x.status === 'asked') x.status = x.kind === 'primary' ? 'pending' : 'skipped'
      const report = buildReport(s, telemetry?.buckets ?? [], now)
      const { status, overall, dimensions } = report.summary
      s.result = { status, overall, rubric_version: s.rubric_version, dimensions: Object.fromEntries(dimensions.map((d) => [d.key, d.average])) }
      t.put('sessions', s)
      t.put('reports', { id, report } as StoredReport)
      putIndex(t, listed(sessions, s))
      return response(report)
    }),
    report: async (id) => {
      const store = await mine()
      await sessionIn(store, id)
      return response(await reportIn(store, id, 'This interview has no report yet.', 'Finish the interview to generate it.'))
    },
    enrich: async (id) => {
      const store = await mine()
      await sessionIn(store, id)
      await reportIn(store, id, 'Finish the interview first.', 'Finish the interview to generate a report.')
      return { enrichment: null, source: 'local', message: 'No optional model is enabled. Your local feedback is complete.' }
    },
    exportFile: async (id, format) => {
      const store = await mine()
      await sessionIn(store, id)
      const report = await reportIn(store, id, 'Finish the interview to export it.')
      return format === 'md' ? toMarkdown(report) : { format: 'neurocv-report', report, enrichment: null }
    },
    deleteSession: async (id) => {
      const store = await mine()
      const threads = (await store.all<StoredThread>('threads')).map((x) => x.id)
      return store.tx(async (t) => {
        const s = await t.get<StoredSession>('sessions', id)
        if (!s) throw new ApiError(404, 'NOT_FOUND', 'Interview was not found.', 'It may already be deleted.')
        const telemetry = await t.get<StoredTelemetry>('telemetry', id)
        const sessions = await index(t)
        // Unlink the interview from coaching threads and drop messages that cite it or were built from it.
        const linked: StoredThread[] = []
        let messages = 0
        for (const tid of threads) {
          const th = await t.get<StoredThread>('threads', tid)
          if (!th) continue
          const keep = th.messages.filter((m) => !m.session_ids.includes(id))
          messages += th.messages.length - keep.length
          linked.push({ ...th, session_ids: th.session_ids.filter((x) => x !== id), messages: keep })
        }
        linked.forEach((th) => t.put('threads', th))
        for (const coll of ['sessions', 'reports', 'telemetry'] as const) t.del(coll, id)
        putIndex(t, sessions.filter((e) => e.id !== id))
        return { deleted: { turns: s.turns.length, telemetry: telemetry?.buckets.length ?? 0, reports: s.result ? 1 : 0, coach_messages: messages, sessions: 1 } }
      })
    },
    clearAll: async () => {
      const store = await mine()
      const [sessions, telemetry, threads] = await Promise.all([store.all<StoredSession>('sessions'), store.all<StoredTelemetry>('telemetry'),
        store.all<StoredThread>('threads')])
      const ids = await Promise.all(COLLECTIONS.map(async (coll) => [coll, (await store.all(coll)).map((d) => d.id)] as const))
      // In portions, because databases limit how much one change may touch. The list goes last: if this is interrupted,
      // what is left is still visible and can be deleted again.
      const all = ids.flatMap(([coll, list]) => list.map((id) => [coll, id] as const))
      for (let i = 0; i < all.length; i += 200) await store.tx(async (t) => all.slice(i, i + 200).forEach(([coll, id]) => t.del(coll, id)))
      await store.tx(async (t) => {
        t.del('app', 'index')
        t.del('app', 'me')
      })
      const count = <T>(list: T[], n: (x: T) => number) => list.reduce((a, x) => a + n(x), 0)
      return {
        deleted: {
          sessions: sessions.length,
          ...(sessions.length ? { turns: count(sessions, (s) => s.turns.length), telemetry: count(telemetry, (x) => x.buckets.length),
            reports: count(sessions, (s) => (s.result ? 1 : 0)) } : {}),
          ...(threads.length ? { coach_messages: count(threads, (x) => x.messages.length) } : {}),
          coach_threads: threads.length,
        },
        note: 'Local data for this profile was deleted. Files you exported earlier and any text previously sent to an external provider are '
          + "outside this app's control.",
      }
    },

    // ----------------------------------------------------------------------- history
    history: async (params) => {
      const { q, role, mode, status } = params
      const limit = Number(params.limit ?? 20)
      const offset = Number(params.offset ?? 0)
      const rows = (await index(await mine())).filter((s) =>
        (!q || s.title.toLowerCase().includes(String(q).toLowerCase())) && (!role || s.config.role === role)
        && (!mode || s.config.mode === mode) && (!status || s.status === status)).sort(byNewest)
      const items = rows.slice(offset, offset + limit).map((s): HistoryItem => ({
        id: s.id, title: s.title, status: s.status, created_at: iso(s.created_at), role: s.config.role, mode: s.config.mode,
        practice: s.config.practice, length: s.length, rubric_version: s.rubric_version, report_status: s.result?.status ?? null,
        overall: s.result?.overall ?? null,
      }))
      return { items, total: rows.length, limit, offset }
    },
    progress: async () => {
      const points = (await index(await mine())).sort(byNewest).filter((s) => s.result).slice(0, 100).reverse()
        .map((s) => ({ session_id: s.id, title: s.title, date: iso(s.created_at), mode: s.config.mode, ...s.result! }))
      const versions = [...new Set(points.map((p) => p.rubric_version))].sort(compare)
      return { points, rubric_versions: versions,
        note: versions.length > 1 ? 'Scores from different rubric versions are not directly comparable.' : null }
    },
    compare: async (a, b) => {
      const store = await mine()
      const load = async (id: string) => {
        const s = await sessionIn(store, id)
        const { summary, rubric_version } = await reportIn(store, id, 'Both interviews need a report to compare.', undefined, 409)
        return { s, summary, rubric_version, dims: new Map(summary.dimensions.map((d) => [d.key, d])) }
      }
      const x = await load(a)
      const y = await load(b)
      const warnings: string[] = []
      if (x.rubric_version !== y.rubric_version) {
        warnings.push(`Rubric changed (${x.rubric_version} → ${y.rubric_version}); differences may reflect scoring changes.`)
      }
      if (x.s.config.mode !== y.s.config.mode) warnings.push('Different interview modes; only shared dimensions are directly comparable.')
      if (x.s.config.role !== y.s.config.role) warnings.push('Different roles; question pools differ.')
      const side = ({ s, summary, rubric_version }: typeof x) => ({ id: s.id, title: s.title, date: iso(s.created_at), overall: summary.overall,
        status: summary.status, rubric_version, mode: s.config.mode })
      const delta = (p: number | null | undefined, q: number | null | undefined, digits: number) =>
        (p === null || p === undefined || q === null || q === undefined ? null : round(q - p, digits))
      return {
        a: side(x), b: side(y), overall_delta: delta(x.summary.overall, y.summary.overall, 1), warnings,
        dimensions: [...new Set([...x.dims.keys(), ...y.dims.keys()])].sort(compare).map((key) => {
          const p = x.dims.get(key)
          const q = y.dims.get(key)
          return { key, label: (p ?? q)!.label, a: p?.average ?? null, b: q?.average ?? null, delta: delta(p?.average, q?.average, 2) }
        }),
      }
    },

    // ------------------------------------------------------------------------- voice
    // The natural voices still need the PC version, so the app falls back to the browser's own voice.
    voiceStatus: async () => ({ available: false, voices: [], shapes: [], max_chars: 0 }),
    prepareVoice: async () => ({ ready: false }),
    speech: async () => { throw new ApiError(503, 'VOICE_UNAVAILABLE', "The interviewer's natural voice isn't available here.", 'The browser voice is used instead.') },

    // ------------------------------------------------------------------------- coach
    threads: async () => ({
      threads: (await (await mine()).all<StoredThread>('threads')).sort((a, b) => b.updated_at - a.updated_at)
        .map((t) => ({ id: t.id, title: t.title, session_ids: t.session_ids, updated_at: iso(t.updated_at) })),
      capability: COACH_CAPABILITY,
    }),
    createThread: async (session_ids, title = 'Coaching') => {
      const store = await mine()
      for (const id of atMost(session_ids, 'session_ids', 10)) await sessionIn(store, id)
      const t: StoredThread = { id: env.id('thr'), title: text(title, 'title', 120) || 'Coaching', session_ids, updated_at: env.now(), messages: [] }
      await store.tx(async (tx) => tx.put('threads', t))
      return { id: t.id, title: t.title, session_ids, messages: [] }
    },
    thread: async (id) => {
      const t = await threadIn(await mine(), id)
      return { id: t.id, title: t.title, session_ids: t.session_ids, messages: t.messages.map(messageView) }
    },
    deleteThread: async (id) => (await mine()).tx(async (t) => {
      await threadIn(t, id)
      t.del('threads', id)
      return { deleted: true }
    }),
    sendCoach: async (id, body) => {
      const store = await mine()
      const thread = await threadIn(store, id)
      const pair = (t: StoredThread) => {
        const [user, coach] = (['user', 'coach'] as const).map((role) => t.messages.find((m) => m.key === body.idempotency_key && m.role === role))
        return user ? { user: messageView(user), coach: coach ? messageView(coach) : null } : null
      }
      const sent = pair(thread)
      if (sent) return sent
      const asked = text(body.text, 'text', 4000)
      if (body.action === 'ask' && !asked) {
        throw new ApiError(422, 'EMPTY_MESSAGE', 'Type a question for the coach.', 'Write a question or choose a coaching action.')
      }
      const ids = [...new Set(body.session_ids?.length ? atMost(body.session_ids, 'session_ids', 10) : thread.session_ids)]
      const saved = async (session: SavedReport['session']): Promise<SavedReport[]> => {
        const r = await store.get<StoredReport>('reports', session.id)
        return r ? [{ session, report: r.report }] : []
      }
      const reports: SavedReport[] = []
      for (const sid of ids) reports.push(...await saved(await sessionIn(store, sid)))
      const fromHistory = body.action === 'micro_drill' || body.action === 'study_plan' || (body.action === 'ask' && detectIntent(asked))
      if (!ids.length && fromHistory) {
        const latest = (await index(store)).filter((s) => s.result).sort(byNewest).slice(0, 10).reverse()
        for (const s of latest) reports.push(...await saved(s))
      }
      const reply = localReply(body.action, asked, body.turn_ref ?? null, (await me(store)).context ?? noContext(), reports)
      const now = env.now()
      const about = [...new Set([...reply.citations.flatMap((c) => c.session_id ?? []), ...ids])]
      const message = (role: CoachMessage['role'], m: Pick<StoredMessage, 'content' | 'citations' | 'actions'>): StoredMessage =>
        ({ id: env.id('msg'), role, source: 'local', created_at: now, key: body.idempotency_key, session_ids: about, ...m })
      return store.tx(async (t) => {
        const latest = await threadIn(t, id)
        const already = pair(latest)
        if (already) return already
        latest.messages.push(message('user', { content: asked || `[${body.action.replaceAll('_', ' ')}]`, citations: [], actions: [] }),
          message('coach', reply))
        latest.updated_at = now
        if (len(latest.title) <= 10 && asked) latest.title = head(asked, 60)
        t.put('threads', latest)
        return pair(latest)!
      })
    },
  }
}
