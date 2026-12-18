import type { TelemetryMetrics } from '../../lib/types'
import type { FrameResult } from './faceCore'

/** Pure aggregation of per-frame results into compact time buckets (unit-tested). */

export interface Calibration {
  yaw: number
  pitch: number
}

export interface Sample {
  t: number
  face: boolean
  valid: boolean
  centered: boolean | null
  lightingOk: boolean | null
  facing: boolean | null
  movement: number | null
  micActive: boolean | null
}

export const LIMITS = { yaw: 15, pitch: 12, minLum: 0.12, okLumLow: 0.25, okLumHigh: 0.85, minContrast: 0.06 }

export function toSample(r: FrameResult, t: number, prev: FrameResult | null, cal: Calibration | null, micActive: boolean | null): Sample {
  const tooDark = r.luminance < LIMITS.minLum
  const valid = r.face && !tooDark
  const lightingOk = r.luminance >= LIMITS.okLumLow && r.luminance <= LIMITS.okLumHigh && r.contrast >= LIMITS.minContrast
  if (!valid) return { t, face: r.face, valid: false, centered: null, lightingOk, facing: null, movement: null, micActive }
  const centered = r.noseX! > 0.3 && r.noseX! < 0.7 && r.noseY! > 0.25 && r.noseY! < 0.75
  const by = cal?.yaw ?? 0
  const bp = cal?.pitch ?? 0
  const facing = r.yaw !== null && r.pitch !== null ? Math.abs(r.yaw - by) < LIMITS.yaw && Math.abs(r.pitch - bp) < LIMITS.pitch : null
  let movement: number | null = null
  if (prev && prev.face && prev.noseX !== null && prev.noseY !== null) {
    movement = Math.min(1, Math.hypot(r.noseX! - prev.noseX, r.noseY! - prev.noseY) * 12)
  }
  return { t, face: true, valid, centered, lightingOk, facing, movement, micActive }
}

function ratio(xs: (boolean | null)[]): number | null {
  const v = xs.filter((x): x is boolean => x !== null)
  return v.length ? Math.round((v.filter(Boolean).length / v.length) * 100) / 100 : null
}

export function summarise(samples: Sample[]): TelemetryMetrics {
  const valid = samples.filter((s) => s.valid)
  const moves = valid.map((s) => s.movement).filter((m): m is number => m !== null)
  return {
    samples: samples.length,
    valid_samples: valid.length,
    face_present_ratio: samples.length ? Math.round((samples.filter((s) => s.face).length / samples.length) * 100) / 100 : null,
    centered_ratio: ratio(valid.map((s) => s.centered)),
    lighting_ok_ratio: ratio(samples.map((s) => s.lightingOk)),
    facing_camera_ratio: ratio(valid.map((s) => s.facing)),
    movement_level: moves.length ? Math.round((moves.reduce((a, b) => a + b, 0) / moves.length) * 100) / 100 : null,
    mic_active_ratio: ratio(samples.map((s) => s.micActive)),
  }
}

export class BucketAggregator {
  private buckets = new Map<number, Sample[]>()
  constructor(private bucketMs = 10_000) {}

  add(s: Sample, turnStart: number): void {
    const rel = Math.max(0, s.t - turnStart)
    const start = Math.floor(rel / this.bucketMs) * this.bucketMs
    const list = this.buckets.get(start) ?? []
    list.push(s)
    this.buckets.set(start, list)
  }

  flush(): { start_ms: number; duration_ms: number; metrics: TelemetryMetrics }[] {
    const out = [...this.buckets.entries()].sort((a, b) => a[0] - b[0])
      .filter(([, list]) => list.length > 0)
      .map(([start, list]) => ({ start_ms: start, duration_ms: this.bucketMs, metrics: summarise(list) }))
    this.buckets.clear()
    return out
  }

  get size(): number {
    return [...this.buckets.values()].reduce((a, b) => a + b.length, 0)
  }
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return 0
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}
