import { describe, expect, it } from 'vitest'
import { BucketAggregator, median, summarise, toSample } from './aggregate'
import type { FrameResult } from './faceCore'

const frame = (p: Partial<FrameResult> = {}): FrameResult => ({
  face: true, noseX: 0.5, noseY: 0.5, yaw: 0, pitch: 0, luminance: 0.5, contrast: 0.2, inferenceMs: 5, ...p,
})

describe('toSample', () => {
  it('marks a centred, well-lit, forward-facing face', () => {
    const s = toSample(frame(), 0, null, null, true)
    expect(s).toMatchObject({ face: true, valid: true, centered: true, lightingOk: true, facing: true, movement: null, micActive: true })
  })

  it('treats too-dark frames as invalid instead of penalising framing', () => {
    const s = toSample(frame({ luminance: 0.05 }), 0, null, null, null)
    expect(s.valid).toBe(false)
    expect(s.centered).toBeNull()
    expect(s.facing).toBeNull()
  })

  it('applies the personal calibration baseline to head pose', () => {
    const turned = frame({ yaw: 20 })
    expect(toSample(turned, 0, null, null, null).facing).toBe(false)
    expect(toSample(turned, 0, null, { yaw: 18, pitch: 0 }, null).facing).toBe(true)
  })

  it('measures movement relative to the previous frame and clamps it', () => {
    const s = toSample(frame({ noseX: 0.9 }), 0, frame(), null, null)
    expect(s.movement).toBe(1)
    expect(toSample(frame({ noseX: 0.51 }), 0, frame(), null, null).movement).toBeCloseTo(0.12, 5)
  })
})

describe('summarise', () => {
  it('returns null ratios when there is no evidence (missing camera never scores 0)', () => {
    const m = summarise([])
    expect(m).toMatchObject({ samples: 0, face_present_ratio: null, centered_ratio: null, mic_active_ratio: null })
  })

  it('computes ratios only over valid samples where relevant', () => {
    const samples = [
      toSample(frame(), 0, null, null, true),
      toSample(frame({ noseX: 0.9 }), 1, null, null, false),
      toSample(frame({ face: false, noseX: null, noseY: null, yaw: null, pitch: null }), 2, null, null, null),
    ]
    const m = summarise(samples)
    expect(m.samples).toBe(3)
    expect(m.valid_samples).toBe(2)
    expect(m.face_present_ratio).toBe(0.67)
    expect(m.centered_ratio).toBe(0.5)
    expect(m.mic_active_ratio).toBe(0.5)
  })
})

describe('BucketAggregator', () => {
  it('groups samples into fixed buckets relative to the turn start and clears on flush', () => {
    const agg = new BucketAggregator(10_000)
    const start = 1_000
    for (const t of [1_000, 5_000, 12_000, 25_000]) agg.add(toSample(frame(), t, null, null, null), start)
    expect(agg.size).toBe(4)
    const out = agg.flush()
    expect(out.map((b) => [b.start_ms, b.metrics.samples])).toEqual([[0, 2], [10_000, 1], [20_000, 1]])
    expect(agg.size).toBe(0)
    expect(agg.flush()).toEqual([])
  })
})

describe('median', () => {
  it('handles odd, even and empty inputs', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([])).toBe(0)
  })
})
