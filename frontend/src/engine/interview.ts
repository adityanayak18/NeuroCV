/** One interview from first question to last. Port of the second half of services/interview_engine.py. */
import { ApiError } from '../lib/errors'
import type { Evaluation, ProfileContext, QuestionMode, SessionConfig, SessionView, TelemetryMetrics, Turn } from '../lib/types'
import { BANK_VERSION, questionFor, type OrderEntry, type Question } from './bank'
import { head, len, strip } from './py'
import { RULES } from './rules'
import { evaluate } from './scoring'
import { decideFollowup, MAX_FOLLOWUPS, selectQuestions, type Rng } from './selection'

export const MAX_ANSWER_CHARS = 8000
const TURN_TIME_CAP_MS = 20 * 60 * 1000

export interface SpeechMeta {
  source: 'typed' | 'speech' | 'mixed'
  speech_ms?: number | null
  spoken_words?: number | null
}

/** A question as saved. Times are milliseconds since 1970. */
export interface StoredTurn {
  id: string
  position: number
  kind: 'primary' | 'followup'
  parent_turn_id: string | null
  question_id: string
  prompt: string
  mode: QuestionMode
  status: Turn['status']
  answer_text: string | null
  draft_text: string | null
  draft_revision: number
  hints_used: number
  evaluation: Evaluation | null
  asked_at: number | null
  answered_at: number | null
  elapsed_ms: number | null
  speech: SpeechMeta | null
  /** Key of the submission that closed this question, so a retry never counts twice. */
  answer_key: string | null
}

/** An interview as saved, including its questions and answers. */
export interface StoredSession {
  id: string
  title: string
  status: SessionView['status']
  config: SessionConfig
  order: OrderEntry[]
  current_index: number
  followups_used: number
  rubric_version: string
  bank_version: string
  created_at: number
  updated_at: number
  turns: StoredTurn[]
  /** Headline of the report, kept here so history and progress don't load every report. */
  result: { status: 'complete' | 'incomplete'; overall: number | null; rubric_version: string; dimensions: Record<string, number> } | null
}

export interface TelemetryBucket {
  turn_id: string
  start_ms: number
  duration_ms: number
  metrics: TelemetryMetrics
}

/** What the engine needs from outside, replaceable in tests. */
export interface Env {
  now(): number
  id(prefix: string): string
  rng(): Rng
}

export const iso = (ms: number): string => new Date(ms).toISOString()
export const notFound = (what: string): ApiError =>
  new ApiError(404, 'NOT_FOUND', `${what} was not found.`, 'Return to History and choose another item.')

// ------------------------------------------------------------------------ views

export const turnsInOrder = (s: StoredSession): StoredTurn[] =>
  [...s.turns].sort((a, b) => a.position - b.position || (a.kind === 'primary' ? 0 : 1) - (b.kind === 'primary' ? 0 : 1))

/** The question from the bank that a turn, or its follow-up, belongs to. */
export function questionOf(s: StoredSession, t: StoredTurn): Question {
  const entry = s.order.find((e) => e.qid === t.question_id)
  if (!entry) throw notFound('Question')
  return questionFor(entry)
}

/** Time spent on one finished question: the measured on-screen time, never more than the time between asking and
 * answering or 20 minutes, so a tab left open overnight can't inflate the interview. */
export function turnActiveMs(t: StoredTurn): number | null {
  if (t.asked_at === null || t.answered_at === null) return null
  const wall = Math.max(0, t.answered_at - t.asked_at)
  return Math.max(0, Math.min(t.elapsed_ms ?? wall, wall, TURN_TIME_CAP_MS))
}
export const elapsedMs = (s: StoredSession): number => s.turns.reduce((n, t) => n + (turnActiveMs(t) ?? 0), 0)

function turnView(s: StoredSession, t: StoredTurn): Turn {
  const q = questionOf(s, t)
  const guided = s.config.practice === 'guided'
  return {
    id: t.id, position: t.position, kind: t.kind, parent_turn_id: t.parent_turn_id, question_id: t.question_id, prompt: t.prompt,
    mode: t.mode, status: t.status, answer_text: t.answer_text, draft_text: t.draft_text, draft_revision: t.draft_revision,
    hints_used: t.hints_used, hints: q.hints.slice(0, t.hints_used), hints_available: guided ? q.hints.length : 0,
    competencies: q.competencies, evaluation: guided || s.status === 'completed' ? t.evaluation : null,
    asked_at: t.asked_at === null ? null : iso(t.asked_at), answered_at: t.answered_at === null ? null : iso(t.answered_at),
  }
}

export function sessionView(s: StoredSession): SessionView {
  const turns = turnsInOrder(s)
  const current = turns.find((t) => t.status === 'asked')?.id ?? null
  return {
    id: s.id, title: s.title, status: s.status, config: s.config, planned: s.order.length, current_index: s.current_index,
    current_turn_id: current, followups_used: s.followups_used, max_followups: MAX_FOLLOWUPS,
    all_answered: current === null && s.status !== 'completed', has_report: s.result !== null, rubric_version: s.rubric_version,
    bank_version: s.bank_version, elapsed_ms: elapsedMs(s), created_at: iso(s.created_at), updated_at: iso(s.updated_at),
    turns: turns.map((t) => turnView(s, t)),
  }
}

// ------------------------------------------------------------------- operations

function sessionTitle(cfg: SessionConfig): string {
  const role = cfg.role === 'custom' ? cfg.custom_role_title : RULES.role_labels[cfg.role]
  const capital = (x: string) => x[0]!.toUpperCase() + x.slice(1)
  return `${capital(cfg.seniority)} ${role} · ${capital(cfg.mode)} · ${cfg.length}Q`
}

const newTurn = (id: string, t: Pick<StoredTurn, 'position' | 'kind' | 'question_id' | 'prompt' | 'mode' | 'status' | 'asked_at'>,
  parent: string | null = null): StoredTurn => ({
  ...t, id, parent_turn_id: parent, answer_text: null, draft_text: null, draft_revision: 0, hints_used: 0, evaluation: null,
  answered_at: null, elapsed_ms: null, speech: null, answer_key: null,
})

export function createSession(env: Env, id: string, config: SessionConfig, context: ProfileContext | null,
  recent: Map<string, number>): StoredSession {
  const order = selectQuestions(config, config.use_context ? context : null, recent, env.rng())
  const now = env.now()
  return {
    id, title: sessionTitle(config), status: 'active', config, order, current_index: 0, followups_used: 0,
    rubric_version: RULES.rubric_version, bank_version: BANK_VERSION, created_at: now, updated_at: now, result: null,
    turns: order.map((entry, i) => {
      const q = questionFor(entry)
      return newTurn(env.id('trn'), {
        position: i, kind: 'primary', question_id: q.id, prompt: q.prompt, mode: q.mode, status: i ? 'pending' : 'asked', asked_at: i ? null : now,
      })
    }),
  }
}

function requireActive(s: StoredSession): void {
  if (s.status === 'completed') {
    throw new ApiError(409, 'SESSION_COMPLETED', 'This interview is already finished.', 'Open the review to see your report.')
  }
  if (s.status === 'paused') {
    throw new ApiError(409, 'SESSION_PAUSED', 'This interview is paused.', 'Resume the interview to continue.')
  }
}

function openTurn(s: StoredSession, id: string): StoredTurn {
  const t = s.turns.find((x) => x.id === id)
  if (!t) throw notFound('Question')
  if (t.status !== 'asked') {
    throw new ApiError(409, 'STALE_TURN', 'That question is no longer the active one.',
      'Reload the interview to continue from the current question.')
  }
  return t
}

function advance(s: StoredSession, now: number): void {
  s.current_index += 1
  const next = s.turns.find((t) => t.kind === 'primary' && t.position === s.current_index)
  if (next) {
    next.status = 'asked'
    next.asked_at = now
  }
  s.updated_at = now
}

const alreadyClosed = (s: StoredSession, key: string): boolean => s.turns.some((t) => t.answer_key === key)

export function submitAnswer(env: Env, s: StoredSession, turnId: string,
  body: { text: string; idempotency_key: string; elapsed_ms?: number; speech?: SpeechMeta }): void {
  if (alreadyClosed(s, body.idempotency_key)) return // the same submit again: nothing left to do
  requireActive(s)
  const t = openTurn(s, turnId)
  const text = strip(body.text)
  if (!text) throw new ApiError(422, 'EMPTY_ANSWER', 'The answer is empty.', 'Write an answer first, or use Skip.')
  if (len(text) > MAX_ANSWER_CHARS) {
    throw new ApiError(422, 'ANSWER_TOO_LONG', `Answers are limited to ${MAX_ANSWER_CHARS} characters.`,
      'Shorten your answer; your text is still in the editor.')
  }
  const now = env.now()
  Object.assign(t, {
    answer_text: text, status: 'answered', answered_at: now, answer_key: body.idempotency_key, elapsed_ms: body.elapsed_ms ?? null,
    draft_text: null, speech: body.speech ?? null,
  } satisfies Partial<StoredTurn>)
  const q = questionOf(s, t)
  if (t.kind === 'primary') {
    t.evaluation = evaluate(q, text)
    const probe = decideFollowup(q, t.evaluation, s.config.followups, s.followups_used)
    if (probe !== null) {
      s.followups_used += 1
      s.turns.push(newTurn(env.id('trn'), {
        position: t.position, kind: 'followup', question_id: t.question_id, prompt: probe, mode: t.mode, status: 'asked', asked_at: now,
      }, t.id))
      s.updated_at = now
      return
    }
  } else {
    // A follow-up can only add to the original answer, so both are assessed together.
    const parent = s.turns.find((x) => x.id === t.parent_turn_id)
    if (!parent) throw notFound('Parent question')
    parent.evaluation = { ...evaluate(q, [parent.answer_text, text].filter(Boolean).join('\n')), combined_with_followup: true }
  }
  advance(s, now)
}

export function skipTurn(env: Env, s: StoredSession, turnId: string, key: string): void {
  if (alreadyClosed(s, key)) return
  requireActive(s)
  const t = openTurn(s, turnId)
  const now = env.now()
  Object.assign(t, { status: 'skipped', answered_at: now, answer_key: key } satisfies Partial<StoredTurn>)
  if (t.kind === 'primary') t.evaluation = evaluate(questionOf(s, t), null, true)
  advance(s, now)
}

export function requestHint(s: StoredSession, turnId: string): string[] {
  requireActive(s)
  if (s.config.practice !== 'guided') {
    throw new ApiError(403, 'HINTS_DISABLED', 'Hints are hidden in realistic simulation.', 'Switch to guided practice for hints.')
  }
  const t = openTurn(s, turnId)
  const { hints } = questionOf(s, t)
  t.hints_used = Math.min(t.hints_used + 1, hints.length)
  return hints.slice(0, t.hints_used)
}

export function saveDraft(s: StoredSession, turnId: string, text: string, revision: number): { saved: boolean; revision: number; reason?: string } {
  const t = openTurn(s, turnId)
  if (revision <= t.draft_revision) return { saved: false, revision: t.draft_revision, reason: 'stale_revision' }
  t.draft_text = head(strip(text), 50_000)
  t.draft_revision = revision
  return { saved: true, revision }
}

export function setPaused(env: Env, s: StoredSession, paused: boolean): void {
  if (s.status !== (paused ? 'active' : 'paused')) return
  s.status = paused ? 'paused' : 'active'
  s.updated_at = env.now()
}
