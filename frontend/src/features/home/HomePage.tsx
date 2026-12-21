import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, History, Play, RotateCcw, Sparkles, Target } from 'lucide-react'
import { api } from '../../lib/api'
import { useAsync } from '../../lib/useAsync'
import { DEFAULT_CONFIG, lastConfig, mergeConfig, rememberConfig } from '../../lib/session'
import { newKey } from '../../lib/storage'
import { dateTime, scoreBand } from '../../lib/format'
import { Alert, Badge, Button, Card, PageHeader, Spinner } from '../../components/ui'
import { useToast } from '../../components/overlays'
import { TrendChart } from '../review/charts'
import { ONLINE, SERVERLESS } from '../../lib/edition'

export default function HomePage() {
  const nav = useNavigate()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const resumable = useAsync(() => api.resumable(), [])
  const progress = useAsync(() => api.progress(), [])
  const latestId = progress.data?.points.at(-1)?.session_id
  const latest = useAsync(() => (latestId ? api.report(latestId) : Promise.resolve(null)), [latestId])

  const points = progress.data?.points ?? []
  // Until both are known, show neither the first-run nor the returning layout (their buttons differ).
  const deciding = progress.loading || resumable.loading
  const firstTime = !deciding && points.length === 0 && !resumable.data?.session

  const quickStart = async (partial?: Parameters<typeof mergeConfig>[1]) => {
    setBusy(true)
    try {
      const cfg = mergeConfig(partial ? lastConfig() : DEFAULT_CONFIG, partial)
      rememberConfig(cfg)
      const s = await api.createSession(cfg, newKey('s'))
      nav(`/interview/${s.id}`)
    } catch (e) {
      toast((e as Error).message, 'error')
      setBusy(false)
    }
  }

  const resume = resumable.data?.session
  const next = latest.data?.report.next_action

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader kicker="Interview studio" title={firstTime ? 'Your first question is one click away' : 'Welcome back'}>
        {ONLINE ? 'Practise realistic interviews, face to face. Your answers, feedback and history are saved in your account.'
          : `Practise realistic interviews locally. Your answers, feedback and history stay ${SERVERLESS ? 'in this browser' : 'on this computer'}.`}
      </PageHeader>

      {(resumable.error || progress.error) && (
        <div className="mb-6"><Alert tone="error" title="Couldn’t load your data">{(resumable.error ?? progress.error)?.recovery}</Alert></div>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          {resume ? (
            <>
              <Badge tone="violet">In progress</Badge>
              <h2 className="mt-3 font-display text-2xl">{resume.title}</h2>
              <p className="mt-1 text-sm text-muted">
                Question {Math.min(resume.current_index + 1, resume.planned)} of {resume.planned} · {resume.status === 'paused' ? 'paused' : 'active'} · last saved {dateTime(resume.updated_at)}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="primary" size="lg" icon={<RotateCcw className="size-4" />} onClick={() => nav(`/interview/${resume.id}`)}>Resume session</Button>
                <Button size="lg" onClick={() => nav('/setup')}>New interview</Button>
              </div>
            </>
          ) : deciding ? (
            <div className="grid h-40 place-items-center"><Spinner label="Loading your practice" /></div>
          ) : firstTime ? (
            <>
              <ol className="space-y-3 text-sm">
                {[['Pick a role', 'Software engineering, AI/ML, data, product, HR or your own.'],
                  ['Answer three questions', 'Type or dictate. Hints are available in guided practice.'],
                  ['Read your review', 'A transparent rubric, evidence from your words and one next step.']].map(([t, d], i) => (
                  <li key={t} className="flex gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent-strong">{i + 1}</span>
                    <span><span className="font-medium">{t}</span><span className="block text-muted">{d}</span></span>
                  </li>
                ))}
              </ol>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button variant="primary" size="lg" busy={busy} icon={<Play className="size-4" />} onClick={() => quickStart()}>
                  Start interview
                </Button>
                <Button size="lg" onClick={() => nav('/setup')}>Customise first</Button>
              </div>
              <p className="mt-3 text-xs text-muted">Quick start: Junior Software Engineering · Technical · 3 questions · guided practice.</p>
            </>
          ) : (
            <>
              <h2 className="font-display text-2xl">Ready for another round?</h2>
              <p className="mt-1 text-sm text-muted">Start from your last setup or adjust it in the setup studio.</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="primary" size="lg" busy={busy} icon={<Play className="size-4" />} onClick={() => nav('/setup')}>Start interview</Button>
                <Button size="lg" icon={<History className="size-4" />} onClick={() => nav('/history')}>History</Button>
              </div>
            </>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Target className="size-4 text-accent" aria-hidden /> Next practice action</h2>
          {latest.loading && latestId ? <div className="mt-4"><Spinner /></div> : next ? (
            <>
              <p className="mt-3 font-display text-xl">{next.title}</p>
              <p className="mt-1 text-sm text-muted">{next.detail}</p>
              <Button className="mt-4" busy={busy} icon={<ArrowRight className="size-4" />} onClick={() => quickStart(next.setup)}>Start this drill</Button>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">Finish an interview and your highest-priority next step appears here.</p>
          )}
        </Card>
      </div>

      <Card className="mt-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-violet" aria-hidden /> Recent performance</h2>
          {points.length > 0 && <Link to="/history" className="text-sm text-accent hover:underline">All sessions</Link>}
        </div>
        {progress.loading ? <div className="mt-4"><Spinner /></div> : points.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No completed sessions yet. Your practice estimates will be charted here.</p>
        ) : (
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <TrendChart points={points.slice(-12)} />
            <ul className="divide-y divide-line">
              {points.slice(-4).reverse().map((p) => {
                const band = scoreBand(p.overall)
                return (
                  <li key={p.session_id}>
                    <Link to={`/review/${p.session_id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-accent">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{p.title}</span>
                        <span className="text-xs text-muted">{dateTime(p.date)}</span>
                      </span>
                      <span className="text-right">
                        <span className="block font-display text-lg">{p.overall ?? '—'}</span>
                        <Badge tone={band.tone}>{p.status === 'incomplete' ? 'Incomplete' : band.label}</Badge>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </Card>
    </div>
  )
}
