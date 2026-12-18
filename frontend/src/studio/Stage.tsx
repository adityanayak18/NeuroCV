import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import { usePrefs } from '../lib/prefs'
import { Presence2D } from './Presence2D'
import { sceneBus } from './sceneBus'

const NeuralPresence = lazy(() => import('./NeuralPresence'))

let webglCache: boolean | null = null
export function webglAvailable(): boolean {
  if (webglCache !== null) return webglCache
  try {
    const c = document.createElement('canvas')
    webglCache = !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    webglCache = false
  }
  return webglCache
}

class Boundary extends Component<{ fallback: ReactNode; onError: (e: Error) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(e: Error) {
    this.props.onError(e)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** Chooses 3D or 2D presence. 3D never blocks: the 2D orb renders while the chunk loads. */
export function Stage({ size = 260 }: { size?: number }) {
  const { prefs, reducedMotion } = usePrefs()
  const [failure, setFailure] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const want3d = prefs.quality !== '2d' && !prefs.batterySaver && webglAvailable() && !failure
  const fallback = <Presence2D size={size} animate={!reducedMotion} />
  if (!want3d) {
    sceneBus.perf.mode = '2d'
    return (
      <div className="relative" style={{ width: size, height: size }}>
        {fallback}
        {failure && <p className="sr-only">3D view unavailable ({failure}); showing the 2D presence.</p>}
      </div>
    )
  }
  // The 2D orb stays underneath until the 3D scene has drawn real frames, so there is never an empty stage
  // while the chunk downloads or shaders compile.
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <div className={`absolute inset-0 transition-opacity duration-700 ${ready ? 'opacity-0' : 'opacity-100'}`} aria-hidden={ready}>{fallback}</div>
      <div className="absolute inset-0">
        <Boundary fallback={null} onError={(e) => setFailure(e.message)}>
          <Suspense fallback={null}>
            <NeuralPresence reduced={reducedMotion} quality={prefs.quality === 'high' ? 'high' : prefs.quality === 'low' ? 'low' : 'auto'}
              onFail={(r) => setFailure(r)} onReady={() => setReady(true)} />
          </Suspense>
        </Boundary>
      </div>
    </div>
  )
}
