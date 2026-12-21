import { describe, expect, it } from 'vitest'
import { CHARACTERS, interviewerFor, lineBefore } from './characters'

describe('interviewers', () => {
  it('are two women and two men, each with their own voice, face and body', () => {
    expect(CHARACTERS.filter((c) => c.gender === 'female')).toHaveLength(2)
    expect(CHARACTERS.filter((c) => c.gender === 'male')).toHaveLength(2)
    for (const k of ['voice', 'model', 'portrait', 'name'] as const) expect(new Set(CHARACTERS.map((c) => c[k])).size).toBe(4)
  })

  it('random picks are fair and never change for the same interview', () => {
    const seen: Record<string, number> = {}
    for (let i = 0; i < 4000; i++) {
      const id = `ses_${i.toString(16).padStart(12, '0')}`
      const who = interviewerFor(id, 'random')!
      expect(interviewerFor(id, 'random')).toBe(who)
      seen[who.id] = (seen[who.id] ?? 0) + 1
    }
    expect(Object.keys(seen)).toHaveLength(4)
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(800)
  })

  it('respects a specific choice, no person, and an unknown saved value', () => {
    expect(interviewerFor('ses_1', 'martin')!.name).toBe('Martin')
    expect(interviewerFor('ses_1', 'orb')).toBeNull()
    expect(interviewerFor('ses_1', 'someone-removed' as never)).not.toBeNull()
  })

  it('introduces themselves once and never judges an answer', () => {
    const c = CHARACTERS[0]!
    expect(lineBefore(c, { position: 0, kind: 'primary' }, true)).toContain(c.name)
    expect(lineBefore(c, { position: 1, kind: 'followup' }, false)).toBe('')
    for (let position = 0; position < 8; position++) expect(lineBefore(c, { position, kind: 'primary' }, false)).not.toMatch(/great|good|excellent|wrong|perfect/i)
  })
})
