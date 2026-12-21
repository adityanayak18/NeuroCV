import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import { usePrefs } from '../lib/prefs'
import { Presence2D } from './Presence2D'
import type { Character } from './characters'
import { sceneBus, useSceneState, type SceneState } from './sceneBus'

const NeuralPresence = lazy(() => import('./NeuralPresence'))
const InterviewerPresence = lazy(() => import('./InterviewerPresence'))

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

const DOING: Record<SceneState, string> = {
  idle: '', asking: 'Asking', listening: 'Listening', thinking: 'Reading your answer', feedback: '', paused: 'Paused',
}

/** A person on a video call. Their portrait shows until the live view has drawn, and stays if 3D can't run here. */
function CallWindow({ character }: { character: Character }) {
  const { prefs, reducedMotion } = usePrefs()
  const [failure, setFailure] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const state = useSceneState()
  const live = prefs.quality !== '2d' && !prefs.batterySaver && webglAvailable() && !failure
  if (!live) sceneBus.perf.mode = '2d'
  return (
    <figure className="call-window relative overflow-hidden rounded-3xl border border-line" data-live={live && ready} data-interviewer={character.id}>
      <div className="call-room absolute inset-0" aria-hidden />
      <img src={character.portrait} alt={`${character.name}, your practice interviewer`} draggable={false}
        className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${live && ready ? 'opacity-0' : 'opacity-100'}`} />
      {live && (
        <div className="absolute inset-0">
          <Boundary fallback={null} onError={(e) => setFailure(e.message)}>
            <Suspense fallback={null}>
              <InterviewerPresence character={character} reduced={reducedMotion} quality={prefs.quality === 'high' ? 'high' : prefs.quality === 'low' ? 'low' : 'auto'}
                onFail={(r) => { setFailure(r); setReady(false) }} onReady={() => setReady(true)} />
            </Suspense>
          </Boundary>
        </div>
      )}
      <figcaption className="absolute bottom-2.5 left-2.5 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1 text-xs text-white">
        <span className={`size-2 rounded-full ${state === 'asking' ? 'bg-[#4fc9b9]' : state === 'listening' ? 'bg-[#a197ff]' : 'bg-white/50'}`} aria-hidden />
        {character.name}{DOING[state] && <span className="text-white/75">· {DOING[state]}</span>}
      </figcaption>
      {failure && <p className="sr-only">Live view unavailable ({failure}); showing a portrait instead.</p>}
    </figure>
  )
}

/** The interviewer: a person when one is chosen, otherwise the abstract orb. */
export function Stage({ size = 260, character = null }: { size?: number; character?: Character | null }) {
  return character ? <CallWindow key={character.id} character={character} /> : <Orb size={size} />
}

/** Chooses 3D or 2D presence. 3D never blocks: the 2D orb renders while the chunk loads. */
function Orb({ size }: { size: number }) {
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
