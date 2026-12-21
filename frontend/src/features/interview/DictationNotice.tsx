import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Download, Settings2 } from 'lucide-react'
import { canInstallOnDevice, installOnDeviceSpeech, recognitionLocality, type RecognitionLocality } from '../../adapters/speech'
import { modelAvailability, type ModelAvailability } from '../../adapters/dictation/modelEngine'
import type { Prefs } from '../../lib/prefs'
import { Button } from '../../components/ui'
import { SERVERLESS } from '../../lib/edition'

/**
 * Which recogniser dictation uses:
 * - `browser-local`: the browser's own on-device recognition (e.g. Chrome with its speech pack installed).
 * - `browser-cloud`: the browser's online service. Only with strict local mode off and an explicit opt-in.
 * - `model`: NeuroCV's own on-device model running in a worker (works in any modern browser).
 */
export type DictationEngine = 'browser-local' | 'browser-cloud' | 'model'

type EnginePrefs = Pick<Prefs, 'strictLocal' | 'cloudSpeechOptIn'>

export function chooseEngine(locality: RecognitionLocality | null, model: ModelAvailability | null, prefs: EnginePrefs): DictationEngine | null {
  if (locality === 'on-device') return 'browser-local'
  // The user explicitly chose the browser's online service (more accurate, but audio goes to the vendor).
  if ((locality === 'cloud' || locality === 'on-device-downloadable') && !prefs.strictLocal && prefs.cloudSpeechOptIn) return 'browser-cloud'
  if (model === 'ready') return 'model'
  return null
}

export const ENGINE_TEXT: Record<DictationEngine, string> = {
  'browser-local': 'Dictation uses your browser’s on-device speech recognition. Audio never leaves this device.',
  model: 'Dictation uses NeuroCV’s on-device speech model. It downloads once (about 45 MB) and audio never leaves this device.',
  'browser-cloud': 'Dictation uses your browser’s online speech service, as you allowed in Settings. Audio goes to the browser’s maker while you dictate.',
}

/** Detects the browser's recogniser and NeuroCV's model, and offers the browser's speech-pack download. */
export function useSpeechLocality() {
  const [locality, setLocality] = useState<RecognitionLocality | null>(null)
  const [model, setModel] = useState<ModelAvailability | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    void recognitionLocality().then((l) => { if (alive.current) setLocality(l) })
    void modelAvailability().then((m) => { if (alive.current) setModel(m) })
    return () => { alive.current = false }
  }, [])

  const install = useCallback(async () => {
    setInstalling(true)
    setInstallError('')
    try {
      let l = await installOnDeviceSpeech()
      // Some builds resolve before the pack is ready; wait for it briefly.
      for (let i = 0; i < 40 && l === 'on-device-downloadable' && alive.current; i++) {
        await new Promise((r) => setTimeout(r, 3000))
        l = await recognitionLocality()
      }
      if (!alive.current) return
      setLocality(l)
      if (l !== 'on-device') setInstallError('The speech pack is not ready yet. Try again in a minute.')
    } catch (e) {
      if (alive.current) setInstallError(e instanceof Error ? e.message : 'The speech pack could not be installed.')
    } finally {
      if (alive.current) setInstalling(false)
    }
  }, [])

  const checked = locality !== null && model !== null
  return { locality, model, checked, installing, installError, install }
}

/** Why dictation is unavailable and the one action that fixes it. Renders nothing when dictation works. */
export function DictationNotice({ locality, model, prefs, installing, installError, onInstall, id }: {
  locality: RecognitionLocality | null
  model: ModelAvailability | null
  prefs: EnginePrefs
  installing: boolean
  installError: string
  onInstall: () => void
  id?: string
}) {
  const { pathname } = useLocation()
  if (locality === null || model === null || chooseEngine(locality, model, prefs)) return null
  const settings = (
    <Link to="/settings#s-privacy" state={{ from: pathname }} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-4 hover:underline">
      <Settings2 className="size-4" aria-hidden />Open privacy settings
    </Link>
  )
  let text: string
  let action: ReactNode = null
  if (locality === 'on-device-downloadable' && canInstallOnDevice()) {
    text = 'Dictation can run on this device after a one-time English speech download from your browser. Your interview audio never leaves the device.'
    action = <Button size="sm" onClick={onInstall} busy={installing} icon={<Download className="size-4" />}>{installing ? 'Downloading speech pack…' : 'Download on-device speech'}</Button>
  } else if (model === 'missing') {
    text = (SERVERLESS ? 'NeuroCV’s on-device speech model couldn’t be found. Reload the page' : 'NeuroCV’s on-device speech model isn’t installed. Run scripts\\setup.ps1 once to add it')
      + (locality === 'unsupported' ? ', or keep typing.' : ', or allow your browser’s online speech in Settings.')
    if (locality !== 'unsupported') action = settings
  } else if (locality === 'unsupported') {
    text = 'This browser can’t run dictation. Use a recent Chrome, Edge, Firefox or Safari, or keep typing.'
  } else {
    text = 'This browser can’t run NeuroCV’s on-device speech model. Its own dictation sends your voice to its maker’s online service, which you can allow in Settings.'
    action = settings
  }
  return (
    <div id={id} role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-xs text-muted">
      <span className="min-w-0 flex-1 basis-64">{text}</span>
      {action}
      {installError && <span className="w-full text-danger">{installError}</span>}
    </div>
  )
}
