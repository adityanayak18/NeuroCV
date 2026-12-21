/** Which questions an interview asks, and when it follows up. Port of the first half of services/interview_engine.py. */
import { ApiError } from '../lib/errors'
import type { Evaluation, ProfileContext, QuestionMode, SessionConfig } from '../lib/types'
import { candidates, cleanFact, personalisedQuestion, QUESTIONS, type FactKind, type OrderEntry, type Question } from './bank'
import { compare } from './py'
import { RULES } from './rules'

export const MAX_FOLLOWUPS = 2
export const RECENT_WINDOW = 5

/** The source of chance, replaceable so tests can replay Python's. */
export interface Rng {
  random(): number
  /** A whole number from 0 up to, but not including, `n`. */
  below(n: number): number
}
export const chance: Rng = { random: Math.random, below: (n) => Math.floor(Math.random() * n) }

/** Last session's questions are pushed back hardest, older ones less, so small pools still rotate. */
function recencyPenalty(id: string, recent: Map<string, number>): number {
  const age = recent.get(id)
  return age === undefined ? 0 : 3 - (2 * Math.min(age, RECENT_WINDOW - 1)) / (RECENT_WINDOW - 1)
}

export function selectQuestions(cfg: SessionConfig, context: ProfileContext | null, recent: Map<string, number>, rng: Rng): OrderEntry[] {
  const target = Math.max(1, Math.min(3, RULES.seniority_target[cfg.seniority] + RULES.diff_shift[cfg.difficulty]))
  const cycle: QuestionMode[] = ['technical', 'behavioral', 'design']
  const modes = Array.from({ length: cfg.length }, (_, i) => (cfg.mode === 'mixed' ? cycle[i % 3]! : cfg.mode))
  const needed = new Map<QuestionMode, number>()
  for (const m of modes) needed.set(m, (needed.get(m) ?? 0) + 1)

  const personal: Question[] = []
  if (cfg.use_context && context?.confirmed) {
    type Fact = [mode: QuestionMode, kind: FactKind, value: string]
    const facts: Fact[] = [
      ...context.projects.slice(0, 2).map((p): Fact => ['behavioral', 'project', p.name]),
      ...context.skills.slice(0, 3).map((s): Fact => ['technical', 'skill', s]),
      ...context.jd_requirements.slice(0, 2).map((r): Fact => ['behavioral', 'requirement', r]),
    ]
    for (let i = facts.length - 1; i > 0; i--) {
      const j = rng.below(i + 1)
      const swap = facts[i]!
      facts[i] = facts[j]!
      facts[j] = swap
    }
    for (const [mode, kind, value] of facts) {
      if (personal.length >= (cfg.length === 3 ? 1 : 2)) break
      if (!needed.get(mode) || !cleanFact(value)) continue
      const q = personalisedQuestion(kind, value)
      if (personal.some((p) => p.id === q.id)) continue
      personal.push(q)
      needed.set(mode, needed.get(mode)! - 1)
    }
  }

  const used = new Set(personal.map((q) => q.id))
  const byMode = new Map<QuestionMode, Question[]>()
  for (const [mode, n] of needed) {
    const picks = candidates(cfg.role, mode).filter((q) => !used.has(q.id))
      .map((q) => ({ q, rank: Math.abs(q.difficulty - target) + recencyPenalty(q.id, recent) + rng.random() * 0.9 }))
      .sort((a, b) => a.rank - b.rank || compare(a.q.id, b.q.id)).slice(0, n).map((x) => x.q)
    if (picks.length < n) throw new ApiError(500, 'BANK_COVERAGE', 'Not enough questions for this setup.', 'Choose a shorter interview.')
    picks.forEach((q) => used.add(q.id))
    byMode.set(mode, [...personal.filter((q) => q.mode === mode), ...picks])
  }
  return modes.map((mode) => {
    const q = byMode.get(mode)!.shift()!
    return { qid: q.id, mode: q.mode, snapshot: QUESTIONS.has(q.id) ? null : q }
  })
}

export function decideFollowup(q: Question, ev: Evaluation, followups: boolean, used: number): string | null {
  if (!followups || used >= MAX_FOLLOWUPS) return null
  if (ev.status !== 'assessed' || ev.flags.includes('off_topic') || (ev.score ?? 0) >= 85) return null
  const dims = new Map(ev.dims.map((d) => [d.key, d.score]))
  const weak = (key: string, max = 1) => (dims.get(key) ?? 4) <= max
  const missing = q.concepts.filter((c) => ev.concepts_missing.includes(c.label)).map((c) => c.id)
  const order = q.mode === 'technical' ? [...(weak('tradeoffs') ? ['tradeoffs'] : []), ...missing, 'edge']
    : q.mode === 'behavioral' ? ['result', 'action'].filter((k) => weak(k))
      : [...['failure', 'requirements'].filter((k) => weak(k)), ...missing]
  const probes = new Map(q.probes.map((p) => [p.target, p.text]))
  for (const target of order) {
    const text = probes.get(target) ?? (target === 'edge' ? undefined : RULES.generic_probes[target])
    if (text !== undefined) return text
  }
  return q.mode === 'technical' && weak('tradeoffs', 2) ? RULES.generic_probes.edge! : null
}
