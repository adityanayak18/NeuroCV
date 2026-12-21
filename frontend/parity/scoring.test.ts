import { expect, it } from 'vitest'
import { personalisedQuestion, QUESTIONS, type FactKind } from '../src/engine/bank'
import { fixed, round, sum } from '../src/engine/py'
import { evaluate } from '../src/engine/scoring'
import { decideFollowup, selectQuestions } from '../src/engine/selection'
import type { ProfileContext, SessionConfig } from '../src/lib/types'
import { digest, load } from './load'
import { pythonRandom } from './python'

it('rounds and adds numbers like Python', () => {
  for (const c of load<unknown[][]>('rounding')) {
    if (c[0] === 'sum') expect(sum(c[1] as number[])).toBe(c[2])
    else {
      const x = c[0] as number
      expect([x, round(x), round(x, 1), round(x, 2), fixed(x, 0), fixed(x, 1)]).toEqual(c)
    }
  }
})

it('scores every answer, and follows up, exactly like Python', () => {
  const cases = load<[string | [FactKind, string], string | null, number, string][]>('scoring')
  const wrong: unknown[] = []
  for (const [ref, text, score, hash] of cases) {
    const q = typeof ref === 'string' ? QUESTIONS.get(ref)! : personalisedQuestion(...ref)
    const ev = evaluate(q, text, text === null)
    const same = digest([ev, text === null ? null : decideFollowup(q, ev, true, 0)]) === hash
    if (!same) wrong.push({ ref, text, expected: score, ev })
  }
  expect(wrong.slice(0, 2)).toEqual([])
  expect(wrong).toHaveLength(0)
  console.info(`scoring: ${cases.length} answers identical`)
})

it('picks the same questions as Python when given the same chance', () => {
  interface Case { config: SessionConfig; context: ProfileContext; recent: Record<string, number>; seed: string; order: string; qids: string[] }
  const cases = load<Case[]>('selection')
  for (const c of cases) {
    const order = selectQuestions(c.config, c.context, new Map(Object.entries(c.recent)), pythonRandom(c.seed))
    expect(order.map((o) => o.qid)).toEqual(c.qids)
    expect(digest(order)).toBe(c.order)
  }
  console.info(`selection: ${cases.length} interviews identical`)
})
