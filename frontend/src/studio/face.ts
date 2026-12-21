/**
 * How an interviewer's face behaves, kept apart from three.js so it can be tested.
 * Everything here is acting for the character. It never reads or reacts to the user's face, voice tone or emotions;
 * the only live input is whether the microphone currently hears sound.
 */
import { MOUTH_SHAPES, type SceneState } from './sceneBus'

/** Full-strength shapes look like shouting; people barely open their mouth in conversation. */
const STRENGTH: Record<(typeof MOUTH_SHAPES)[number], number> = {
  sil: 0, PP: 0.85, FF: 0.75, TH: 0.6, DD: 0.55, kk: 0.5, CH: 0.6, SS: 0.55, nn: 0.5, RR: 0.55, aa: 0.5, E: 0.5, I: 0.5, O: 0.6, U: 0.6,
}
export const MOUTH_TARGETS = MOUTH_SHAPES.map((name) => ({ morph: `viseme_${name}`, strength: STRENGTH[name] }))

/** Moves every mouth weight towards the shape being spoken. Quick to open, slightly softer to leave. */
export function stepMouth(weights: number[], shape: number, dt: number): void {
  for (let i = 0; i < weights.length; i++) {
    const target = i === shape ? MOUTH_TARGETS[i]!.strength : 0
    const speed = target > weights[i]! ? 24 : 15
    weights[i]! += (target - weights[i]!) * (1 - Math.exp(-speed * dt))
    if (weights[i]! < 0.002 && target === 0) weights[i] = 0
  }
}

/** Eyelids: a natural blink is about 0.15 s, every few seconds, sometimes doubled. Returns 0 (open) to 1 (closed). */
export class Blinker {
  private next: number
  private start = -1
  constructor(private rand: () => number = Math.random, now = 0) { this.next = now + 1 + rand() * 3 }
  at(t: number): number {
    if (this.start < 0 && t >= this.next) this.start = t
    if (this.start < 0) return 0
    const p = (t - this.start) / 0.16
    if (p >= 1) {
      this.start = -1
      this.next = t + (this.rand() < 0.15 ? 0.12 : 2 + this.rand() * 4)
      return 0
    }
    return p < 0.4 ? p / 0.4 : 1 - (p - 0.4) / 0.6
  }
}

/** Eyes rest on you and make tiny jumps, looking away briefly while thinking. Angles in radians. */
export class Gaze {
  yaw = 0
  pitch = 0
  private toYaw = 0
  private toPitch = 0
  private next = 0
  constructor(private rand: () => number = Math.random) {}
  step(t: number, dt: number, state: SceneState): void {
    if (t >= this.next) {
      const away = state === 'thinking' || (state === 'listening' && this.rand() < 0.12)
      const spread = away ? 0.16 : 0.018
      this.toYaw = (this.rand() - 0.5) * 2 * spread
      this.toPitch = away ? 0.08 + this.rand() * 0.08 : (this.rand() - 0.5) * spread
      this.next = t + (away ? 0.6 + this.rand() * 0.8 : 0.7 + this.rand() * 1.8)
    }
    const k = 1 - Math.exp(-30 * dt) // eyes jump, they don't glide
    this.yaw += (this.toYaw - this.yaw) * k
    this.pitch += (this.toPitch - this.pitch) * k
  }
}

/** Head nod in radians, `since` seconds after it began: down, up, a smaller second dip, done. */
export function nod(since: number, depth = 0.075): number {
  if (since < 0 || since > 1.3) return 0
  return Math.sin(since * Math.PI * 2 / 0.62) * depth * Math.exp(-since * 2.2) * (since < 1 ? 1 : (1.3 - since) / 0.3)
}

/** Small "I'm following" nods while you talk: only after there has been sound, never on a fixed beat. */
export class ListeningNods {
  startedAt = -10
  private next = 5
  private heard = 0
  constructor(private rand: () => number = Math.random) {}
  step(t: number, dt: number, state: SceneState, level: number): number {
    if (state !== 'listening') { this.heard = 0; this.next = t + 3 + this.rand() * 3; return nod(t - this.startedAt, 0.05) }
    if (level > 0.04) this.heard += dt
    if (t >= this.next && this.heard > 1.5) {
      this.startedAt = t
      this.heard = 0
      this.next = t + 4 + this.rand() * 5
    }
    return nod(t - this.startedAt, 0.05)
  }
}

export interface Mood { smile: number; brow: number; squint: number; lean: number; tilt: number }
export const MOODS: Record<SceneState, Mood> = {
  idle: { smile: 0.62, brow: 0.05, squint: 0.05, lean: 0, tilt: 0 },
  asking: { smile: 0.5, brow: 0.16, squint: 0.04, lean: 0.01, tilt: 0 },
  listening: { smile: 0.6, brow: 0.12, squint: 0.08, lean: 0.03, tilt: 0.045 },
  thinking: { smile: 0.2, brow: 0.02, squint: 0.14, lean: 0, tilt: -0.03 },
  feedback: { smile: 0.9, brow: 0.12, squint: 0.12, lean: 0.01, tilt: 0 },
  paused: { smile: 0.4, brow: 0, squint: 0, lean: 0, tilt: 0 },
}
