import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BookOpen, Dumbbell, Lightbulb, PenLine, Send } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { newKey } from '../../lib/storage'
import type { CoachAction, CoachMessage, Report } from '../../lib/types'
import { Alert, Badge, Button, Spinner } from '../../components/ui'
import { Markdown } from '../../components/Markdown'
import { ONLINE } from '../../lib/edition'

type Action = 'ask' | 'star_rewrite' | 'restructure' | 'micro_drill' | 'study_plan' | 'explain'

interface Pending { text: string; action: Action; turn_ref: string | null; key: string }

const SOURCE_LABEL: Record<string, string> = { local: ONLINE ? 'Coach' : 'Local coach', ollama: 'Local model', gemini: 'Cloud model', 'gemini-light': 'Cloud model' }

/**
 * Grounded coaching conversation. Every reply comes from the backend: deterministic local
 * coaching by default, optionally refined by a configured model for free-form questions.
 * The thread is created lazily on the first message so opening the panel stores nothing.
 */
export function CoachPanel({ threadId: initialThread, sessionId, turnRef, report, onThreadCreated }: {
  threadId?: string | null
  sessionId?: string
  turnRef?: string | null
  report?: Report
  onThreadCreated?: (id: string) => void
}) {
  const nav = useNavigate()
  const [threadId, setThreadId] = useState<string | null>(initialThread ?? null)
  const [messages, setMessages] = useState<CoachMessage[]>([])
  const [loading, setLoading] = useState(!!initialThread)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const pending = useRef<Pending | null>(null)
  const listRef = useRef<HTMLOListElement>(null)

  useEffect(() => {
    setThreadId(initialThread ?? null)
    setMessages([])
    setError(null)
    if (!initialThread) { setLoading(false); return }
    let live = true
    setLoading(true)
    api.thread(initialThread)
      .then((t) => { if (live) setMessages(t.messages ?? []) })
      .catch((e: ApiError) => { if (live) setError(e) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [initialThread])

  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' })
  }, [messages.length])

  const question = report && turnRef ? report.questions.find((q) => q.turn_id === turnRef) : undefined

  const send = async (action: Action, body = '', ref: string | null = turnRef ?? null) => {
    if (busy) return
    if (action === 'ask' && !body.trim()) return
    // Reuse the key when retrying the very same message so a lost response never duplicates it.
    const same = pending.current && pending.current.text === body && pending.current.action === action && pending.current.turn_ref === ref
    const p: Pending = same ? pending.current! : { text: body, action, turn_ref: ref, key: newKey('c') }
    pending.current = p
    setBusy(true)
    setError(null)
    try {
      let tid = threadId
      let created = false
      if (!tid) {
        const t = await api.createThread(sessionId ? [sessionId] : [], report ? `Coaching · ${report.session.title}`.slice(0, 60) : 'Coaching')
        tid = t.id
        setThreadId(tid)
        created = true
      }
      const res = await api.sendCoach(tid, { text: body, action, session_ids: sessionId ? [sessionId] : [], turn_ref: ref, idempotency_key: p.key })
      setMessages((m) => [...m.filter((x) => x.id !== res.user.id && x.id !== res.coach?.id), res.user, ...(res.coach ? [res.coach] : [])])
      pending.current = null
      if (action === 'ask') setText('')
      if (created) onThreadCreated?.(tid)
    } catch (e) {
      setError(e as ApiError)
    } finally {
      setBusy(false)
    }
  }

  const runAction = (a: CoachAction) => {
    if (a.type === 'start_session') nav('/setup', { state: { setup: a.setup ?? {} } })
    else void send(a.type as Action, '', a.turn_ref ?? turnRef ?? null)
  }

  const rewriteAction: Action = question?.mode === 'behavioral' ? 'star_rewrite' : 'restructure'

  return (
    <div className="flex h-full min-h-0 flex-col">
      {question && (
        <div className="mb-3 rounded-xl bg-surface-2 p-3 text-sm">
          <p className="text-xs font-semibold text-muted">Coaching {question.ref}</p>
          <p className="mt-0.5 line-clamp-2">{question.prompt}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Coaching actions">
        {turnRef && <Button size="sm" disabled={busy} onClick={() => send('explain')} icon={<Lightbulb className="size-4" />}>Explain this score</Button>}
        {turnRef && <Button size="sm" disabled={busy} onClick={() => send(rewriteAction)} icon={<PenLine className="size-4" />}>{rewriteAction === 'star_rewrite' ? 'STAR rewrite' : 'Restructure answer'}</Button>}
        <Button size="sm" disabled={busy} onClick={() => send('micro_drill', '', null)} icon={<Dumbbell className="size-4" />}>Micro-drills</Button>
        <Button size="sm" disabled={busy} onClick={() => send('study_plan', '', null)} icon={<BookOpen className="size-4" />}>Study plan</Button>
      </div>

      <ol ref={listRef} className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" aria-live="polite" aria-label="Coaching conversation">
        {loading && <li><Spinner label="Loading conversation" /></li>}
        {!loading && !messages.length && (
          <li className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">
            Ask about your answers, rubric or confirmed resume facts, or pick an action above. Replies are built from your saved sessions and never invent experience.
          </li>
        )}
        {messages.map((m) => (
          <li key={m.id} className={m.role === 'user' ? 'ml-8 rounded-2xl rounded-br-sm bg-accent-soft px-4 py-2.5 text-sm' : 'mr-4 rounded-2xl rounded-bl-sm border border-line bg-surface px-4 py-3 text-sm'}>
            {m.role === 'coach' ? (
              <>
                <div className="mb-1 flex items-center gap-2"><Badge tone={m.source === 'local' ? 'muted' : 'violet'}>{SOURCE_LABEL[m.source] ?? m.source}</Badge></div>
                <Markdown text={m.content} />
                {m.citations.length > 0 && (
                  <p className="mt-2 flex flex-wrap gap-1.5 text-xs text-muted">
                    Sources:
                    {m.citations.map((c) => c.session_id ? (
                      <Link key={c.ref} className="underline hover:text-accent" to={`/review/${c.session_id}${c.turn_id ? `?turn=${c.turn_id}` : ''}`}>{c.label}</Link>
                    ) : <span key={c.ref}>{c.label}</span>)}
                  </p>
                )}
                {m.actions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {m.actions.map((a, i) => <Button key={i} size="sm" variant="ghost" disabled={busy} onClick={() => runAction(a)}>{a.label}</Button>)}
                  </div>
                )}
              </>
            ) : <p className="whitespace-pre-wrap">{m.content}</p>}
          </li>
        ))}
        {busy && <li className="text-sm text-muted"><Spinner label="Coach is preparing a reply" /></li>}
      </ol>

      {error && <div className="mt-3"><Alert tone="error" title={error.message}>{error.recovery}{pending.current && ' Sending again is safe — it will not duplicate the message.'}</Alert></div>}
      <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send('ask', text) }}>
        <label htmlFor="coach-input" className="sr-only">Message the coach</label>
        <textarea id="coach-input" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4000}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send('ask', text) } }}
          className="min-h-11 flex-1 resize-none rounded-xl border border-line bg-surface px-3 py-2 text-sm" placeholder="e.g. How can I explain caching trade-offs better?" />
        <Button type="submit" variant="primary" busy={busy} disabled={!text.trim()} aria-label="Send message" icon={<Send className="size-4" />}>Send</Button>
      </form>
    </div>
  )
}
