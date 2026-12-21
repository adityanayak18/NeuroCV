import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, Download, FileJson, MessagesSquare, Printer, Sparkles, Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useAsync } from '../../lib/useAsync'
import { dateTime, duration, MODE_LABELS, scoreBand } from '../../lib/format'
import type { Enrichment, Report, ReportQuestion } from '../../lib/types'
import { Alert, Badge, Button, Card, EmptyState, Spinner } from '../../components/ui'
import { ConfirmDialog, Drawer, useToast } from '../../components/overlays'
import { Markdown } from '../../components/Markdown'
import { Gauge, RadarChart, Timeline } from './charts'
import { CoachPanel } from '../coach/CoachPanel'
import { PLACE, SERVERLESS } from '../../lib/edition'

function Excerpt({ answer, ev }: { answer: string; ev: NonNullable<ReportQuestion['evaluation']> }) {
  if (!ev.evidence) return null
  return (
    <figure className="rounded-xl border-l-4 border-accent bg-accent-soft/40 px-4 py-3">
      <blockquote className="text-sm italic">“{ev.evidence.excerpt}{ev.evidence.truncated ? '…' : ''}”</blockquote>
      <figcaption className="mt-1 text-xs text-muted">Quoted from your answer ({answer.length} characters)</figcaption>
    </figure>
  )
}

function QuestionCard({ q, open, onCoach, enrichment }: { q: ReportQuestion; open: boolean; onCoach: (turn: string) => void; enrichment?: Enrichment['items'][number] }) {
  const ev = q.evaluation
  const score = ev?.score
  return (
    <details id={q.ref} open={open} className="print-block group scroll-mt-6 rounded-2xl border border-line bg-surface shadow-soft">
      <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 px-5 py-4">
        <span className="mt-0.5 font-display text-lg text-accent">{q.ref}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium leading-snug">{q.prompt}</span>
          <span className="mt-1 flex flex-wrap gap-1.5 text-xs">
            <Badge>{q.mode}</Badge>
            {q.status === 'skipped' && <Badge tone="warn">Skipped</Badge>}
            {q.status === 'answered' && (ev?.status === 'empty' || ev?.status === 'unassessable') && <Badge tone="warn">Not assessed</Badge>}
            {q.status === 'not_reached' && <Badge tone="muted">Not reached</Badge>}
            {q.followup && <Badge tone="violet">Follow-up</Badge>}
            {q.hints_used > 0 && <Badge tone="muted">{q.hints_used} hint{q.hints_used > 1 ? 's' : ''}</Badge>}
            {ev?.combined_with_followup && <Badge tone="muted">Scored with follow-up</Badge>}
          </span>
        </span>
        <span className="text-right font-display text-xl">{score != null && q.status !== 'not_reached' ? score : '—'}</span>
      </summary>
      <div className="space-y-4 border-t border-line px-5 py-4 text-sm">
        {q.status === 'not_reached' ? <p className="text-muted">This question was not reached before the interview ended, so it is excluded from the estimate.</p> : (
          <>
            {q.answer && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Your answer</h4>
                <p className="prose-read mt-1 whitespace-pre-wrap">{q.answer}</p>
              </div>
            )}
            {q.followup && (
              <div className="rounded-xl bg-surface-2 p-3">
                <p className="text-xs font-semibold text-violet">Follow-up · {q.followup.prompt}</p>
                <p className="mt-1 whitespace-pre-wrap">{q.followup.answer ?? <span className="text-muted">({q.followup.status})</span>}</p>
              </div>
            )}
            {ev && q.answer && <Excerpt answer={q.answer + (q.followup?.answer ? '\n' + q.followup.answer : '')} ev={ev} />}
            {ev && (
              <dl className="grid gap-3 lg:grid-cols-3">
                <div><dt className="text-xs font-semibold text-ok">What worked</dt><dd className="mt-1">{ev.worked || '—'}</dd></div>
                <div><dt className="text-xs font-semibold text-warn">Specific gap</dt><dd className="mt-1">{ev.gap || '—'}</dd></div>
                <div><dt className="text-xs font-semibold text-accent">Actionable fix</dt><dd className="mt-1">{ev.fix || '—'}</dd></div>
              </dl>
            )}
            {ev && ev.dims.length > 0 && (
              <table className="w-full text-sm">
                <caption className="sr-only">Rubric grades for {q.ref}</caption>
                <thead><tr className="text-left text-xs text-muted"><th className="py-1 pr-2 font-medium">Dimension</th><th className="pr-2 font-medium">Grade</th><th className="font-medium">Why</th></tr></thead>
                <tbody>{ev.dims.map((d) => (
                  <tr key={d.key} className="border-t border-line align-top">
                    <td className="py-1.5 pr-2">{d.label} <span className="text-xs text-muted">({d.weight}%)</span></td>
                    <td className="pr-2 tabular-nums">{d.score}/4</td>
                    <td className="text-muted">{d.note}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            {enrichment && (
              <div className="rounded-xl border border-violet/40 bg-violet-soft/40 p-3">
                <p className="text-xs font-semibold text-violet">Enhanced suggestion (optional model)</p>
                <p className="mt-1">{enrichment.advice}</p>
                <p className="mt-1 text-xs text-muted">Refers to: “{enrichment.quote}”</p>
              </div>
            )}
            {ev?.improved_example && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Improved example</h4>
                <div className="mt-1 rounded-xl bg-surface-2 p-3"><Markdown text={ev.improved_example} /></div>
              </div>
            )}
            <details className="text-xs text-muted">
              <summary className="cursor-pointer">Scoring anchors for this question</summary>
              <ul className="mt-2 space-y-1">{Object.entries(q.anchors).map(([k, v]) => <li key={k}><strong>{k}</strong> — {v}</li>)}</ul>
            </details>
            <div className="no-print">
              <Button size="sm" onClick={() => onCoach(q.turn_id)} icon={<MessagesSquare className="size-4" />}>Coach this answer</Button>
            </div>
          </>
        )}
      </div>
    </details>
  )
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function ReviewPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { data, error, loading, setData } = useAsync(() => api.report(id), [id])
  const [params] = useSearchParams()
  const [openRef, setOpenRef] = useState<string | null>(null)
  const [coachTurn, setCoachTurn] = useState<string | null | undefined>(undefined)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    const open = () => document.querySelectorAll('details').forEach((d) => d.setAttribute('open', ''))
    window.addEventListener('beforeprint', open)
    return () => window.removeEventListener('beforeprint', open)
  }, [])

  const turnParam = params.get('turn')
  useEffect(() => {
    if (!turnParam || !data) return
    const q = data.report.questions.find((x) => x.turn_id === turnParam || x.followup?.turn_id === turnParam)
    if (!q) return
    setOpenRef(q.ref)
    requestAnimationFrame(() => document.getElementById(q.ref)?.scrollIntoView({ block: 'start' }))
  }, [turnParam, data])

  if (loading) return <div className="p-6"><Spinner label="Loading review" /></div>
  if (error) {
    return error.code === 'REPORT_NOT_READY' ? (
      <EmptyState title="This interview isn’t finished yet" action={<Button variant="primary" onClick={() => nav(`/interview/${id}`)}>Continue interview</Button>}>
        Finish the interview to generate its review.
      </EmptyState>
    ) : <Alert tone="error" title={error.message}>{error.recovery}</Alert>
  }
  if (!data) return null
  const r: Report = data.report
  const sm = r.summary
  const band = scoreBand(sm.overall)
  const enrichByRef = new Map((data.enrichment?.items ?? []).map((i) => [i.ref, i]))

  const jump = (ref: string) => {
    setOpenRef(ref)
    requestAnimationFrame(() => document.getElementById(ref)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const exportFile = async (fmt: 'md' | 'json') => {
    setBusy(fmt)
    try {
      const body = await api.exportFile(id, fmt)
      if (fmt === 'md') download(`neurocv-${id}.md`, body as string, 'text/markdown')
      else download(`neurocv-${id}.json`, JSON.stringify(body, null, 2), 'application/json')
    } catch (e) {
      toast((e as ApiError).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const enrich = async () => {
    setBusy('enrich')
    try {
      const res = await api.enrich(id)
      if (res.enrichment) { setData({ ...data, enrichment: res.enrichment }); toast(`Enhanced feedback added (${res.source}).`, 'ok') }
      else toast(res.message ?? 'Local feedback is shown.', 'info')
    } catch (e) {
      toast((e as ApiError).recovery, 'error')
    } finally {
      setBusy(null)
    }
  }

  const del = async () => {
    setBusy('delete')
    try {
      await api.deleteSession(id)
      toast('Interview and its report were deleted.', 'ok')
      nav('/history')
    } catch (e) {
      toast((e as ApiError).message, 'error')
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <Link to="/history" className="hover:text-accent">History</Link><span aria-hidden>/</span><span className="truncate">{r.session.title}</span>
      </div>

      <Card className="print-block">
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          <div className="self-center md:self-auto"><Gauge value={sm.overall} label="Practice estimate" /></div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={sm.status === 'complete' ? band.tone : 'warn'}>{sm.status === 'complete' ? band.label : 'Incomplete report'}</Badge>
              <span className="text-xs text-muted">{dateTime(r.session.created_at)} · {duration(r.session.duration_ms)} · {MODE_LABELS[r.session.mode]}</span>
            </div>
            <h1 className="mt-2 font-display text-3xl leading-tight">{r.session.title}</h1>
            <p className="mt-1 text-sm text-muted">
              {sm.assessed} assessed · {sm.skipped} skipped{sm.unassessed ? ` · ${sm.unassessed} not assessed` : ''} · {sm.not_reached} not reached of {sm.planned}. Rubric {r.rubric_version}. {sm.label}
            </p>
          </div>
        </div>
        <div className="mt-5 rounded-xl border border-accent/40 bg-accent-soft/50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent-strong">Highest-priority next action</p>
          <p className="mt-1 font-display text-xl">{r.next_action.title}</p>
          <p className="mt-1 text-sm">{r.next_action.detail}</p>
          <Button variant="primary" className="no-print mt-3" icon={<ArrowRight className="size-4" />} onClick={() => nav('/setup', { state: { setup: r.next_action.setup } })}>
            Set up this practice
          </Button>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="print-block">
          <h2 className="font-display text-xl">Strengths</h2>
          {r.strengths.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{r.strengths.map((s) => <li key={s}>{s}</li>)}</ul>
            : <p className="mt-2 text-sm text-muted">No dimension averaged 3/4 or higher yet — the improvements below are the fastest way there.</p>}
          <h2 className="mt-5 font-display text-xl">Prioritised improvements</h2>
          <ol className="mt-2 space-y-3 text-sm">
            {r.improvements.map((imp) => (
              <li key={imp.key}>
                <p className="font-medium">{imp.label} <span className="text-muted">· avg {imp.average}/4</span>
                  {imp.evidence_ref && <> · <button type="button" className="text-accent underline" onClick={() => jump(imp.evidence_ref!)}>see {imp.evidence_ref}</button></>}</p>
                <p className="text-muted">{imp.action}</p>
              </li>
            ))}
            {!r.improvements.length && <li className="text-muted">No priority gaps found by the local rubric.</li>}
          </ol>
        </Card>
        <Card className="print-block">
          <h2 className="font-display text-xl">Skill profile</h2>
          {sm.dimensions.length ? <RadarChart dims={sm.dimensions} /> : <p className="mt-2 text-sm text-muted">No assessed answers to chart.</p>}
        </Card>
      </div>

      <Card className="print-block">
        <h2 className="font-display text-xl">Timeline</h2>
        <p className="mb-3 text-sm text-muted">Select a block to jump to that question.</p>
        <Timeline report={r} onSelect={jump} />
      </Card>

      <section aria-labelledby="qhead" className="space-y-3">
        <h2 id="qhead" className="font-display text-2xl">Question-level review</h2>
        {r.questions.map((q, i) => (
          <QuestionCard key={q.turn_id} q={q} open={openRef ? openRef === q.ref : i === 0} onCoach={(t) => setCoachTurn(t)} enrichment={enrichByRef.get(q.ref)} />
        ))}
      </section>

      <Card className="print-block">
        <h2 className="font-display text-xl">Presence observations</h2>
        <p className="mt-1 text-xs text-muted">Separate from your score. Rough visual proxies only; no emotion, confidence or personality is inferred.</p>
        {r.presence.available ? (
          <>
            <p className="mt-3 text-sm">Usable camera samples: {Math.round((r.presence.coverage ?? 0) * 100)}% of {r.presence.samples}.</p>
            <table className="mt-2 w-full text-sm">
              <caption className="sr-only">Presence observation ratios</caption>
              <tbody>{Object.entries(r.presence.metrics ?? {}).map(([k, v]) => v != null && (
                <tr key={k} className="border-t border-line"><td className="py-1.5 capitalize">{k.replace(/_/g, ' ')}</td><td className="tabular-nums">{Math.round(v * 100)}%</td></tr>
              ))}</tbody>
            </table>
            {r.presence.tips?.length ? <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">{r.presence.tips.map((t) => <li key={t}>{t}</li>)}</ul> : null}
          </>
        ) : <p className="mt-3 text-sm text-muted">{r.presence.reason}</p>}
        {r.presence.pace && <p className="mt-3 text-sm">Speaking pace: {r.presence.pace.words_per_minute} words/min across {r.presence.pace.answers_measured} spoken answer(s). <span className="text-muted">{r.presence.pace.note}</span></p>}
      </Card>

      <Card className="no-print">
        <h2 className="font-display text-xl">Export and manage</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => exportFile('md')} busy={busy === 'md'} icon={<Download className="size-4" />}>Markdown</Button>
          <Button onClick={() => exportFile('json')} busy={busy === 'json'} icon={<FileJson className="size-4" />}>JSON</Button>
          <Button onClick={() => window.print()} icon={<Printer className="size-4" />}>Print / save as PDF</Button>
          <Button onClick={() => setCoachTurn(null)} icon={<MessagesSquare className="size-4" />}>Open coach</Button>
          {!SERVERLESS && <Button onClick={enrich} busy={busy === 'enrich'} icon={<Sparkles className="size-4" />}>Enhance with optional model</Button>}
          <Button variant="danger" onClick={() => setConfirmDelete(true)} icon={<Trash2 className="size-4" />}>Delete</Button>
        </div>
        <p className="mt-3 text-xs text-muted">{r.limits} Exports reflect this saved report (schema v{r.schema_version}).</p>
      </Card>

      <Drawer open={coachTurn !== undefined} onClose={() => setCoachTurn(undefined)} title="Coach">
        {coachTurn !== undefined && <div className="h-full p-5"><CoachPanel sessionId={id} turnRef={coachTurn} report={r} /></div>}
      </Drawer>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this interview?" confirmLabel="Delete permanently"
        busy={busy === 'delete'} onConfirm={del}
        body={<>This permanently removes the answers, report, presence summaries and coach messages linked to this session from {PLACE}. Files you already exported are not affected.</>} />
    </div>
  )
}
