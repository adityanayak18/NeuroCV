import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { GitCompareArrows, Search, Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useAsync } from '../../lib/useAsync'
import { dateTime, MODE_LABELS, ROLE_LABELS, scoreBand } from '../../lib/format'
import type { HistoryItem, ModeKey, RoleKey } from '../../lib/types'
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { ConfirmDialog, useToast } from '../../components/overlays'
import { TrendChart } from '../review/charts'
import { ONLINE, PLACE, SERVERLESS } from '../../lib/edition'

const PAGE = 20

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export default function HistoryPage() {
  const nav = useNavigate()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const [mode, setMode] = useState('')
  const [status, setStatus] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const dq = useDebounced(q.trim(), 250)
  const list = useAsync(() => api.history({ q: dq, role, mode, status, limit }), [dq, role, mode, status, limit])
  const progress = useAsync(() => api.progress(), [])
  const [selected, setSelected] = useState<string[]>([])
  const [toDelete, setToDelete] = useState<HistoryItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => setLimit(PAGE), [dq, role, mode, status])

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s.slice(-1), id]))

  const del = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      await api.deleteSession(toDelete.id)
      setSelected((s) => s.filter((x) => x !== toDelete.id))
      list.reload()
      progress.reload()
      toast('Interview deleted.', 'ok')
    } catch (e) {
      toast((e as ApiError).message, 'error')
    } finally {
      setDeleting(false)
      setToDelete(null)
    }
  }

  const items = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const filtered = !!(dq || role || mode || status)
  const points = progress.data?.points ?? []

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader kicker="History" title="Your practice record"
        actions={selected.length === 2 ? (
          <Button variant="primary" icon={<GitCompareArrows className="size-4" />} onClick={() => nav(`/compare?a=${selected[0]}&b=${selected[1]}`)}>Compare selected</Button>
        ) : undefined}>
        {ONLINE ? 'Saved in your account.' : `Stored only ${SERVERLESS ? 'in this browser' : 'on this computer'}.`} Select two completed interviews to compare them.
      </PageHeader>

      {points.filter((p) => p.overall != null).length >= 2 && (
        <Card className="mb-5">
          <h2 className="font-display text-xl">Progress over time</h2>
          {progress.data?.note && <p className="mt-1 text-xs text-warn">{progress.data.note}</p>}
          <TrendChart points={points} />
        </Card>
      )}

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted" aria-hidden />
          <label htmlFor="hq" className="sr-only">Search interviews</label>
          <input id="hq" type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} placeholder="Search by title"
            className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm" />
        </div>
        <select aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-sm">
          <option value="">All roles</option>
          {(Object.keys(ROLE_LABELS) as RoleKey[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
        <select aria-label="Filter by mode" value={mode} onChange={(e) => setMode(e.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-sm">
          <option value="">All modes</option>
          {(Object.keys(MODE_LABELS) as ModeKey[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
        </select>
        <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-sm">
          <option value="">Any status</option>
          <option value="completed">Completed</option>
          <option value="active">In progress</option>
          <option value="paused">Paused</option>
        </select>
      </div>

      {list.error && <Alert tone="error" title={list.error.message}>{list.error.recovery}</Alert>}
      {list.loading && !items.length && <Spinner label="Loading history" />}
      {!list.loading && !list.error && !items.length && (
        filtered ? <EmptyState title="No interviews match these filters">Try clearing the search or filters.</EmptyState>
          : <EmptyState title="No interviews yet" action={<Button variant="primary" onClick={() => nav('/setup')}>Set up your first interview</Button>}>
            Your completed sessions, scores and reviews will appear here.
          </EmptyState>
      )}

      <ul className="space-y-2" aria-label="Interviews">
        {items.map((it) => {
          const done = it.status === 'completed' && it.report_status
          const band = scoreBand(it.overall)
          return (
            <li key={it.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-soft sm:p-4">
              {done ? (
                <input type="checkbox" className="size-5 shrink-0 accent-[var(--color-accent)]" checked={selected.includes(it.id)} onChange={() => toggle(it.id)}
                  aria-label={`Select ${it.title} for comparison`} />
              ) : <span className="size-5 shrink-0" aria-hidden />}
              <Link to={done ? `/review/${it.id}` : `/interview/${it.id}`} className="min-w-0 flex-1 rounded-lg">
                <span className="block truncate font-medium hover:text-accent">{it.title}</span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  {dateTime(it.created_at)} · {MODE_LABELS[it.mode]} · {it.length} Q · {it.practice}
                  {!done && <Badge tone="accent">{it.status === 'paused' ? 'Paused — continue' : 'In progress — continue'}</Badge>}
                  {it.report_status === 'incomplete' && <Badge tone="warn">Incomplete</Badge>}
                </span>
              </Link>
              <span className="w-14 text-right">
                <span className="block font-display text-2xl leading-none">{it.overall ?? '—'}</span>
                {it.overall != null && <span className="text-[11px] text-muted">{band.label}</span>}
              </span>
              <button type="button" className="rounded-lg p-2.5 text-muted hover:text-danger" aria-label={`Delete ${it.title}`} onClick={() => setToDelete(it)}>
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
      {items.length < total && (
        <div className="mt-4 text-center"><Button busy={list.loading} onClick={() => setLimit((l) => Math.min(100, l + PAGE))} disabled={limit >= 100}>Show more ({total - items.length} more)</Button></div>
      )}
      {selected.length === 1 && <p className="mt-3 text-center text-sm text-muted">Select one more completed interview to compare.</p>}

      <ConfirmDialog open={!!toDelete} onClose={() => setToDelete(null)} title="Delete this interview?" confirmLabel="Delete permanently" busy={deleting} onConfirm={del}
        body={<>“{toDelete?.title}” and its answers, report, presence summaries and linked coach messages will be removed from {PLACE}. This cannot be undone.</>} />
    </div>
  )
}
