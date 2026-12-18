import { describe, expect, it } from 'vitest'
import { spanStyle } from './charts'

const pct = (s: string) => Number(s.replace('%', ''))

describe('timeline spanStyle', () => {
  it('places blocks proportionally', () => {
    expect(spanStyle(0, 50, 100)).toEqual({ left: '0%', width: '50%' })
    expect(spanStyle(50, 100, 100)).toEqual({ left: '50%', width: '50%' })
  })
  it('keeps short or end-of-session blocks inside the bar', () => {
    for (const [start, end] of [[100, 100], [99, 100], [120, 120], [0, 0]]) {
      const s = spanStyle(start!, end!, 100)
      expect(pct(s.left) + pct(s.width)).toBeLessThanOrEqual(100)
      expect(pct(s.width)).toBeGreaterThanOrEqual(3)
    }
  })
})
