import { useState } from 'react'
import { MessageSquarePlus, Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useAsync } from '../../lib/useAsync'
import { dateTime } from '../../lib/format'
import { Alert, Button, Card, PageHeader, Spinner } from '../../components/ui'
import { ConfirmDialog, useToast } from '../../components/overlays'
import { CoachPanel } from './CoachPanel'
import { PLACE } from '../../lib/edition'

export default function CoachPage() {
  const toast = useToast()
  const threads = useAsync(() => api.threads(), [])
  const sessions = useAsync(() => api.history({ status: 'completed', limit: 30 }), [])
  const [active, setActive] = useState<string | null>(null)
  const [attach, setAttach] = useState<string>('')
  const [fresh, setFresh] = useState(0)
  const [toDelete, setToDelete] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const startNew = () => { setActive(null); setFresh((n) => n + 1) }

  const del = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      await api.deleteThread(toDelete)
      if (active === toDelete) setActive(null)
      threads.reload()
      toast('Conversation deleted.', 'ok')
    } catch (e) {
      toast((e as ApiError).message, 'error')
    } finally {
      setDeleting(false)
      setToDelete(null)
    }
  }

  const list = threads.data?.threads ?? []
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader kicker="Coach" title="Turn feedback into practice">
        {threads.data?.capability ?? 'Grounded in your saved sessions and confirmed resume facts.'}
      </PageHeader>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Card className="h-fit">
          <Button variant="primary" className="w-full" onClick={startNew} icon={<MessageSquarePlus className="size-4" />}>New conversation</Button>
          <h2 className="mt-5 text-xs font-semibold uppercase tracking-wide text-muted">Conversations</h2>
          {threads.loading && <Spinner />}
          {threads.error && <Alert tone="error">{threads.error.message}</Alert>}
          {!threads.loading && !list.length && <p className="mt-2 text-sm text-muted">No conversations yet.</p>}
          <ul className="mt-2 space-y-1">
            {list.map((t) => (
              <li key={t.id} className={`group flex items-center gap-1 rounded-xl ${active === t.id ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}>
                <button type="button" className="min-h-11 min-w-0 flex-1 px-3 py-2 text-left text-sm" aria-current={active === t.id || undefined} onClick={() => setActive(t.id)}>
                  <span className="block truncate font-medium">{t.title}</span>
                  {t.updated_at && <span className="block text-xs text-muted">{dateTime(t.updated_at)}</span>}
                </button>
                <button type="button" className="rounded-lg p-2.5 text-muted hover:text-danger" aria-label={`Delete conversation ${t.title}`} onClick={() => setToDelete(t.id)}>
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="flex h-[min(44rem,calc(100dvh-12rem))] min-h-[28rem] flex-col">
          {!active && (
            <div className="mb-3">
              <label htmlFor="attach" className="text-sm font-medium">Ground this conversation in</label>
              <select id="attach" value={attach} onChange={(e) => setAttach(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm">
                <option value="">All recent completed sessions (for drills and plans)</option>
                {(sessions.data?.items ?? []).map((s) => <option key={s.id} value={s.id}>{s.title} · {dateTime(s.created_at)}</option>)}
              </select>
            </div>
          )}
          <div className="min-h-0 flex-1">
            <CoachPanel key={active ?? `new-${fresh}-${attach}`} threadId={active} sessionId={active ? undefined : attach || undefined}
              onThreadCreated={(id) => { setActive(id); threads.reload() }} />
          </div>
        </Card>
      </div>
      <ConfirmDialog open={!!toDelete} onClose={() => setToDelete(null)} title="Delete this conversation?" confirmLabel="Delete" busy={deleting} onConfirm={del}
        body={`The messages in this coaching conversation are removed from ${PLACE}. Your interview reports are not affected.`} />
    </div>
  )
}
