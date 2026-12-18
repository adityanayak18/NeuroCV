import { useId, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import type { DimensionSummary, ProgressPoint, Report } from '../../lib/types'
import { date, duration } from '../../lib/format'

/** Circular gauge for a 0–100 practice estimate. */
export function Gauge({ value, label }: { value: number | null; label: string }) {
  const reduce = useReducedMotion()
  const r = 52
  const c = 2 * Math.PI * r
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value)) / 100
  return (
    <figure className="relative size-36 shrink-0" aria-label={`${label}: ${value ?? 'not enough evidence'}${value != null ? ' out of 100' : ''}`} role="img">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="10" />
        <motion.circle cx="60" cy="60" r={r} fill="none" stroke="var(--accent)" strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={{ duration: reduce ? 0 : 1.1, ease: [0.2, 0.8, 0.2, 1] }} />
      </svg>
      <figcaption className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-4xl leading-none">{value ?? '—'}</span>
        <span className="mt-1 text-[11px] uppercase tracking-wider text-muted">{value != null ? '/ 100' : 'incomplete'}</span>
      </figcaption>
    </figure>
  )
}

/** Interactive radar of rubric dimension averages (0–4) with a table alternative. */
export function RadarChart({ dims, compare }: { dims: DimensionSummary[]; compare?: DimensionSummary[] }) {
  const [active, setActive] = useState<string | null>(null)
  const [table, setTable] = useState(false)
  const id = useId()
  if (dims.length < 3) return <DimTable dims={dims} />
  const cx = 150, cy = 140, R = 100
  const pt = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / dims.length - Math.PI / 2
    return [cx + Math.cos(a) * R * (v / 4), cy + Math.sin(a) * R * (v / 4)] as const
  }
  const poly = (vals: number[]) => vals.map((v, i) => pt(i, v).join(',')).join(' ')
  const sel = dims.find((d) => d.key === active)
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" className="text-xs text-accent underline" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {table ? <DimTable dims={dims} /> : (
        <>
          <svg viewBox="-60 0 420 285" className="mx-auto w-full max-w-md overflow-visible" role="group" aria-labelledby={`${id}-t`}>
            <title id={`${id}-t`}>Skill radar: average rubric grade per dimension, 0 to 4</title>
            {[1, 2, 3, 4].map((lv) => (
              <polygon key={lv} points={poly(dims.map(() => lv))} fill="none" stroke="var(--line)" strokeWidth={lv === 4 ? 1.2 : 0.7} />
            ))}
            {dims.map((_, i) => {
              const [x, y] = pt(i, 4)
              return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--line)" strokeWidth="0.7" />
            })}
            {compare && (
              <polygon points={poly(dims.map((d) => compare.find((c) => c.key === d.key)?.average ?? 0))}
                fill="color-mix(in oklab, var(--violet) 14%, transparent)" stroke="var(--violet)" strokeDasharray="4 3" strokeWidth="1.5" />
            )}
            <polygon points={poly(dims.map((d) => d.average))} fill="color-mix(in oklab, var(--accent) 22%, transparent)" stroke="var(--accent)" strokeWidth="2" />
            {dims.map((d, i) => {
              const [x, y] = pt(i, d.average)
              const [lx, ly] = pt(i, 4.6)
              return (
                <g key={d.key}>
                  <circle cx={x} cy={y} r={active === d.key ? 7 : 5} fill="var(--accent)" stroke="var(--surface)" strokeWidth="2"
                    tabIndex={0} role="button" aria-label={`${d.label}: ${d.average} of 4 across ${d.samples} answers`}
                    onMouseEnter={() => setActive(d.key)} onFocus={() => setActive(d.key)} onMouseLeave={() => setActive(null)} onBlur={() => setActive(null)}
                    style={{ cursor: 'pointer', outline: 'none' }} />
                  <text x={lx} y={ly} textAnchor={lx < cx - 5 ? 'end' : lx > cx + 5 ? 'start' : 'middle'} dominantBaseline="middle"
                    fontSize="12" fill="var(--muted)">{d.label.split(' ')[0]}</text>
                </g>
              )
            })}
          </svg>
          <p className="min-h-5 text-center text-sm text-muted" aria-live="polite">
            {sel ? `${sel.label}: ${sel.average}/4 (${sel.samples} answer${sel.samples === 1 ? '' : 's'})` : 'Hover or focus a point for details.'}
          </p>
        </>
      )}
    </div>
  )
}

export function DimTable({ dims }: { dims: DimensionSummary[] }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Average rubric grade per dimension</caption>
      <thead><tr className="text-left text-muted"><th className="py-1.5 font-medium">Dimension</th><th className="font-medium">Avg (0–4)</th><th className="font-medium">Answers</th></tr></thead>
      <tbody>
        {dims.map((d) => (
          <tr key={d.key} className="border-t border-line">
            <td className="py-1.5">{d.label}</td>
            <td><span className="inline-flex items-center gap-2"><span className="h-1.5 rounded bg-accent" style={{ width: `${d.average * 12}px` }} aria-hidden />{d.average}</span></td>
            <td>{d.samples}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Practice-estimate trend with markers for rubric changes and a table alternative. */
export function TrendChart({ points }: { points: ProgressPoint[] }) {
  const [table, setTable] = useState(false)
  const valid = points.filter((p) => p.overall != null)
  const W = 320, H = 140, P = 22
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, points.length - 1)
  const y = (v: number) => H - P - (v / 100) * (H - 2 * P)
  let path = ''
  points.forEach((p, i) => {
    if (p.overall == null) return
    path += `${path ? 'L' : 'M'}${x(i)},${y(p.overall)} `
  })
  return (
    <div>
      <div className="mb-1 flex justify-end">
        <button type="button" className="text-xs text-accent underline" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {table || valid.length === 0 ? (
        <table className="w-full text-sm">
          <caption className="sr-only">Practice estimates over time</caption>
          <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Date</th><th className="font-medium">Session</th><th className="font-medium">Estimate</th><th className="font-medium">Rubric</th></tr></thead>
          <tbody>{points.map((p) => (
            <tr key={p.session_id} className="border-t border-line"><td className="py-1">{date(p.date)}</td><td className="max-w-40 truncate">{p.title}</td><td>{p.overall ?? 'incomplete'}</td><td>{p.rubric_version}</td></tr>
          ))}</tbody>
        </table>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Practice estimates for the last ${points.length} sessions: ${valid.map((p) => p.overall).join(', ')}`}>
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="0.7" />
              <text x={4} y={y(v)} fontSize="9" fill="var(--muted)" dominantBaseline="middle">{v}</text>
            </g>
          ))}
          <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" />
          {points.map((p, i) => p.overall != null && (
            <circle key={p.session_id} cx={x(i)} cy={y(p.overall)} r="3.5" fill={i > 0 && points[i - 1]!.rubric_version !== p.rubric_version ? 'var(--violet)' : 'var(--accent)'} />
          ))}
        </svg>
      )}
    </div>
  )
}

/** Position of a timeline block in percent, at least 3% wide and never past the end of the bar. */
export function spanStyle(start: number, end: number, total: number): { left: string; width: string } {
  const width = Math.min(100, Math.max(3, ((end - start) / total) * 100))
  const left = Math.min(Math.max(0, (start / total) * 100), 100 - width)
  return { left: `${left}%`, width: `${width}%` }
}

/** Question timeline: when each question was asked/answered, with optional presence buckets. */
export function Timeline({ report, onSelect }: { report: Report; onSelect: (ref: string) => void }) {
  const [table, setTable] = useState(false)
  const total = Math.max(1, report.session.duration_ms, ...report.timeline.map((e) => e.t_ms ?? 0))
  const spans: { ref: string; start: number; end: number; status: string }[] = []
  for (const q of report.questions) {
    const asked = report.timeline.find((e) => e.ref === q.ref && e.event === 'asked')
    const fu = q.followup ? report.timeline.filter((e) => e.ref === q.followup!.ref && e.event !== 'asked').at(-1) : undefined
    const done = fu ?? report.timeline.find((e) => e.ref === q.ref && e.event !== 'asked')
    // A question that was on screen when the interview ended early has no answer time: leave it off the bar.
    if (asked?.t_ms != null && q.status !== 'not_reached') spans.push({ ref: q.ref, start: asked.t_ms, end: done?.t_ms ?? asked.t_ms, status: q.status })
  }
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" className="text-xs text-accent underline" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? 'Show timeline' : 'Show as table'}
        </button>
      </div>
      {table ? (
        <table className="w-full text-sm">
          <caption className="sr-only">Timeline of questions</caption>
          <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Time</th><th className="font-medium">Event</th><th className="font-medium">Question</th></tr></thead>
          <tbody>{report.timeline.map((e, i) => (
            <tr key={i} className="border-t border-line"><td className="py-1">{duration(e.t_ms)}</td><td>{e.event}</td><td>{e.ref}</td></tr>
          ))}</tbody>
        </table>
      ) : (
        <div>
          <div className="relative h-12 rounded-xl bg-surface-2" role="list" aria-label="Question timeline">
            {spans.map((s) => (
              <button key={s.ref} type="button" role="listitem" onClick={() => onSelect(s.ref)}
                className={`absolute top-2 h-8 min-w-6 rounded-lg text-xs font-medium ${s.status === 'skipped' ? 'bg-warn-soft text-warn' : 'bg-accent text-on-accent'}`}
                style={spanStyle(s.start, s.end, total)}
                aria-label={`${s.ref}: ${duration(s.start)} to ${duration(s.end)}, ${s.status}`}>
                {s.ref}
              </button>
            ))}
          </div>
          {report.presence.buckets.length > 0 && (
            <div className="relative mt-2 h-3 rounded bg-surface-2" aria-hidden>
              {report.presence.buckets.map((b, i) => {
                const q = report.questions.find((x) => x.ref === b.turn_label || x.followup?.ref === b.turn_label)
                const asked = report.timeline.find((e) => e.ref === (q?.ref ?? '') && e.event === 'asked')?.t_ms ?? 0
                const ok = (b.metrics.facing_camera_ratio ?? 0.5) >= 0.5
                return <span key={i} className={`absolute top-0 h-3 rounded-sm ${ok ? 'bg-accent/50' : 'bg-violet/50'}`}
                  style={{ left: `${((asked + b.start_ms) / total) * 100}%`, width: `${Math.max(0.5, (b.duration_ms / total) * 100)}%` }} />
              })}
            </div>
          )}
          <div className="mt-1 flex justify-between text-xs text-muted"><span>0:00</span><span>{duration(total)}</span></div>
        </div>
      )}
    </div>
  )
}
