import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { api } from '../../lib/api'
import { useAsync } from '../../lib/useAsync'
import { date } from '../../lib/format'
import type { DimensionSummary } from '../../lib/types'
import { Alert, Card, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { RadarChart } from '../review/charts'

function Delta({ value, unit = '' }: { value: number | null; unit?: string }) {
  if (value == null) return <span className="text-muted">—</span>
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : ArrowRight
  const tone = value > 0 ? 'text-ok' : value < 0 ? 'text-danger' : 'text-muted'
  return (
    <span className={`inline-flex items-center gap-0.5 tabular-nums ${tone}`}>
      <Icon className="size-4" aria-hidden />{value > 0 ? '+' : ''}{value}{unit}
      <span className="sr-only">{value > 0 ? 'improved' : value < 0 ? 'declined' : 'unchanged'}</span>
    </span>
  )
}

export default function ComparePage() {
  const [params] = useSearchParams()
  const a = params.get('a') ?? ''
  const b = params.get('b') ?? ''
  const { data, error, loading } = useAsync(() => (a && b ? api.compare(a, b) : Promise.resolve(null)), [a, b])

  if (!a || !b) {
    return <EmptyState title="Choose two interviews" action={<Link className="text-accent underline" to="/history">Go to History</Link>}>Select two completed interviews in History to compare them.</EmptyState>
  }
  if (loading) return <Spinner label="Comparing" />
  if (error) return <Alert tone="error" title={error.message}>{error.recovery}</Alert>
  if (!data) return null

  // Order oldest → newest so deltas read as progress.
  const flip = new Date(data.a.date) > new Date(data.b.date)
  const [first, second] = flip ? [data.b, data.a] : [data.a, data.b]
  const rows = data.dimensions.map((d) => {
    const [x, y] = flip ? [d.b, d.a] : [d.a, d.b]
    return { ...d, first: x, second: y, delta: x != null && y != null ? Math.round((y - x) * 100) / 100 : null }
  })
  const overallDelta = data.overall_delta == null ? null : flip ? -data.overall_delta : data.overall_delta
  const toDims = (pick: 'first' | 'second'): DimensionSummary[] =>
    rows.filter((r) => r.first != null && r.second != null).map((r) => ({ key: r.key, label: r.label, average: r[pick] as number, samples: 1 }))
  const shared = toDims('first')

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader kicker="Compare" title="Session comparison">Older session on the left, newer on the right. Changes are relative to the older one.</PageHeader>
      {data.warnings.map((w) => <Alert key={w} tone="warn">{w}</Alert>)}
      <div className="grid gap-4 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
        {[first, second].map((s, i) => (
          <Card key={s.id} className={i === 1 ? 'sm:order-3' : ''}>
            <p className="text-xs text-muted">{i === 0 ? 'Earlier' : 'Later'} · {date(s.date)} · rubric {s.rubric_version}</p>
            <Link to={`/review/${s.id}`} className="mt-1 block font-medium hover:text-accent">{s.title}</Link>
            <p className="mt-2 font-display text-4xl">{s.overall ?? '—'}<span className="text-base text-muted">/100</span></p>
            {s.status === 'incomplete' && <p className="text-xs text-warn">Incomplete report</p>}
          </Card>
        ))}
        <div className="text-center text-2xl sm:order-2"><Delta value={overallDelta} /></div>
      </div>

      <Card>
        <h2 className="font-display text-xl">Dimensions</h2>
        {shared.length >= 3 && <RadarChart dims={toDims('second')} compare={shared} />}
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">Dimension averages for both sessions, 0 to 4</caption>
          <thead><tr className="text-left text-xs text-muted"><th className="py-1 font-medium">Dimension</th><th className="font-medium">Earlier</th><th className="font-medium">Later</th><th className="font-medium">Change</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-2">{r.label}</td>
                <td className="tabular-nums">{r.first ?? '—'}</td>
                <td className="tabular-nums">{r.second ?? '—'}</td>
                <td><Delta value={r.delta} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-muted">Dimension grades are 0–4 averages. A dash means the dimension was not assessed in that session.</p>
      </Card>
    </div>
  )
}
