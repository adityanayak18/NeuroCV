import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { InterviewerChoice } from '../studio/characters'
import { readStore, writeStore } from './storage'

export interface Prefs {
  theme: 'system' | 'light' | 'dark'
  motion: 'system' | 'reduced' | 'full'
  contrast: 'normal' | 'high'
  quality: 'auto' | 'high' | 'low' | '2d'
  batterySaver: boolean
  strictLocal: boolean // blocks any browser feature that may send audio/text off-device
  cloudSpeechOptIn: boolean
  voiceOutput: boolean
  interviewer: InterviewerChoice
  showElapsed: boolean
}

export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  motion: 'system',
  contrast: 'normal',
  quality: 'auto',
  batterySaver: false,
  strictLocal: true,
  cloudSpeechOptIn: false,
  voiceOutput: true, // the interviewer asks out loud; the question is always on screen too
  interviewer: 'random',
  showElapsed: true,
}

const KEY = 'neurocv.prefs'
const Ctx = createContext<{ prefs: Prefs; set: (p: Partial<Prefs>) => void; reducedMotion: boolean } | null>(null)

function systemReduced(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/** Preferences saved before there was an interviewer had voice off only because that was the default then. */
export function loadPrefs(): Prefs {
  const saved = readStore<Partial<Prefs>>(KEY, {})
  if (!('interviewer' in saved)) delete saved.voiceOutput
  return { ...DEFAULT_PREFS, ...saved }
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const [sysReduced, setSysReduced] = useState(systemReduced)

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq) return
    const on = () => setSysReduced(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    if (prefs.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = prefs.theme
    if (prefs.contrast === 'high') root.dataset.contrast = 'high'
    else delete root.dataset.contrast
    if (prefs.motion === 'reduced') root.dataset.motion = 'reduced'
    else delete root.dataset.motion
    writeStore(KEY, prefs)
  }, [prefs])

  const set = useCallback((p: Partial<Prefs>) => setPrefs((cur) => {
    const next = { ...cur, ...p }
    if (next.strictLocal) next.cloudSpeechOptIn = false
    return next
  }), [])
  const reducedMotion = prefs.motion === 'reduced' || (prefs.motion === 'system' && sysReduced)
  const value = useMemo(() => ({ prefs, set, reducedMotion }), [prefs, set, reducedMotion])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function usePrefs() {
  const v = useContext(Ctx)
  if (!v) throw new Error('PrefsProvider missing')
  return v
}
