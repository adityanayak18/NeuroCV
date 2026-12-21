import { expect, it } from 'vitest'
import { analyse } from '../src/engine/documents'
import { createLocalApi } from '../src/engine/local'
import { memoryStore, type DocStore } from '../src/engine/store'
import { ApiError } from '../src/lib/errors'
import type { Extraction } from '../src/lib/types'
import { load } from './load'
import { pythonRandom } from './python'

it('finds the same skills, projects and requirements as Python', () => {
  const cases = load<[Extraction['kind'], string, unknown][]>('documents')
  for (const [kind, text, expected] of cases) expect(analyse(text, kind), text).toEqual(expected)
  console.info(`documents: ${cases.length} identical`)
})

interface Step {
  at: number
  call: string
  args: unknown[]
  result?: unknown
  error?: [status: number, code: string, message?: string, recovery?: string]
}
const ID = /^(ses|trn|thr|msg|rep)_[0-9a-f]+$/
const TIME = /^\d{4}-\d\d-\d\dT[\d:.]+Z$/

/** Rewrites every recorded id to the one this run uses, learning new ones as they first appear in a result. */
class Ids {
  private readonly map = new Map<string, string>()
  toLocal(v: unknown): unknown {
    return walk(v, (s) => this.map.get(s) ?? s)
  }
  learn(expected: unknown, actual: unknown): void {
    if (typeof expected === 'string' && typeof actual === 'string') {
      if (ID.test(expected) && !this.map.has(expected)) this.map.set(expected, actual)
    } else if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
      for (const k of Object.keys(expected)) this.learn((expected as Record<string, unknown>)[k], (actual as Record<string, unknown>)[k])
    }
  }
}
function walk(v: unknown, f: (s: string) => unknown): unknown {
  if (typeof v === 'string') return f(v)
  if (Array.isArray(v)) return v.map((x) => walk(x, f))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, f)]))
  return v
}
/** Times compare as moments: Python prints microseconds, JavaScript milliseconds. */
const times = (v: unknown) => walk(v, (s) => (TIME.test(s) ? Date.parse(s) : s))

/** The server also counts its usage log and model cache when deleting; the browser version keeps neither. */
function withoutServerCounts(call: string, v: unknown): unknown {
  if (call !== 'deleteSession' && call !== 'clearAll') return v
  const { deleted, ...rest } = v as { deleted: Record<string, number> }
  const { analytics_events: _a, private_cache: _b, ...kept } = deleted
  return { ...rest, deleted: kept }
}

it('answers a whole recorded history, call by call, exactly like the Python server', async () => {
  const recordings = load<Step[][]>('recordings')
  let calls = 0
  for (const steps of recordings) {
    const stores = new Map<string, DocStore>()
    let step: Step = steps[0]!
    let n = 0
    const api = createLocalApi({
      now: () => step.at,
      id: (prefix) => `${prefix}_${(++n).toString(16)}`,
      rng: () => pythonRandom((step.result as { id: string }).id), // Python seeds its choice with the new interview's id
      store: (pid) => stores.get(pid) ?? (stores.set(pid, memoryStore()), stores.get(pid)!),
      profile: () => 'prof_default',
      setProfile: () => undefined,
    }) as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    const ids = new Ids()
    for (step of steps) {
      calls++
      const where = `${step.call} at step ${steps.indexOf(step)}`
      let actual: unknown
      let error: unknown
      try {
        actual = JSON.parse(JSON.stringify(await api[step.call]!(...(ids.toLocal(step.args) as unknown[]))))
      } catch (e) {
        if (!(e instanceof ApiError)) throw e
        error = [e.status, e.code, e.message, e.recovery].slice(0, step.error?.length)
      }
      expect(error, where).toEqual(step.error)
      if (step.error) continue
      ids.learn(step.result, actual)
      expect(times(actual), where).toEqual(times(ids.toLocal(withoutServerCounts(step.call, step.result))))
    }
  }
  console.info(`app: ${calls} calls in ${recordings.length} histories identical`)
}, 120_000)
