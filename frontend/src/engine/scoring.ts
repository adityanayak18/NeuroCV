/**
 * Transparent, deterministic answer assessment. Port of backend/neurocv/services/scoring.py.
 *
 * Every dimension is graded 0–4 by the explicit rules below; the 0–100 number is a practice estimate computed from the
 * published weights. The rules detect structure, expected concepts and stated misconceptions; they cannot fully verify
 * open-ended technical correctness. Camera and microphone data are never an input.
 */
import type { DimScore, Evaluation, Report } from '../lib/types'
import type { Question } from './bank'
import { compare, fill, fixed, head, len, round, rx, strip, stripStart, sum } from './py'
import { RULES } from './rules'

// ---------------------------------------------------------------- text utilities

const NEGATIONS = new Set([...RULES.neg, 'dont', 'doesnt', 'isnt', 'cant'])
const STOP = new Set(RULES.stop)
const PAST = new Set(RULES.past)
const SUFFIXES = ['ization', 'isation', 'ations', 'ation', 'ingly', 'ing', 'edly', 'ed', 'ies', 'es', 'ly', 's']

function stem(word: string): string {
  let w = word.replaceAll("'", '')
  if (w.endsWith('ivity') && w.length > 8) w = `${w.slice(0, -5)}ive` // selectivity → selective, so it meets "selective"
  const suffix = SUFFIXES.find((s) => w.length > s.length + 2 && w.endsWith(s))
  if (suffix) w = w.slice(0, -suffix.length)
  // Drop a final "e" so singular and plural meet: clause/clauses → claus, write/writes/writing → writ.
  return w.length > 3 && w.endsWith('e') ? w.slice(0, -1) : w
}

/** True when most letters are outside Latin scripts (e.g. Devanagari, CJK): the rules only read English. */
function mostlyNonLatin(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? []
  return letters.length >= 4 && letters.filter((ch) => ch.codePointAt(0)! > 0x24f).length > letters.length / 2
}

export const tokens = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+(?:[%'][a-z0-9]*)?|%/g) ?? []
export const stems = (text: string): string[] => tokens(text).map(stem)

interface Sentence {
  start: number
  end: number
  text: string
}

function sentences(text: string): Sentence[] {
  const out: Sentence[] = []
  for (const m of text.matchAll(/[^.!?\n]+[.!?]?/g)) {
    const s = m[0]
    if (strip(s)) out.push({ start: m.index + s.length - stripStart(s).length, end: m.index + s.length, text: strip(s) })
  }
  return out
}

interface Match {
  found: boolean
  negated: boolean
  sentence: number | null
}
const MISS: Match = { found: false, negated: false, sentence: null }

const sentenceOf = (i: number, bounds: number[]): number | null => {
  const k = bounds.findIndex((b) => i < b)
  return k < 0 ? null : k
}
const negatedBefore = (i: number, words: string[]): boolean => words.slice(Math.max(0, i - 3), i).some((w) => NEGATIONS.has(w))

const cache = new Map<string, string[]>()
function stemsOf(phrase: string): string[] {
  let p = cache.get(phrase)
  if (!p) cache.set(phrase, (p = stems(phrase)))
  return p
}

/**
 * Finds a phrase in stemmed words. The last word may match as a prefix, for phrases written as stems ("synchroni").
 * Two- and three-word phrases also match in any order within a short span of one sentence ("faster lookups" ~ "makes
 * lookups faster").
 */
function findPhrase(phrase: string, words: string[], bounds: number[]): Match {
  const p = stemsOf(phrase)
  const n = p.length
  if (!n) return MISS
  const last = p[n - 1]!
  const hit = (i: number): Match => ({ found: true, negated: negatedBefore(i, words), sentence: sentenceOf(i, bounds) })
  for (let i = 0; i + n <= words.length; i++) {
    let ok = true
    for (let j = 0; ok && j < n - 1; j++) ok = words[i + j] === p[j]
    const end = words[i + n - 1]!
    if (ok && (end === last || (last.length >= 5 && end.startsWith(last)))) return hit(i)
  }
  if (n === 2 || n === 3) {
    const span = n + 2
    for (let i = 0; i < words.length; i++) {
      if (!p.includes(words[i]!)) continue
      if (sentenceOf(i, bounds) !== sentenceOf(Math.min(i + span, words.length) - 1, bounds)) continue
      const pool = words.slice(i, i + span)
      const all = p.every((w) => { // every phrase word, each used once
        const at = pool.indexOf(w)
        if (at >= 0) pool.splice(at, 1)
        return at >= 0
      })
      if (all) return hit(i)
    }
  }
  return MISS
}

const SYMBOL = rx("[^<w><s>'\\-]")

export class Analyzer {
  readonly lower: string
  readonly sents: Sentence[]
  readonly stems: string[] = []
  readonly toks: string[]
  private readonly bounds: number[] = []

  constructor(readonly text: string) {
    this.lower = text.toLowerCase()
    this.sents = sentences(text)
    for (const s of this.sents) {
      this.stems.push(...stems(s.text))
      this.bounds.push(this.stems.length)
    }
    this.toks = tokens(text)
  }

  has(phrase: string): Match {
    if (SYMBOL.test(phrase)) { // phrases with symbols, such as "o(1)", "n^2" or "a/b", are matched literally
      const p = phrase.toLowerCase()
      if (!this.lower.includes(p)) return MISS
      const k = this.sents.findIndex((s) => s.text.toLowerCase().includes(p))
      return { found: true, negated: false, sentence: k < 0 ? null : k }
    }
    return findPhrase(phrase.replaceAll('-', ' '), this.stems, this.bounds)
  }

  anyOf(phrases: string[]): Match {
    let best = MISS
    for (const ph of phrases) {
      const m = this.has(ph)
      if (m.found && !m.negated) return m
      if (m.found) best = m
    }
    return best
  }

  count(phrases: string[]): { hits: number; at: number[] } {
    let hits = 0
    const at: number[] = []
    for (const ph of phrases) {
      const m = this.has(ph)
      if (m.found && !m.negated) {
        hits++
        if (m.sentence !== null) at.push(m.sentence)
      }
    }
    return { hits, at }
  }
}

// ------------------------------------------------------------------- assessment

const NUMBER = rx('<b>[<d>]+(?:[.,][<d>]+)?[<s>]*(?:%|percent|x|hours?|days?|weeks?|minutes?|ms|seconds?|k|users?|people)?<b>')
const FIRST_PERSON = rx("<b>i<b>|<b>i'(?:ve|d)<b>|<b>my<b>")
const PRONOUN_I = rx('<b>i<b>')

/** Maps a count onto 0–4 using the ascending thresholds for grades 1 to 4. */
const band = (n: number, table: number[]): number => table.reduce((s, t, i) => (n >= t ? i + 1 : s), 0)
/** Plain wording for the "Why" column, e.g. "Trade-offs or limitations: none found". */
const found = (what: string, n: number): string => `${what}: ${n === 0 ? 'none' : n} found`
const labels = (q: Question): string[] => q.concepts.map((c) => c.label)
const reference = (q: Question): string => `Reference outline (from the question bank, not your answer): ${q.outline}`
const promptStems = (q: Question): Set<string> => new Set(tokens(q.prompt).filter((t) => !STOP.has(t) && t.length > 3).map(stem))

function isRelevant(a: Analyzer, q: Question): boolean {
  const hit = q.concepts.some((c) => a.anyOf([...c.keywords, ...c.alternatives]).found)
  const words = new Set(a.stems)
  const overlap = [...promptStems(q)].filter((s) => words.has(s)).length
  if (q.mode === 'behavioral') {
    // Stories rarely reuse the prompt's words; a first-person past-tense narrative counts as an attempt, and the STAR
    // dimensions then grade its quality.
    const pronoun = a.toks.some((t) => t === 'i' || t === 'we' || t === 'my' || t === 'our')
    const past = a.toks.some((t) => PAST.has(t) || (t.endsWith('ed') && t.length > 4))
    return hit || overlap >= 1 || (pronoun && past)
  }
  return hit || overlap >= 2
}

function stuffing(a: Analyzer): string[] {
  const flags: string[] = []
  const n = a.toks.length
  if (n >= 30 && new Set(a.toks).size / n < 0.35) flags.push('repetitive')
  if (n >= 8 && (a.toks.filter((t) => STOP.has(t)).length / n < 0.12 || a.text.split(',').length - 1 > n / 3)) flags.push('keyword_list')
  return flags
}

/** The sentence that supported the most findings, quoted exactly. */
function quote(a: Analyzer, at: number[]): Evaluation['evidence'] {
  if (!a.sents.length) return null
  const counts = new Map<number, number>()
  for (const i of at) counts.set(i, (counts.get(i) ?? 0) + 1)
  const best = [...counts].sort(([i, x], [j, y]) => y - x || i - j)[0]?.[0] ?? 0
  const s = a.sents[best]!
  let excerpt = strip(a.text.slice(s.start, s.end))
  const truncated = len(excerpt) > 220
  if (truncated) {
    const cut = head(excerpt, 220)
    excerpt = cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut
  }
  return { excerpt, start: len(a.text.slice(0, a.text.indexOf(excerpt))), truncated }
}

interface Graded {
  raw: [key: string, score: number, note: string][]
  at: number[]
}
/** Grade for the share of expected concepts that were covered. */
const covered = (c: number): number => (c === 0 ? 0 : c < 0.25 ? 1 : c < 0.5 ? 2 : c < 0.75 ? 3 : 4)

function gradeTechnical(a: Analyzer, q: Question, ev: Evaluation, coverage: number): Graded {
  const wrong = ev.misconceptions.length
  const corr = Math.max(0, covered(coverage) - wrong)
  const r = a.count(RULES.reason)
  const steps = a.count(RULES.steps).hits
  const examples = a.count(RULES.examples).hits
  const n = r.hits + Math.min(1, steps) + Math.min(1, examples)
  let reasoning = coverage > 0 ? band(n, [1, 1, 2, 4]) : Math.min(1, n)
  if (n === 0 && coverage > 0) reasoning = 1
  if (n >= 4 && coverage < 0.5) reasoning = 3
  const t = a.count(RULES.tradeoff)
  const trade = t.hits === 0 ? 0 : t.hits === 1 ? 2 : t.hits === 2 ? 3 : coverage >= 0.5 ? 4 : 3
  const average = a.toks.length / Math.max(1, a.sents.length)
  let clarity = 1
  if (average >= 6 && average <= 30) clarity++
  if (steps || examples || a.text.includes('\n')) clarity++
  const expected = new Set([...q.concepts.flatMap((c) => c.keywords.flatMap(stemsOf)), ...promptStems(q)])
  if (a.sents[0] && stems(a.sents[0].text).some((s) => expected.has(s))) clarity++
  if (ev.word_count < 12) clarity = Math.min(clarity, 1)
  return {
    raw: [
      ['correctness', corr, `Covered ${ev.concepts_hit.length} of ${q.concepts.length} expected concepts${wrong ? `; ${wrong} misconception(s) noted` : ''}`],
      ['reasoning', Math.min(reasoning, corr + 1), found('Explanations, steps or examples', n)],
      ['tradeoffs', Math.min(trade, corr + 1), found('Trade-offs or limitations', t.hits)],
      ['clarity', Math.min(clarity, corr + 2), `Average sentence length ${fixed(average, 0)} words`],
    ],
    at: [...r.at, ...t.at],
  }
}

function gradeBehavioral(a: Analyzer, ev: Evaluation, relevant: boolean): Graded {
  const situation = a.count(RULES.situation)
  const task = a.count(RULES.task)
  const i = a.toks.filter((t) => t === 'i').length
  const we = a.toks.filter((t) => t === 'we' || t === 'our' || t === 'us').length
  const actions: number[] = []
  a.sents.forEach((s, k) => {
    const st = stems(s.text)
    if (FIRST_PERSON.test(s.text.toLowerCase()) && RULES.action_verbs.some((v) => findPhrase(v, st, [st.length]).found)) actions.push(k)
  })
  const result = a.count(RULES.result)
  const figure = NUMBER.test(a.text)
  const reflection = a.count(RULES.reflection)
  let action = band(actions.length, [1, 1, 2, 3])
  let note = `${actions.length} sentence(s) describing your own actions`
  if (!actions.length && we > 0) {
    action = 1
    note = "Actions described only as 'we' — your personal role is unclear"
  } else if (we > 2 * Math.max(1, i) && action > 2) {
    action = 2
    note = "Mostly 'we' statements; personal contribution is partly unclear"
  }
  const outcome = result.hits === 0 ? 0 : figure ? (result.hits >= 2 ? 4 : 3) : 2
  const lesson = reflection.hits === 0 ? 0 : reflection.hits === 1 ? 3 : 4
  const cap = relevant ? (ev.concepts_hit.length ? 4 : 3) : 1
  return {
    raw: [
      ['situation', Math.min(band(situation.hits, [1, 1, 2, 3]), cap), found('Context details', situation.hits)],
      ['task', Math.min(band(task.hits, [1, 1, 2, 3]), cap), found('Your responsibility or goal', task.hits)],
      ['action', Math.min(action, cap), note],
      ['result', Math.min(outcome, cap), figure && result.hits ? 'Outcome with a figure' : found('Outcomes', result.hits)],
      ['reflection', Math.min(lesson, cap), found('Lessons or reflection', reflection.hits)],
    ],
    at: [...situation.at, ...task.at, ...actions, ...result.at, ...reflection.at],
  }
}

function gradeDesign(a: Analyzer, q: Question, ev: Evaluation, coverage: number, relevant: boolean): Graded {
  const needs = a.count(RULES.requirements)
  const parts = a.count(RULES.components)
  const t = a.count(RULES.tradeoff)
  const f = a.count(RULES.failure)
  const architecture = parts.hits >= 2 ? covered(coverage) : Math.min(covered(coverage), 2)
  const alternatives = t.hits === 0 ? 0 : Math.min(t.hits + 1, 4)
  const failure = f.hits === 0 ? 0 : f.hits === 1 ? 2 : f.hits <= 3 ? 3 : 4
  const cap = relevant ? 4 : 1
  return {
    raw: [
      ['requirements', Math.min(band(needs.hits, [1, 2, 3, 5]), cap), found('Requirements or constraints', needs.hits)],
      ['architecture', Math.min(architecture, cap), `Covered ${ev.concepts_hit.length} of ${q.concepts.length} key parts`],
      ['alternatives', Math.min(alternatives, architecture + 1, cap), found('Alternatives or trade-offs', t.hits)],
      ['failure', Math.min(failure, architecture + 1, cap), found('Risks or failure handling', f.hits)],
    ],
    at: [...needs.at, ...parts.at, ...t.at, ...f.at],
  }
}

function scoreFrom(dims: DimScore[]): number {
  const total = dims.reduce((n, d) => n + d.weight, 0)
  return total ? round((sum(dims.map((d) => (d.weight * d.score) / 4)) / total) * 100, 1) : 0
}

export function evaluate(q: Question, answer: string | null, skipped = false): Evaluation {
  const text = strip(answer ?? '')
  const ev: Evaluation = {
    question_id: q.id, mode: q.mode, rubric_version: RULES.rubric_version, status: 'assessed', score: null, dims: [], concepts_hit: [],
    concepts_missing: [], misconceptions: [], flags: [], evidence: null, worked: '', gap: '', fix: '', improved_example: '',
    word_count: tokens(text).length,
  }
  const nothing = (status: Evaluation['status'], gap: string, fix: string): Evaluation =>
    ({ ...ev, status, score: 0, gap, fix: `${fix}${q.hints[0]}`, improved_example: reference(q), concepts_missing: labels(q) })
  if (skipped) {
    return nothing('skipped', 'This question was skipped, so it counts as 0 in the practice estimate.', 'Practise a short structured answer: ')
  }
  if (mostlyNonLatin(text)) {
    return nothing('unassessable', "This answer isn't in English, so the local rules couldn't assess it. It counts as 0 in the practice estimate.",
      'Answer in English; even a few clear sentences earn credit. ')
  }
  if (ev.word_count < 3) {
    return nothing('empty', text ? 'The answer was too short to assess (fewer than three words). It counts as 0 in the practice estimate.'
      : 'No assessable answer was given.', 'Even a partial answer earns credit. ')
  }

  const a = new Analyzer(text)
  const relevant = isRelevant(a, q)
  ev.flags = stuffing(a)
  if (!relevant) ev.flags.push('off_topic')
  const at: number[] = []
  for (const c of q.concepts) {
    const m = a.anyOf([...c.keywords, ...c.alternatives])
    if (m.found && !m.negated) {
      ev.concepts_hit.push(c.label)
      if (m.sentence !== null) at.push(m.sentence)
    } else {
      ev.concepts_missing.push(c.label)
      if (m.found) ev.flags.push('negated_concept')
    }
  }
  for (const m of q.misconceptions) if (a.anyOf(m.phrases).found) ev.misconceptions.push(m.note)
  const coverage = ev.concepts_hit.length / Math.max(1, q.concepts.length)
  const graded = q.mode === 'technical' ? gradeTechnical(a, q, ev, coverage)
    : q.mode === 'behavioral' ? gradeBehavioral(a, ev, relevant) : gradeDesign(a, q, ev, coverage, relevant)

  // Never reward keyword lists, repetition or off-topic text.
  const stuffed = ev.flags.includes('keyword_list') || ev.flags.includes('repetitive')
  const info = new Map(RULES.rubrics[q.mode].dimensions.map((d) => [d.key, d]))
  ev.dims = graded.raw.filter(([key]) => !q.skip_dims.includes(key)).map(([key, raw, note]) => {
    let score = raw
    if (!relevant) score = Math.min(score, key === 'clarity' || key === 'situation' ? 1 : 0)
    if (stuffed) score = Math.min(score, key === 'correctness' || key === 'architecture' ? 2 : 1)
    return { key, label: info.get(key)!.label, weight: info.get(key)!.weight, score, note }
  })
  ev.score = scoreFrom(ev.dims)
  ev.evidence = quote(a, [...at, ...graded.at])
  feedback(ev, q, text)
  return ev
}

// -------------------------------------------------------------------- feedback

const STAR_PROMPTS: [slot: string, prompt: string][] = [
  ['Situation', '[Add one sentence of context: where and when]'],
  ['Task', '[State your goal or responsibility]'],
  ['Action', '[Describe 2–3 things you personally did]'],
  ['Result', '[State the real outcome — add a number only if you have one]'],
  ['Reflection', '[What you learned or would do differently]'],
]

/** Rearranges the person's own sentences into STAR. Missing parts stay as bracketed prompts, so nothing is invented. */
export function starRewrite(answer: string): string {
  const slots = new Map<string, string[]>(STAR_PROMPTS.map(([k]) => [k, []]))
  new Analyzer(answer).sents.forEach(({ text }, i) => {
    const st = stems(text)
    const hit = (list: string[]) => list.some((p) => !SYMBOL.test(p) && findPhrase(p.replaceAll('-', ' '), st, [st.length]).found)
    const slot = hit(RULES.reflection) ? 'Reflection' : hit(RULES.result) ? 'Result' : i === 0 && hit(RULES.situation) ? 'Situation'
      : PRONOUN_I.test(text.toLowerCase()) && hit(RULES.action_verbs) ? 'Action' : hit(RULES.task) ? 'Task' : 'Situation'
    slots.get(slot)!.push(text)
  })
  return `Your answer restructured (your own words; bracketed parts need your real details):\n${
    STAR_PROMPTS.map(([k, prompt]) => `**${k}:** ${slots.get(k)!.slice(0, 3).join(' ') || prompt}`).join('\n')}`
}

function feedback(ev: Evaluation, q: Question, text: string): void {
  const best = [...ev.dims].sort((x, y) => y.score - x.score || y.weight - x.weight)[0]!
  const hit = ev.concepts_hit.slice(0, 3).join(', ') || 'the core idea'
  const missing = ev.concepts_missing.slice(0, 3).join(', ') || 'the remaining expected points'
  ev.worked = best.score >= 2 ? fill(RULES.worked[best.key]!, 'hit', hit) : 'You attempted the question; there is a base to build on.'
  const gap = [...ev.dims].sort((x, y) => y.weight * (4 - y.score) - x.weight * (4 - x.score) || compare(x.key, y.key))[0]!
  if (gap.score >= 4) {
    ev.gap = 'No major gap found by the local rubric.'
    ev.fix = 'Keep the structure; tighten wording and practise delivering it in under two minutes.'
  } else {
    const names = (gap.key === 'correctness' || gap.key === 'architecture') && ev.concepts_missing.length > 0
    ev.gap = `${gap.label} scored ${gap.score}/4 — ${names ? `not addressed: ${missing}` : gap.note.toLowerCase()}.`
    ev.fix = fill(RULES.fixes[gap.key]!, 'missing', missing)
  }
  if (ev.misconceptions.length) ev.gap = `Possible misconception: ${ev.misconceptions[0]}`
  if (ev.flags.includes('off_topic')) {
    ev.gap = 'The answer did not clearly connect to the question or its expected concepts.'
    ev.fix = `Restate the question in your first sentence, then answer it directly. ${q.hints[0]}`
  }
  if (ev.flags.includes('keyword_list') || ev.flags.includes('repetitive')) {
    ev.gap = 'The answer reads like a list of keywords or repeats itself; points are capped until ideas are explained.'
    ev.fix = 'Explain each idea in a full sentence: what it is, why it matters here, and its limitation.'
  }
  ev.improved_example = q.mode === 'behavioral' ? starRewrite(text) : reference(q)
}

/** Averages the primary questions equally. Skipped and empty ones count as 0; ones never reached are left out. */
export function sessionScore(evals: Evaluation[], planned: number): Report['summary'] {
  const assessed = evals.filter((e) => e.status === 'assessed')
  const needed = Math.max(1, Math.ceil(planned / 2))
  const complete = assessed.length >= needed
  const totals = new Map<string, { label: string; scores: number[] }>()
  for (const d of assessed.flatMap((e) => e.dims)) {
    const t = totals.get(d.key) ?? { label: d.label, scores: [] }
    t.scores.push(d.score)
    totals.set(d.key, t)
  }
  return {
    overall: complete ? round(sum(evals.map((e) => e.score ?? 0)) / evals.length, 1) : null,
    status: complete ? 'complete' : 'incomplete',
    planned,
    reached: evals.length,
    assessed: assessed.length,
    skipped: evals.filter((e) => e.status === 'skipped').length,
    unassessed: evals.filter((e) => e.status === 'empty' || e.status === 'unassessable').length,
    not_reached: planned - evals.length,
    coverage: round(assessed.length / planned, 2),
    minimum_for_estimate: needed,
    dimensions: [...totals].map(([key, { label, scores }]) => ({
      key, label, average: round(scores.reduce((x, y) => x + y, 0) / scores.length, 2), samples: scores.length,
    })),
    rubric_version: RULES.rubric_version,
    label: 'Practice estimate (0–100) from transparent local rules — not a hiring prediction.',
  }
}
