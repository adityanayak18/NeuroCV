import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { clipId, toLines } from '../src/adapters/recordedVoice'
import { personalisedQuestion, QUESTIONS, type FactKind } from '../src/engine/bank'
import { RULES } from '../src/engine/rules'
import { CHARACTERS, lineBefore } from '../src/studio/characters'

const DIR = join(import.meta.dirname, '../recordings')

it.each(CHARACTERS.map((c) => [c.name, c] as const))('%s has a recording for everything there is to say', (_, c) => {
  const index = JSON.parse(readFileSync(join(DIR, c.voice, 'index.json'), 'utf8')) as Record<string, [number, number][]>
  const own = (['skill', 'project', 'requirement'] as FactKind[]).map((k) => personalisedQuestion(k, 'C++ (3 years). "Node.js"'))
  const questions = [...QUESTIONS.values(), ...own]
  const say = [
    lineBefore(c, { position: 0, kind: 'primary' }, true),
    ...[1, 2, 3, 4].map((position) => lineBefore(c, { position, kind: 'primary' }, false)),
    `Hi, I'm ${c.name}. I'll ask you questions just like in a real interview.`, 'Hello. This is how interview questions will sound.',
    ...questions.map((q) => q.prompt), ...questions.flatMap((q) => q.probes.map((p) => p.text)), ...Object.values(RULES.generic_probes),
  ]
  const missing: string[] = []
  for (const text of say) {
    for (const line of toLines(text, (l) => clipId(l) in index) ?? [`not recorded: ${text}`]) {
      const file = join(DIR, c.voice, `${clipId(line)}.mp3`)
      const seconds = index[clipId(line)]?.at(-1)?.[0] ?? 0
      // Real speech: between 6 and 25 characters a second, and a file of matching size.
      const fine = existsSync(file) && seconds > 0.4 && line.length / seconds > 6 && line.length / seconds < 25 && statSync(file).size > seconds * 2500
      if (!fine) missing.push(line)
    }
  }
  expect(missing.slice(0, 5), `${missing.length} lines without a good recording: run backend/tools/record_voices.py`).toEqual([])
})
