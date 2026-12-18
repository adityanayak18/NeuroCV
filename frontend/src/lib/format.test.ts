import { describe, expect, it } from 'vitest'
import { duration, scoreBand, words } from './format'

describe('format helpers', () => {
  it('formats durations', () => {
    expect(duration(null)).toBe('—')
    expect(duration(5_000)).toBe('0:05')
    expect(duration(125_000)).toBe('2:05')
  })
  it('bands scores without inventing a score when evidence is missing', () => {
    expect(scoreBand(null).label).toBe('Not enough evidence')
    expect(scoreBand(85).tone).toBe('ok')
    expect(scoreBand(65).tone).toBe('accent')
    expect(scoreBand(20).label).toBe('Early')
  })
  it('counts words', () => {
    expect(words('  one two\nthree ')).toBe(3)
    expect(words('')).toBe(0)
  })
})
