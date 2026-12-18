import { describe, expect, it } from 'vitest'
import { Segmenter } from './segmenter'

const RATE = 16_000
const tone = (ms: number, amp = 0.2) => Float32Array.from({ length: (RATE * ms) / 1000 }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / RATE))
const noise = (ms: number, amp = 0.002) => Float32Array.from({ length: (RATE * ms) / 1000 }, () => (Math.random() * 2 - 1) * amp)

function run(chunks: Float32Array[], chunk = 1365) {
  const segs: { len: number; speechMs: number }[] = []
  const s = new Segmenter({ sampleRate: RATE }, (pcm, speechMs) => segs.push({ len: pcm.length, speechMs }))
  for (const c of chunks) for (let o = 0; o < c.length; o += chunk) s.push(c.subarray(o, o + chunk))
  return { s, segs }
}

describe('Segmenter', () => {
  it('emits one segment per utterance after a pause, with pre-roll', () => {
    const { segs, s } = run([noise(500), tone(1200), noise(1000), tone(800), noise(1000)])
    expect(segs).toHaveLength(2)
    // pre-roll (~300 ms) + speech + trailing silence (~700 ms)
    expect(segs[0]!.len / RATE).toBeGreaterThan(1.9)
    expect(segs[0]!.len / RATE).toBeLessThan(2.6)
    expect(segs[0]!.speechMs).toBeGreaterThan(1000)
    expect(s.totalSpeechMs).toBeGreaterThan(1800)
  })

  it('ignores background noise and short clicks', () => {
    const { segs } = run([noise(3000, 0.004), tone(90), noise(1000, 0.004)])
    expect(segs).toHaveLength(0)
  })

  it('splits long monologues so text keeps arriving', () => {
    const { segs } = run([noise(300), tone(26_000), noise(1000)])
    expect(segs.length).toBe(3)
    for (const g of segs) expect(g.len / RATE).toBeLessThanOrEqual(12.01)
  })

  it('emits the utterance in progress on flush', () => {
    const { s, segs } = run([noise(300), tone(900)])
    expect(segs).toHaveLength(0)
    s.flush()
    expect(segs).toHaveLength(1)
  })

  it('adapts to a louder room instead of treating hum as speech', () => {
    const { segs } = run([noise(2000, 0.02), noise(2000, 0.02), tone(1000, 0.3), noise(1500, 0.02)])
    expect(segs).toHaveLength(1)
  })
})
