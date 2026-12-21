import { useCallback, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, Pencil, Play } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { lastConfig, mergeConfig, rememberConfig } from '../../lib/session'
import { newKey } from '../../lib/storage'
import { MODE_LABELS, ROLE_LABELS, SENIORITY_LABELS } from '../../lib/format'
import type { Difficulty, ModeKey, Practice, RoleKey, Seniority, SessionConfig } from '../../lib/types'
import { Alert, Button, Card, PageHeader, Segmented, Toggle } from '../../components/ui'
import { DocumentPanel } from './DocumentPanel'
import { DeviceCheck } from './DeviceCheck'
import { InterviewerPicker } from '../interview/InterviewerPicker'

const MODE_HINTS: Record<ModeKey, string> = {
  technical: 'Concepts, reasoning, trade-offs',
  behavioral: 'Situation, task, action, result',
  design: 'Requirements, structure, failures',
  mixed: 'A balanced rotation of all three',
}

function Section({ id, title, children, open = true }: { id: string; title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details id={id} open={open} className="group scroll-mt-6 rounded-2xl border border-line bg-surface shadow-soft">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-5 py-3 font-medium">
        {title}
        <ChevronDown className="size-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-5 px-5 pb-5">{children}</div>
    </details>
  )
}

export default function SetupPage() {
  const nav = useNavigate()
  const loc = useLocation() as { state?: { setup?: Partial<SessionConfig> } }
  const [cfg, setCfg] = useState<SessionConfig>(() => mergeConfig(lastConfig(), loc.state?.setup))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [ctxConfirmed, setCtxConfirmed] = useState(false)
  const set = (p: Partial<SessionConfig>) => setCfg((c) => ({ ...c, ...p }))
  const onConfirmed = useCallback((v: boolean) => {
    setCtxConfirmed(v)
    if (!v) setCfg((c) => ({ ...c, use_context: false }))
  }, [])

  const customInvalid = cfg.role === 'custom' && !(cfg.custom_role_title ?? '').trim()

  const start = async () => {
    if (customInvalid) {
      document.getElementById('custom-title')?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      rememberConfig(cfg)
      const s = await api.createSession({ ...cfg, use_context: cfg.use_context && ctxConfirmed }, newKey('s'))
      nav(`/interview/${s.id}`)
    } catch (e) {
      setError(e as ApiError)
      setBusy(false)
    }
  }

  const jump = (id: string) => {
    const el = document.getElementById(id) as HTMLDetailsElement | null
    if (el) { el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.querySelector('summary')?.focus() }
  }

  const summary: [string, string, string][] = [
    ['Role', cfg.role === 'custom' ? cfg.custom_role_title || 'Custom role (name needed)' : ROLE_LABELS[cfg.role], 'sec-role'],
    ['Level', `${SENIORITY_LABELS[cfg.seniority]} · ${cfg.difficulty}`, 'sec-role'],
    ['Mode', `${MODE_LABELS[cfg.mode]} · ${cfg.length} questions`, 'sec-format'],
    ['Practice', cfg.practice === 'guided' ? 'Guided (hints & feedback)' : 'Realistic simulation', 'sec-format'],
    ['Follow-ups', cfg.followups ? 'Up to 2 adaptive probes' : 'Off', 'sec-format'],
    ['Resume / JD', cfg.use_context && ctxConfirmed ? 'Personalised from confirmed facts' : 'Not used', 'sec-context'],
  ]

  return (
    <div className="mx-auto max-w-6xl pb-24 lg:pb-0">
      <PageHeader kicker="Setup studio" title="Shape your interview">Everything is optional except the role. Defaults suit a first session.</PageHeader>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <Section id="sec-role" title="Role and level">
            <Segmented label="Role" value={cfg.role} onChange={(role: RoleKey) => set({ role })}
              options={(Object.keys(ROLE_LABELS) as RoleKey[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
            {cfg.role === 'custom' && (
              <div>
                <label htmlFor="custom-title" className="text-sm font-medium">Custom role title</label>
                <input id="custom-title" value={cfg.custom_role_title ?? ''} maxLength={60} onChange={(e) => set({ custom_role_title: e.target.value })}
                  aria-invalid={customInvalid} aria-describedby="custom-help"
                  className="mt-1 h-11 w-full rounded-xl border border-line bg-surface px-3" placeholder="e.g. Field Service Engineer" />
                <p id="custom-help" className={`mt-1 text-xs ${customInvalid ? 'text-danger' : 'text-muted'}`}>
                  {customInvalid ? 'Enter a role title to continue.' : 'Custom roles use transferable rubrics plus your confirmed skills when you enable Resume / JD.'}
                </p>
              </div>
            )}
            <Segmented label="Seniority" value={cfg.seniority} onChange={(seniority: Seniority) => set({ seniority })}
              options={(Object.keys(SENIORITY_LABELS) as Seniority[]).map((s) => ({ value: s, label: SENIORITY_LABELS[s] }))} />
            <Segmented label="Difficulty" value={cfg.difficulty} onChange={(difficulty: Difficulty) => set({ difficulty })}
              options={[{ value: 'easy', label: 'Easier' }, { value: 'standard', label: 'Standard' }, { value: 'hard', label: 'Harder' }]} />
          </Section>

          <Section id="sec-format" title="Format">
            <Segmented label="Mode" value={cfg.mode} onChange={(mode: ModeKey) => set({ mode })}
              options={(Object.keys(MODE_LABELS) as ModeKey[]).map((m) => ({ value: m, label: MODE_LABELS[m], hint: MODE_HINTS[m] }))} />
            <Segmented label="Length" value={cfg.length} onChange={(length: 3 | 5 | 8) => set({ length })}
              options={[{ value: 3, label: '3 questions', hint: '≈10 min' }, { value: 5, label: '5 questions', hint: '≈20 min' }, { value: 8, label: '8 questions', hint: '≈35 min' }]} />
            <Segmented label="Practice style" value={cfg.practice} onChange={(practice: Practice) => set({ practice })}
              options={[{ value: 'guided', label: 'Guided practice', hint: 'Hints and feedback after each answer' },
                { value: 'simulation', label: 'Realistic simulation', hint: 'No coaching until the review' }]} />
            <div className="divide-y divide-line">
              <Toggle label="Adaptive follow-up questions" checked={cfg.followups} onChange={(followups) => set({ followups })}
                description="Probes one missing detail (a trade-off, edge case or result). At most one per question and two per session." />
              <Toggle label="Show elapsed time" checked={cfg.show_timer} onChange={(show_timer) => set({ show_timer })} />
            </div>
          </Section>

          <Section id="sec-interviewer" title="Your interviewer">
            <InterviewerPicker />
          </Section>

          <Section id="sec-context" title="Resume and job description (optional)" open={false}>
            <DocumentPanel onConfirmedChange={onConfirmed} />
            <Toggle label="Personalise this interview with my confirmed facts" checked={cfg.use_context && ctxConfirmed}
              disabled={!ctxConfirmed} onChange={(use_context) => set({ use_context })}
              description={ctxConfirmed ? 'Some questions will quote your confirmed skills, projects or JD requirements.' : 'Confirm your facts above to enable this.'} />
          </Section>

          <Section id="sec-devices" title="Device check (optional)" open={false}>
            <DeviceCheck />
          </Section>
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <Card>
            <h2 className="font-display text-xl">Summary</h2>
            <dl className="mt-3 divide-y divide-line text-sm">
              {summary.map(([k, v, target]) => (
                <div key={k} className="flex items-start justify-between gap-3 py-2">
                  <dt className="text-muted">{k}</dt>
                  <dd className="flex items-start gap-1 text-right">
                    <span>{v}</span>
                    <button type="button" className="rounded p-0.5 text-muted hover:text-accent" aria-label={`Edit ${k}`} onClick={() => jump(target)}>
                      <Pencil className="size-3.5" aria-hidden />
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
            {error && <div className="mt-3"><Alert tone="error" title={error.message}>{error.recovery}</Alert></div>}
            <Button variant="primary" size="lg" className="mt-4 w-full" busy={busy} icon={<Play className="size-4" />} onClick={start}>
              Start interview
            </Button>
            <p className="mt-2 text-center text-xs text-muted">Scores are practice estimates from a transparent local rubric.</p>
          </Card>
        </aside>
      </div>
      <div className="no-print fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:bottom-0 lg:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-xs text-muted">
            {summary[0]![1]} · {MODE_LABELS[cfg.mode]} · {cfg.length} Q
          </p>
          <Button variant="primary" busy={busy} icon={<Play className="size-4" />} onClick={start}>Start</Button>
        </div>
      </div>
    </div>
  )
}
