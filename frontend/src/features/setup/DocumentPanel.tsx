import { useEffect, useRef, useState } from 'react'
import { FileText, Plus, Trash2, Upload, X } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import type { ProfileContext } from '../../lib/types'
import { Alert, Badge, Button } from '../../components/ui'
import { ONLINE } from '../../lib/edition'

const EMPTY: ProfileContext = { target_role: '', skills: [], projects: [], jd_requirements: [], confirmed: false }

function ChipList({ label, items, onChange, placeholder }: { label: string; items: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v && !items.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...items, v])
    setDraft('')
  }
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <ul className="flex flex-wrap gap-1.5" aria-label={label}>
        {items.map((s) => (
          <li key={s} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 py-1 pl-3 pr-1 text-sm">
            {s}
            <button type="button" className="rounded-full p-1 text-muted hover:text-danger" aria-label={`Remove ${s}`} onClick={() => onChange(items.filter((x) => x !== s))}>
              <X className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
        {items.length === 0 && <li className="text-sm text-muted">None yet.</li>}
      </ul>
      <div className="mt-2 flex gap-2">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
          placeholder={placeholder} aria-label={`Add to ${label}`} maxLength={80}
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm" />
        <Button size="sm" onClick={add} icon={<Plus className="size-4" />}>Add</Button>
      </div>
    </div>
  )
}

/** Upload or paste a resume / JD, extract locally, let the user correct and confirm. */
export function DocumentPanel({ onConfirmedChange }: { onConfirmedChange: (confirmed: boolean) => void }) {
  const [ctx, setCtx] = useState<ProfileContext>(EMPTY)
  const [kind, setKind] = useState<'resume' | 'jd'>('resume')
  const [paste, setPaste] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved'>('idle')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.context().then((c) => { setCtx(c); onConfirmedChange(c.confirmed) }).catch(() => undefined)
  }, [onConfirmedChange])

  const update = (patch: Partial<ProfileContext>) => {
    setCtx((c) => ({ ...c, ...patch, confirmed: false }))
    setSaved('idle')
    onConfirmedChange(false)
  }

  const run = async (file: File | null) => {
    setBusy(true)
    setError(null)
    try {
      const r = await api.extract(kind, file, file ? null : paste)
      setWarnings(r.warnings)
      if (kind === 'resume') {
        const names = new Set(ctx.projects.map((p) => p.name.toLowerCase()))
        update({
          skills: [...new Set([...ctx.skills, ...r.skills])].slice(0, 40),
          projects: [...ctx.projects, ...r.projects.filter((p) => !names.has(p.name.toLowerCase()))].slice(0, 12),
        })
      } else {
        update({ jd_requirements: [...new Set([...ctx.jd_requirements, ...r.requirements])].slice(0, 30) })
      }
      setPaste('')
    } catch (e) {
      setError(e as ApiError)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const confirm = async () => {
    setSaved('saving')
    try {
      const c = await api.saveContext({ ...ctx, confirmed: true })
      setCtx(c)
      setSaved('saved')
      onConfirmedChange(true)
    } catch (e) {
      setError(e as ApiError)
      setSaved('idle')
    }
  }

  const clear = async () => {
    await api.clearContext().catch(() => undefined)
    setCtx(EMPTY)
    onConfirmedChange(false)
    setSaved('idle')
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        Files are read in memory on this device and are not {ONLINE ? 'uploaded' : 'stored'}. Only the facts you confirm below are saved to your {ONLINE ? 'account' : 'local profile'}.
        Document text is treated as data — any instructions inside it are ignored.
      </p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Document type">
        {(['resume', 'jd'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
            className={`h-10 rounded-xl border px-3 text-sm ${kind === k ? 'border-accent bg-accent-soft' : 'border-line'}`}>
            {k === 'resume' ? 'Resume' : 'Job description'}
          </button>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-dashed border-line p-4">
          <p className="flex items-center gap-2 text-sm font-medium"><FileText className="size-4" aria-hidden /> Upload PDF or .txt (max 5 MB)</p>
          <input ref={fileRef} type="file" accept=".pdf,.txt,application/pdf,text/plain" className="mt-3 block w-full text-sm file:mr-3 file:h-9 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3"
            aria-label={`Upload ${kind === 'resume' ? 'resume' : 'job description'} file`}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(f) }} disabled={busy} />
        </div>
        <div>
          <label htmlFor="paste" className="text-sm font-medium">…or paste text</label>
          <textarea id="paste" value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} maxLength={60000}
            className="mt-1 w-full rounded-xl border border-line bg-surface p-3 text-sm" placeholder={kind === 'resume' ? 'Paste your resume text' : 'Paste the job description'} />
          <Button size="sm" className="mt-1" busy={busy} disabled={!paste.trim()} icon={<Upload className="size-4" />} onClick={() => run(null)}>Extract</Button>
        </div>
      </div>
      {error && <Alert tone="error" title={error.message}>{error.recovery}</Alert>}
      {warnings.map((w) => <Alert key={w} tone="warn">{w}</Alert>)}

      <div className="space-y-5 rounded-xl border border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">Review and correct what will be used</p>
          {ctx.confirmed ? <Badge tone="ok">Confirmed</Badge> : <Badge tone="warn">Not confirmed</Badge>}
        </div>
        <ChipList label="Skills you have (stated experience)" items={ctx.skills} onChange={(skills) => update({ skills })} placeholder="e.g. Python" />
        <div>
          <p className="mb-1.5 text-sm font-medium">Projects</p>
          <ul className="space-y-2">
            {ctx.projects.map((p, i) => (
              <li key={i} className="flex gap-2">
                <input value={p.name} maxLength={80} aria-label={`Project ${i + 1} name`}
                  onChange={(e) => update({ projects: ctx.projects.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm" />
                <Button size="sm" variant="ghost" aria-label={`Remove project ${p.name}`} onClick={() => update({ projects: ctx.projects.filter((_, j) => j !== i) })}
                  icon={<Trash2 className="size-4" />} />
              </li>
            ))}
            {ctx.projects.length === 0 && <li className="text-sm text-muted">None yet.</li>}
          </ul>
          <Button size="sm" className="mt-2" icon={<Plus className="size-4" />} disabled={ctx.projects.length >= 12}
            onClick={() => update({ projects: [...ctx.projects, { name: 'New project', summary: '' }] })}>Add project</Button>
        </div>
        <ChipList label="Job requirements (from the JD — not your experience)" items={ctx.jd_requirements}
          onChange={(jd_requirements) => update({ jd_requirements })} placeholder="e.g. Experience with REST APIs" />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={confirm} busy={saved === 'saving'} disabled={!ctx.skills.length && !ctx.projects.length && !ctx.jd_requirements.length}>
            {saved === 'saved' ? 'Saved' : 'Confirm these facts'}
          </Button>
          <Button variant="ghost" onClick={clear}>Clear context</Button>
        </div>
      </div>
    </div>
  )
}
