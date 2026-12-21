import { useSyncExternalStore } from 'react'

/**
 * Interview → scene bridge. Interview code writes here; the 3D/2D presence reads it
 * inside its own animation loop, so audio levels never trigger React re-renders.
 * Only `state` changes notify React subscribers.
 */
export type SceneState = 'idle' | 'asking' | 'listening' | 'thinking' | 'feedback' | 'paused'

export const sceneBus = {
  state: 'idle' as SceneState,
  /** Measured microphone RMS level 0..1 from the local Web Audio meter (0 when no mic). */
  micLevel: 0,
  /** Set to 1 on real speech-synthesis boundary events, decays in the render loop. */
  speechPulse: 0,
  /** Mouth shape (index into MOUTH_SHAPES) for the sound playing right now; null when nobody is speaking. */
  mouth: null as (() => number) | null,
  /** performance.now() of the last acknowledgement nod. */
  ackAt: 0,
  /** Real measured render stats (frames per second over the last second). */
  perf: { fps: 0, renderer: '', mode: 'none' as 'none' | '3d' | '2d' | 'person', reduced: false, quality: 'high' as 'high' | 'low' },
}

/** Same order as SHAPES in backend/neurocv/services/voice/visemes.py. */
export const MOUTH_SHAPES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U'] as const

const listeners = new Set<() => void>()

export function setSceneState(s: SceneState): void {
  if (sceneBus.state === s) return
  sceneBus.state = s
  listeners.forEach((l) => l())
}

export function pulseSpeech(): void {
  sceneBus.speechPulse = 1
}

export function acknowledge(): void {
  sceneBus.ackAt = performance.now()
}

export function setMicLevel(level: number): void {
  sceneBus.micLevel = Math.max(0, Math.min(1, level))
}

export function useSceneState(): SceneState {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    () => sceneBus.state,
    () => sceneBus.state,
  )
}
