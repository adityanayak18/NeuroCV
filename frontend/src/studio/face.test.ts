import { describe, expect, it } from 'vitest'
import { Blinker, Gaze, ListeningNods, MOUTH_TARGETS, nod, stepMouth } from './face'
import { MOUTH_SHAPES } from './sceneBus'

const DT = 1 / 60

describe('the interviewer’s face', () => {
  it('opens for a sound, moves on to the next, and closes fully in silence', () => {
    const w = MOUTH_TARGETS.map(() => 0)
    const aa = MOUTH_SHAPES.indexOf('aa')
    const pp = MOUTH_SHAPES.indexOf('PP')
    for (let i = 0; i < 8; i++) stepMouth(w, aa, DT)
    expect(w[aa]).toBeGreaterThan(0.4)
    for (let i = 0; i < 12; i++) stepMouth(w, pp, DT)
    expect(w[pp]).toBeGreaterThan(w[aa]!)
    for (let i = 0; i < 60; i++) stepMouth(w, 0, DT)
    expect(w.every((v) => v === 0)).toBe(true)
  })

  it('blinks every few seconds, briefly, and always reopens', () => {
    const b = new Blinker(() => 0.5)
    let blinks = 0
    let shut = false
    for (let t = 0; t < 60; t += DT) {
      const v = b.at(t)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
      if (v > 0.5 && !shut) blinks++
      shut = v > 0.5
    }
    expect(blinks).toBeGreaterThan(8)
    expect(blinks).toBeLessThan(25)
  })

  it('keeps looking at you while asking', () => {
    const g = new Gaze()
    for (let t = 0; t < 30; t += DT) {
      g.step(t, DT, 'asking')
      expect(Math.abs(g.yaw)).toBeLessThan(0.03)
    }
  })

  it('nods while listening only once it has heard something', () => {
    const quiet = new ListeningNods(() => 0.5)
    const heard = new ListeningNods(() => 0.5)
    let a = 0
    let b = 0
    for (let t = 0; t < 40; t += DT) {
      a = Math.max(a, Math.abs(quiet.step(t, DT, 'listening', 0)))
      b = Math.max(b, Math.abs(heard.step(t, DT, 'listening', 0.2)))
    }
    expect(a).toBe(0)
    expect(b).toBeGreaterThan(0.01)
    expect(nod(-1)).toBe(0)
    expect(nod(2)).toBe(0)
  })
})
