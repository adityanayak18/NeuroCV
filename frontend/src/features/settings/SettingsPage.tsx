import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Activity, ArrowLeft, Database, Eye, Palette, Server, ShieldCheck, Trash2, UserRound, Users } from 'lucide-react'
import { activeProfile, api, ApiError, setActiveProfile } from '../../lib/api'
import { usePrefs, type Prefs } from '../../lib/prefs'
import { clearPrivateStore } from '../../lib/storage'
import { useAsync } from '../../lib/useAsync'
import { dateTime } from '../../lib/format'
import type { ServerSettings } from '../../lib/types'
import { sceneBus } from '../../studio/sceneBus'
import { blocked } from '../../lib/networkGuard'
import { modelAvailability, modelCached, removeModelCache, type ModelAvailability } from '../../adapters/dictation/modelEngine'
import { Alert, Badge, Button, Card, PageHeader, Segmented, Spinner, Toggle } from '../../components/ui'
import { InterviewerPicker } from '../interview/InterviewerPicker'
import { ConfirmDialog, Dialog, useToast } from '../../components/overlays'
import { ONLINE, SERVERLESS } from '../../lib/edition'

const AccountSection = import.meta.env.MODE === 'online' ? lazy(() => import('../../online/AccountSection')) : () => null
const VOICES = SERVERLESS ? 'The voices are recordings; anything not recorded uses your browser’s own voice.'
  : 'Voices run on the computer running NeuroCV; if they aren’t installed, your browser’s own voice is used.'

type Category = ServerSettings['cloud_consent']['categories'][number]
const CATEGORIES: { key: Category; label: string; detail: string }[] = [
  { key: 'question_text', label: 'Question text', detail: 'The interview questions from the local bank.' },
  { key: 'answer_text', label: 'Your typed or transcribed answers', detail: 'Redacted for emails, phone numbers and links before sending.' },
  { key: 'feedback_summary', label: 'Local feedback summary', detail: 'Rubric grades and notes produced on this computer.' },
  { key: 'confirmed_context', label: 'Confirmed resume / JD facts', detail: 'Only the facts you confirmed, never the original file.' },
]

const LICENSES: [string, string][] = [
  ['React, React Router, Vite, Vitest', 'MIT'], ['Tailwind CSS, Motion', 'MIT'], ['Three.js, React Three Fiber, Drei', 'MIT'],
  ['Lucide icons', 'ISC'], ['Inter, Fraunces (Fontsource)', 'SIL OFL 1.1'], ['MediaPipe Tasks Vision + Face Landmarker model', 'Apache-2.0'],
  ['Interviewer characters: Microsoft Rocketbox', 'MIT'], ['Interviewer voice: Kokoro-82M, Misaki dictionaries', 'Apache-2.0'], ['ONNX Runtime', 'MIT'],
  ...(SERVERLESS ? [['PDF.js', 'Apache-2.0'], ['Firebase SDK', 'Apache-2.0']] as [string, string][]
    : [['FastAPI, Pydantic, SQLAlchemy, Uvicorn, HTTPX', 'MIT / BSD'], ['pypdf', 'BSD-3-Clause'], ['google-genai SDK (optional)', 'Apache-2.0']] as [string, string][]),
]

function Section({ icon, title, children, id }: { icon: ReactNode; title: string; children: ReactNode; id: string }) {
  return (
    <Card aria-labelledby={id}>
      <h2 id={id} className="flex items-center gap-2 font-display text-xl"><span className="text-accent" aria-hidden>{icon}</span>{title}</h2>
      <div className="mt-4 space-y-4">{children}</div>
    </Card>
  )
}

/** Status of NeuroCV's on-device speech model in this browser, with a way to free the space. */
function SpeechModelRow() {
  const [avail, setAvail] = useState<ModelAvailability | null>(null)
  const [cached, setCached] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    void modelAvailability().then((a) => alive && setAvail(a))
    void modelCached().then((c) => alive && setCached(c))
    return () => { alive = false }
  }, [])
  const remove = async () => {
    setBusy(true)
    try { await removeModelCache(); setCached(await modelCached()) } finally { setBusy(false) }
  }
  const status = avail === null || cached === null ? 'Checking…'
    : avail === 'unsupported' ? 'This browser can’t run it.'
      : avail === 'missing' ? (SERVERLESS ? 'It couldn’t be found. Reload the page.' : 'Not installed on this computer. Run scripts\\setup.ps1 to add it.')
        : cached ? 'Downloaded in this browser (about 45 MB). Works offline.'
          : 'Downloads once (about 45 MB) the first time you dictate.'
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium">On-device speech model</p>
        <p className="text-xs text-muted">Turns your voice into text inside this browser. Audio never leaves this device. {status}</p>
      </div>
      {cached && <Button size="sm" onClick={remove} busy={busy}>Remove from this browser</Button>}
    </div>
  )
}

function ConsentDialog({ open, onClose, initial, onSave }: { open: boolean; onClose: () => void; initial: Category[]; onSave: (c: Category[]) => Promise<void> }) {
  const [cats, setCats] = useState<Category[]>(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) setCats(initial.length ? initial : ['question_text', 'answer_text', 'feedback_summary']) }, [open, initial])
  const toggle = (c: Category) => setCats((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))
  return (
    <Dialog open={open} onClose={onClose} title="Allow cloud processing?"
      actions={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!cats.length} onClick={async () => { setBusy(true); try { await onSave(cats) } finally { setBusy(false) } }}>I consent</Button>
      </>}>
      <p className="text-sm">Optional enhanced feedback is sent to the Gemini API configured on this computer, under your own key and Google’s terms. Raw audio, camera frames and files are never sent. Local scoring always stays the source of your score.</p>
      <fieldset className="mt-4 space-y-2">
        <legend className="text-sm font-medium">What may be sent</legend>
        {CATEGORIES.map((c) => (
          <label key={c.key} className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4" checked={cats.includes(c.key)} onChange={() => toggle(c.key)} />
            <span><span className="font-medium">{c.label}</span><span className="block text-xs text-muted">{c.detail}</span></span>
          </label>
        ))}
      </fieldset>
      <p className="mt-3 text-xs text-muted">You can revoke consent at any time; NeuroCV then returns to local processing immediately.</p>
    </Dialog>
  )
}

export default function SettingsPage() {
  const { prefs, set } = usePrefs()
  const toast = useToast()
  const server = useAsync(() => api.settings(), [])
  const caps = useAsync(() => api.capabilities(), [])
  const health = useAsync(() => api.health(), [])
  const profiles = useAsync(() => api.profiles(), [])
  const [usage, setUsage] = useState<Record<string, unknown>>()
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<ApiError | null>(null)
  const [consentOpen, setConsentOpen] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [newProfile, setNewProfile] = useState('')
  const [fps, setFps] = useState(sceneBus.perf)
  const location = useLocation()
  const returnTo = (location.state as { from?: string } | null)?.from

  useEffect(() => {
    if (!location.hash) return
    const el = document.getElementById(location.hash.slice(1))
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }))
  }, [location.hash])

  useEffect(() => { api.usage().then(setUsage).catch(() => undefined) }, [])
  useEffect(() => { const t = setInterval(() => setFps({ ...sceneBus.perf }), 1000); return () => clearInterval(t) }, [])

  const s = server.data
  const save = async (next: ServerSettings) => {
    setSaving(true)
    setErr(null)
    try {
      server.setData(await api.saveSettings(next))
      caps.reload()
      toast('Settings saved.', 'ok')
      return true
    } catch (e) {
      setErr(e as ApiError)
      return false
    } finally {
      setSaving(false)
    }
  }

  const setMode = (mode: ServerSettings['processing_mode']) => {
    if (!s) return
    if (mode === 'cloud' && !s.cloud_consent.granted) { setConsentOpen(true); return }
    void save({ ...s, processing_mode: mode })
  }

  const clearAll = async () => {
    setClearing(true)
    try {
      const r = await api.clearAll()
      clearPrivateStore()
      setClearOpen(false)
      toast(`All interview data deleted (${Object.values(r.deleted).reduce((a, b) => a + b, 0)} records).`, 'ok')
      server.reload()
    } catch (e) {
      toast((e as ApiError).message, 'error')
    } finally {
      setClearing(false)
    }
  }

  const addProfile = async () => {
    try {
      const p = await api.createProfile(newProfile.trim())
      setNewProfile('')
      profiles.reload()
      toast(`Profile “${p.display_name}” created.`, 'ok')
    } catch (e) {
      toast((e as ApiError).message, 'error')
    }
  }

  const switchProfile = (id: string) => {
    setActiveProfile(id)
    window.location.assign('/')
  }

  const providers = caps.data?.providers ?? []
  const p = <K extends keyof Prefs>(k: K) => (v: Prefs[K]) => set({ [k]: v } as Partial<Prefs>)
  const cloudUsage = usage?.cloud_requests_estimate as Record<string, { day: number; minute: number }> | undefined
  const budgets = usage?.budgets as { daily: number; per_minute: number } | undefined

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader kicker="Settings" title="Preferences and privacy">{ONLINE ? 'Display settings stay in this browser. Everything else is in your account.' : `Everything here is stored ${SERVERLESS ? 'in this browser' : 'on this computer'}.`}</PageHeader>
      {err && <Alert tone="error" title={err.message}>{err.recovery}</Alert>}

      <Section id="s-look" icon={<Palette className="size-5" />} title="Appearance and comfort">
        <Segmented label="Theme" value={prefs.theme} onChange={p('theme')}
          options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        <Segmented label="Motion" value={prefs.motion} onChange={p('motion')}
          options={[{ value: 'system', label: 'Follow system' }, { value: 'reduced', label: 'Reduced' }, { value: 'full', label: 'Full' }]} />
        <Segmented label="Contrast" value={prefs.contrast} onChange={p('contrast')} options={[{ value: 'normal', label: 'Standard' }, { value: 'high', label: 'High contrast' }]} />
        <div className="divide-y divide-line">
          <Toggle label="Battery saver" checked={prefs.batterySaver} onChange={p('batterySaver')} description="Shows a still picture of the interviewer and slows camera sampling." />
          <Toggle label="Show elapsed time by default" checked={prefs.showElapsed} onChange={p('showElapsed')} />
        </div>
      </Section>

      <Section id="s-interviewer" icon={<UserRound className="size-5" />} title="Interviewer">
        <InterviewerPicker />
        <Segmented label="Picture quality" value={prefs.quality} onChange={p('quality')}
          options={[{ value: 'auto', label: 'Auto', hint: 'Adapts to this device' }, { value: 'high', label: 'High' }, { value: 'low', label: 'Low' }, { value: '2d', label: 'Still picture', hint: 'No 3D' }]} />
        <Toggle label="Ask questions out loud" checked={prefs.voiceOutput} onChange={p('voiceOutput')} description={`The question is always shown as text too. ${VOICES}`} />
      </Section>

      <Section id="s-privacy" icon={<ShieldCheck className="size-5" />} title="Privacy">
        {returnTo?.startsWith('/interview/') && (
          <Link to={returnTo} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-4 hover:underline">
            <ArrowLeft className="size-4" aria-hidden />Back to your interview
          </Link>
        )}
        <div className="divide-y divide-line">
          <Toggle label="Strict local mode" checked={prefs.strictLocal} onChange={p('strictLocal')}
            description="Blocks browser features that may send audio or text off this device, such as cloud-backed speech recognition." />
          <Toggle label="Use my browser’s online speech recognition" checked={prefs.cloudSpeechOptIn} disabled={prefs.strictLocal} onChange={p('cloudSpeechOptIn')}
            description={prefs.strictLocal ? 'Turn off strict local mode first.'
              : 'Instead of the on-device model. Often more accurate and shows words as you speak, but your browser sends dictated audio to its maker (Google, Microsoft or Apple).'} />
          <SpeechModelRow />
          {s && <Toggle label="Save presence summaries" checked={s.presence_metrics_consent} disabled={saving}
            onChange={(v) => save({ ...s, presence_metrics_consent: v })}
            description="Stores per-question ratios (face in frame, centred, lighting) — never frames, video or landmarks. Never affects scores." />}
          {s && !SERVERLESS && <Toggle label="Cache personalised model responses" checked={s.personalised_cache} disabled={saving}
            onChange={(v) => save({ ...s, personalised_cache: v })}
            description="Off by default. Turning it off deletes cached responses that contain your answers." />}
        </div>
        <p className="flex items-start gap-2 text-xs text-muted"><Database className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {ONLINE ? <>Interviews and reports are stored in your account (Google Firebase, Mumbai). Unsent drafts and display settings stay in this browser. Your voice, camera pictures and files are never uploaded. <a className="underline" href="/privacy">Privacy policy</a></>
            : SERVERLESS ? 'Everything is stored in this browser. Clearing its site data deletes your interviews.'
              : 'Interviews and reports are stored in a SQLite database under %LOCALAPPDATA%\\NeuroCV. Drafts and preferences live in this browser’s local storage. Nothing is uploaded unless you enable cloud processing below.'}</p>
      </Section>

      {!SERVERLESS && <Section id="s-ai" icon={<Server className="size-5" />} title="Feedback engine">
        {server.loading || caps.loading ? <Spinner /> : s && (
          <>
            <Segmented label="Processing mode" value={s.processing_mode} onChange={setMode}
              options={[
                { value: 'local', label: 'Local rules', hint: 'Default · offline' },
                { value: 'local_llm', label: 'Local model', hint: caps.data?.ollama_enabled ? 'Ollama on this PC' : 'Not enabled' },
                { value: 'cloud', label: 'Cloud (opt-in)', hint: caps.data?.gemini_configured ? 'Gemini, your key' : 'Not configured' },
              ]} />
            <p className="text-sm">Active feedback source: <Badge tone="accent">{caps.data?.active_feedback_source}</Badge></p>
            <ul className="space-y-1.5 text-sm">
              {providers.map((pr) => (
                <li key={pr.name} className="flex flex-wrap items-center gap-2">
                  <Badge tone={pr.available ? 'ok' : 'muted'}>{pr.available ? 'Ready' : 'Unavailable'}</Badge>
                  <span className="font-medium">{pr.name}</span><span className="text-muted">{pr.model || '—'} · {pr.local ? 'on this computer' : 'cloud'}</span>
                  <span className="w-full text-xs text-muted sm:w-auto">{pr.detail}</span>
                </li>
              ))}
              {!providers.length && <li className="text-muted">No optional model providers are configured. Local rules give full scoring and coaching offline.</li>}
            </ul>
            <div className="rounded-xl border border-line p-3 text-sm">
              <p className="font-medium">Cloud consent: {s.cloud_consent.granted ? <Badge tone="violet">Granted</Badge> : <Badge>Not granted</Badge>}</p>
              {s.cloud_consent.granted && <p className="mt-1 text-xs text-muted">Since {s.cloud_consent.granted_at ? dateTime(s.cloud_consent.granted_at) : '—'} for: {s.cloud_consent.categories.map((c) => CATEGORIES.find((x) => x.key === c)?.label ?? c).join(', ')}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {s.cloud_consent.granted
                  ? <Button size="sm" variant="danger" busy={saving} onClick={() => save({ ...s, cloud_consent: { granted: false, categories: [], granted_at: null } })}>Revoke consent</Button>
                  : <Button size="sm" disabled={!caps.data?.gemini_configured} onClick={() => setConsentOpen(true)}>Review and grant consent</Button>}
              </div>
              {!caps.data?.gemini_configured && <p className="mt-2 text-xs text-muted">To use Gemini, add your own key and model names to backend/.env (see README). Cloud request budgets default to zero.</p>}
            </div>
            {cloudUsage && budgets && (
              <p className="text-xs text-muted">Cloud requests today (local estimate): {Object.values(cloudUsage).reduce((a, b) => a + b.day, 0)} of a local budget of {budgets.daily}/day, {budgets.per_minute}/min.</p>
            )}
          </>
        )}
      </Section>}

      {ONLINE ? (
        <Section id="s-account" icon={<Users className="size-5" />} title="Your account">
          <Suspense fallback={<Spinner />}><AccountSection /></Suspense>
        </Section>
      ) : <Section id="s-profiles" icon={<Users className="size-5" />} title="Profiles">
        <p className="text-sm text-muted">Separate local profiles keep history and resume facts apart on a shared computer. They are not accounts and have no passwords.</p>
        <ul className="space-y-1">
          {(profiles.data?.profiles ?? []).map((pr) => (
            <li key={pr.id} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
              <span>{pr.display_name} {pr.id === activeProfile() && <Badge tone="accent">Active</Badge>}</span>
              {pr.id !== activeProfile() && <Button size="sm" variant="ghost" onClick={() => switchProfile(pr.id)}>Switch</Button>}
            </li>
          ))}
        </ul>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newProfile.trim()) void addProfile() }}>
          <label htmlFor="np" className="sr-only">New profile name</label>
          <input id="np" value={newProfile} maxLength={60} onChange={(e) => setNewProfile(e.target.value)} placeholder="New profile name"
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm" />
          <Button type="submit" disabled={!newProfile.trim()}>Add</Button>
        </form>
      </Section>}

      <Section id="s-data" icon={<Trash2 className="size-5" />} title="Your data">
        <p className="text-sm">Delete every interview, report, presence summary, coach conversation and resume fact {ONLINE ? 'in your account' : 'for the active profile'}, plus drafts stored in this browser. Display preferences are kept.</p>
        <Button variant="danger" onClick={() => setClearOpen(true)} icon={<Trash2 className="size-4" />}>Delete all my data</Button>
      </Section>

      <Section id="s-diag" icon={<Activity className="size-5" />} title="Diagnostics">
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {!SERVERLESS && <><div className="flex justify-between gap-2"><dt className="text-muted">Backend</dt><dd>{health.data ? `OK · v${health.data.version}` : health.error ? 'Unreachable' : '…'}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Database schema</dt><dd>{health.data ? `v${health.data.schema_version} / head v${health.data.schema_head}` : '—'}</dd></div></>}
          <div className="flex justify-between gap-2"><dt className="text-muted">Rubric · question bank</dt><dd>{caps.data ? `${caps.data.rubric_version} · ${caps.data.bank_version}` : '—'}</dd></div>
          {!ONLINE && <div className="flex justify-between gap-2"><dt className="text-muted">Build scope</dt><dd>{caps.data?.policy.build_scope ?? '—'}</dd></div>}
          <div className="flex justify-between gap-2"><dt className="text-muted">Interviewer renderer</dt><dd>{fps.mode === 'none' ? 'Not started this visit' : `${fps.mode.toUpperCase()} · ${fps.quality}${fps.reduced ? ' · reduced motion' : ''}`}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Last measured FPS</dt><dd className="tabular-nums">{fps.fps ? fps.fps : '—'}</dd></div>
          {fps.renderer && <div className="flex justify-between gap-2 sm:col-span-2"><dt className="text-muted">GPU</dt><dd className="truncate">{fps.renderer}</dd></div>}
          <div className="flex justify-between gap-2 sm:col-span-2"><dt className="text-muted">Off-device requests blocked this visit</dt>
            <dd className="tabular-nums" title={blocked.join(', ')}>{blocked.length}</dd></div>
        </dl>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium"><Eye className="mr-1 inline size-4" aria-hidden />Open-source licences</summary>
          <ul className="mt-2 space-y-1 text-muted">{LICENSES.map(([n, l]) => <li key={n}>{n} — {l}</li>)}</ul>
          <p className="mt-2 text-xs text-muted">{SERVERLESS ? <a className="underline" href="/licenses.md" target="_blank" rel="noreferrer">Full licence texts</a> : 'The full inventory is in docs/LICENSES.md in the project folder.'}</p>
        </details>
      </Section>

      {s && <ConsentDialog open={consentOpen} onClose={() => setConsentOpen(false)} initial={s.cloud_consent.categories}
        onSave={async (categories) => {
          const ok = await save({ ...s, processing_mode: caps.data?.gemini_configured ? 'cloud' : s.processing_mode,
            cloud_consent: { granted: true, categories, granted_at: null } })
          if (ok) setConsentOpen(false)
        }} />}
      <ConfirmDialog open={clearOpen} onClose={() => setClearOpen(false)} title={ONLINE ? 'Delete all your interview data?' : 'Delete all data for this profile?'} confirmLabel="Delete everything" busy={clearing} onConfirm={clearAll}
        body={<>This permanently deletes all interviews, reports, coach conversations and resume facts {ONLINE ? 'in your account. Your sign-in stays' : `for the active profile ${SERVERLESS ? 'in this browser' : 'on this computer'}`}. Exported files are not affected. This cannot be undone.</>} />
    </div>
  )
}
