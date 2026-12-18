/** Local Web Audio level meter. Audio never leaves the page and is never stored. */

export interface MicMeter {
  stop: () => void
  stream: MediaStream
}

export type MediaFailure = 'denied' | 'not-found' | 'unsupported' | 'in-use' | 'unknown'

export function classifyMediaError(e: unknown): MediaFailure {
  const name = (e as { name?: string })?.name ?? ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'not-found'
  if (name === 'NotReadableError' || name === 'AbortError') return 'in-use'
  if (name === 'TypeError') return 'unsupported'
  return 'unknown'
}

export const MEDIA_MESSAGES: Record<MediaFailure, string> = {
  denied: 'Permission was denied. You can allow it from the browser’s site settings, or keep answering by typing.',
  'not-found': 'No device was found. Connect one, or keep answering by typing.',
  unsupported: 'This browser does not support this device feature here. Text answers still work.',
  'in-use': 'The device is busy in another app. Close it there and retry, or keep typing.',
  unknown: 'The device could not be started. Text answers still work.',
}

export async function startMicMeter(onLevel: (rms: number) => void, onEnded: () => void): Promise<MicMeter> {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { name: 'TypeError' })
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new Ctx()
  const src = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  src.connect(analyser)
  const buf = new Float32Array(analyser.fftSize)
  let raf = 0
  let stopped = false
  const tick = () => {
    analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!
    const rms = Math.sqrt(sum / buf.length)
    onLevel(Math.min(1, rms * 6))
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  const stop = () => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(raf)
    stream.getTracks().forEach((t) => t.stop())
    src.disconnect()
    void ctx.close()
    onLevel(0)
  }
  stream.getTracks().forEach((t) => t.addEventListener('ended', () => { stop(); onEnded() }))
  return { stop, stream }
}
