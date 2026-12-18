import { useEffect, useRef } from 'react'
import { sceneBus, useSceneState } from './sceneBus'

/** Lightweight 2D presence: CSS orb whose scale follows measured mic level / speech events. */
export function Presence2D({ size = 220, animate = true }: { size?: number; animate?: boolean }) {
  const state = useSceneState()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    sceneBus.perf.mode = '2d'
    if (!animate) return
    let raf = 0
    const loop = () => {
      const el = ref.current
      if (el) {
        sceneBus.speechPulse *= 0.9
        const level = sceneBus.state === 'listening' ? sceneBus.micLevel : 0
        const pulse = sceneBus.state === 'asking' ? sceneBus.speechPulse : 0
        el.style.setProperty('--level', level.toFixed(3))
        el.style.setProperty('--pulse', pulse.toFixed(3))
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [animate])
  return (
    <div className="flex items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <div ref={ref} className="orb" data-state={animate ? state : 'paused'} style={{ width: size * 0.62, height: size * 0.62 }} />
    </div>
  )
}
