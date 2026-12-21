/** The local coach: answers from the person's own reports, always citing them. Port of services/coach_chatbot.py. */
import type { Citation, CoachAction, ProfileContext, Report, ReportQuestion } from '../lib/types'
import { QUESTIONS } from './bank'
import { fill, fixed, float, head, rx } from './py'
import { COACH_CAPABILITY, modeOf, RULES } from './rules'
import { Analyzer, starRewrite, stems } from './scoring'

export interface SavedReport {
  session: { id: string; title: string; rubric_version: string }
  report: Report
}
export interface Reply {
  content: string
  citations: Citation[]
  actions: CoachAction[]
}
type Source = Citation & { text: string }

// ---------------------------------------------------------------------- sources

const cite = (session: SavedReport['session'], n: number, q: ReportQuestion): Citation =>
  ({ ref: `S${n + 1}-${q.ref}`, label: `${session.title} · ${q.ref}`, session_id: session.id, turn_id: q.turn_id })

function collectSources(context: ProfileContext, reports: SavedReport[]): Source[] {
  const out: Source[] = []
  const fact = (ref: string, label: string, text: string) => out.push({ ref, label, session_id: null, turn_id: null, text })
  if (context.confirmed) {
    if (context.skills.length) fact('CTX-skills', 'Confirmed skills', context.skills.join(', '))
    context.projects.forEach((p, i) => fact(`CTX-P${i + 1}`, `Project: ${p.name}`, `${p.name}. ${p.summary}`))
    if (context.jd_requirements.length) fact('CTX-JD', 'Job description requirements', context.jd_requirements.join('; '))
  }
  reports.forEach(({ session, report }, n) => {
    for (const q of report.questions) {
      out.push({ ...cite(session, n, q),
        text: `Question: ${q.prompt}\nAnswer: ${q.answer || '(none)'}\nGap: ${q.evaluation?.gap ?? ''}\nFix: ${q.evaluation?.fix ?? ''}` })
    }
  })
  return out
}

function retrieve(query: string, sources: Source[], k = 4): Source[] {
  const words = new Set(stems(query).filter((w) => w.length > 2))
  if (!words.size) return sources.slice(0, k)
  return sources.map((source) => {
    const has = new Set(stems(source.text))
    return { source, overlap: [...words].filter((w) => has.has(w)).length }
  }).filter((x) => x.overlap).sort((a, b) => b.overlap - a.overlap).slice(0, k).map((x) => x.source)
}

function findQuestion(reports: SavedReport[], turnId: string | null): { q: ReportQuestion; session: SavedReport['session']; n: number } | null {
  for (const [n, { session, report }] of reports.entries()) {
    const q = report.questions.find((x) => (turnId === null ? x.evaluation?.status === 'assessed' : x.turn_id === turnId))
    if (q) return { q, session, n }
  }
  return null
}

// ------------------------------------------------------------------------- gaps

interface Gap { key: string; label: string; average: number; samples: number }

/** Dimensions across all reports, weakest first. */
function recurringGaps(reports: SavedReport[]): Gap[] {
  const totals = new Map<string, { label: string; scores: number[] }>()
  for (const q of reports.flatMap((r) => r.report.questions)) {
    if (q.evaluation?.status !== 'assessed') continue
    for (const d of q.evaluation.dims) {
      const t = totals.get(d.key) ?? { label: d.label, scores: [] }
      t.label = d.label
      t.scores.push(d.score)
      totals.set(d.key, t)
    }
  }
  return [...totals].map(([key, { label, scores }]) => ({ key, label, average: scores.reduce((a, b) => a + b, 0) / scores.length, samples: scores.length }))
    .sort((a, b) => a.average - b.average || b.samples - a.samples)
}

function mostMissed(reports: SavedReport[], n: number): string[] {
  const counts = new Map<string, number>()
  for (const c of reports.flatMap((r) => r.report.questions.flatMap((q) => q.evaluation?.concepts_missing ?? []))) counts.set(c, (counts.get(c) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, n).map(([c]) => c)
}

const isWeak = (q: ReportQuestion, key: string): boolean => (q.evaluation?.dims ?? []).some((d) => d.key === key && d.score <= 2)
const drill = (g: Gap): CoachAction =>
  ({ type: 'start_session', label: `Drill ${g.label}`, setup: { mode: modeOf(g.key), length: 3, practice: 'guided' } })
const fixFor = (g: Gap): string => fill(RULES.fixes[g.key]!, 'missing', 'the missing concepts')
const needMore = (purpose: string): Reply => ({ content: `I need at least one ${purpose} Start a 3-question guided session and come back.`, citations: [],
  actions: [{ type: 'start_session', label: 'Start a 3-question session' }] })

// ---------------------------------------------------------------------- intents

const INTENTS: [name: 'study_plan' | 'micro_drill' | 'priority', pattern: RegExp][] = [
  ['study_plan', rx('<b>(study|practi[cs]e|learning|weekly|5[- ]day)[<s>]+plan<b>|<b>plan (for|my) (practi|study)', 'i')],
  ['micro_drill', rx('<b>(micro[- ]?)?drills?<b>|<b>exercises?<b>', 'i')],
  ['priority', rx('<b>(practi[cs]e|work on|focus on|improve|start with|fix)<b>[^\\n]{0,20}<b>(first|next|most)<b>|<b>weak(est|ness(es)?)<b>|'
    + '<b>where (should|do) i (start|begin)<b>|<b>what (should|do) i (work on|improve|practi[cs]e)<b>|<b>biggest (gap|problem)<b>', 'i')],
]
/** Common coaching requests typed as free text, answered from the reports rather than by keyword search. */
export const detectIntent = (text: string): 'study_plan' | 'micro_drill' | 'priority' | null => INTENTS.find(([, p]) => p.test(text))?.[0] ?? null

// ---------------------------------------------------------------------- replies

function priority(reports: SavedReport[]): Reply {
  const [top, second] = recurringGaps(reports)
  if (!top) return needMore('session with assessed answers to tell what to practise first.')
  const citations = reports.flatMap(({ session, report }, n) =>
    report.questions.filter((q) => q.evaluation?.status === 'assessed' && isWeak(q, top.key)).map((q) => cite(session, n, q)))
  const missed = mostMissed(reports, 3)
  const lines = [`**Practise ${top.label} first.** It is your lowest dimension: average ${fixed(top.average, 1)}/4 over `
    + `${top.samples} assessed answer${top.samples !== 1 ? 's' : ''}.`, '', fixFor(top)]
  if (top.key === 'correctness' && missed.length) lines.push(`Concepts you missed most often: ${missed.join(', ')}.`)
  if (second) lines.push('', `After that: **${second.label}** (average ${fixed(second.average, 1)}/4).`)
  return { content: lines.join('\n'), citations: citations.slice(0, 4), actions: [drill(top), { type: 'study_plan', label: 'Build a study plan' }] }
}

function plan(action: 'micro_drill' | 'study_plan', reports: SavedReport[]): Reply {
  const weakest = recurringGaps(reports).slice(0, 3)
  const top = weakest[0]
  if (!top) return needMore('completed session with assessed answers to find recurring gaps.')
  const cited = weakest.flatMap((g) => reports.flatMap(({ session, report }, n) => {
    const q = report.questions.find((x) => isWeak(x, g.key))
    return q ? [cite(session, n, q)] : []
  }))
  const citations = [...new Map(cited.map((c) => [c.ref, c])).values()].slice(0, 4)
  if (action === 'micro_drill') {
    const drills = weakest.map((g, i) => `${i + 1}. **${g.label}** (avg ${fixed(g.average, 1)}/4 over ${g.samples} answer(s)) — ${fixFor(g)} `
      + `Practise with a 3-question ${modeOf(g.key)} session in guided mode, answering in under 2 minutes each.`)
    return { content: ['**Three micro-drills from your recurring gaps** (about 10 minutes each)', '', ...drills].join('\n'), citations, actions: [drill(top)] }
  }
  const days = [
    `Day 1 — Review the rubric for **${top.label}** and rewrite one past answer using the coach.`,
    `Day 2 — Study these concepts you missed: ${mostMissed(reports, 3).join(', ') || 'your weakest topics'}. Write a 5-sentence explanation of each.`,
    `Day 3 — 3-question guided session focused on **${(weakest[1] ?? top).label}**.`,
    'Day 4 — Record a spoken answer to one question and compare it with the improved example from your report.',
    'Day 5 — 5-question realistic simulation; compare the result with your previous sessions in History.',
  ]
  return { content: `**5-day study plan from your recurring gaps**\n\n${days.map((d) => `- ${d}`).join('\n')}`, citations,
    actions: [{ type: 'start_session', label: 'Start Day 3 session', setup: { length: 3, practice: 'guided' } }] }
}

function aboutAnswer(action: string, turnRef: string | null, reports: SavedReport[]): Reply {
  const found = findQuestion(reports, turnRef)
  if (!found) {
    return { content: 'Select a session question first (open a review and choose “Coach this answer”), or attach a session to this thread.',
      citations: [], actions: [] }
  }
  const { q, session, n } = found
  const ev = q.evaluation
  const citations = [cite(session, n, q)]
  const missing = ev?.concepts_missing ?? []
  if (action === 'explain') {
    const lines = [`**Why ${q.ref} scored ${ev && ev.score !== null ? float(ev.score) : '—'}/100** (rubric ${session.rubric_version})`, '',
      ...(ev?.dims ?? []).map((d) => `- ${d.label}: **${d.score}/4** — ${d.note}`)]
    if (missing.length) lines.push(`\nNot yet covered: ${missing.join(', ')}.`)
    lines.push(`\nMost valuable fix: ${ev?.fix ?? ''}`)
    return { content: lines.join('\n'), citations,
      actions: [{ type: q.mode === 'behavioral' ? 'star_rewrite' : 'restructure', label: 'Rewrite this answer', turn_ref: q.turn_id }] }
  }
  if (!q.answer) {
    return { content: `${q.ref} has no answer to rewrite (it was ${q.status.replaceAll('_', ' ')}). Try answering it in a short guided session first.`,
      citations, actions: [] }
  }
  if (action === 'star_rewrite') {
    const weak = (ev?.dims ?? []).filter((d) => d.score <= 1).map((d) => `what happened for **${d.label}**`)
    const ask = weak.length ? `\n\nTo complete it, tell me (only real details): ${weak.join('; ')}` : ''
    return { content: starRewrite(q.answer) + ask, citations, actions: [] }
  }
  const direct: string[] = []
  const how: string[] = []
  const trade: string[] = []
  for (const { text } of new Analyzer(q.answer).sents) {
    const a = new Analyzer(text)
    ;(a.count(RULES.tradeoff).hits ? trade : a.count(RULES.reason).hits ? how : direct).push(text)
  }
  const out = ['**Restructured answer** (your sentences, reordered; bracketed parts need your own content)', '',
    `1. **Direct answer:** ${direct.slice(0, 2).join(' ') || '[One sentence that answers the question directly]'}`,
    `2. **How / why it works:** ${how.slice(0, 3).join(' ') || '[Explain the mechanism with “because…”]'}`,
    `3. **Trade-offs & edge cases:** ${trade.slice(0, 2).join(' ') || '[When would this approach be the wrong choice?]'}`,
    '4. **Example:** [A short concrete example from your experience or a simple scenario]']
  if (missing.length) out.push(`\nConcepts to add in your own words: ${missing.join(', ')}.`)
  const bank = QUESTIONS.get(q.question_id)
  if (bank) out.push(`\nReference outline: ${bank.outline}`)
  return { content: out.join('\n'), citations, actions: [] }
}

const WHITESPACE = rx('[<s>]+', 'g')

export function localReply(action: string, text: string, turnRef: string | null, context: ProfileContext, reports: SavedReport[]): Reply {
  const wanted = (action === 'ask' ? detectIntent(text) : null) ?? action
  if (wanted === 'priority') return priority(reports)
  if (wanted === 'micro_drill' || wanted === 'study_plan') return plan(wanted, reports)
  if (wanted !== 'ask') return aboutAnswer(wanted, turnRef, reports)
  const hits = retrieve(text, collectSources(context, reports))
  if (!hits.length) {
    return { content: `I couldn't find anything related in your confirmed context or attached sessions. ${COACH_CAPABILITY}`, citations: [],
      actions: [{ type: 'study_plan', label: 'Build a study plan' }, { type: 'micro_drill', label: 'Suggest micro-drills' }] }
  }
  return {
    content: ['Here is what your saved material says about that:', '',
      ...hits.map((h) => `- **${h.label}** [${h.ref}]: ${head(h.text.replace(WHITESPACE, ' '), 260)}`), '', `_${COACH_CAPABILITY}_`].join('\n'),
    citations: hits.map(({ ref, label, session_id, turn_id }) => ({ ref, label, session_id, turn_id })),
    actions: [],
  }
}
