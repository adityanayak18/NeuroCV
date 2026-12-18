import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Download, Settings2 } from 'lucide-react'
import { canInstallOnDevice, installOnDeviceSpeech, recognitionLocality, type RecognitionLocality } from '../../adapters/speech'
import type { Prefs } from '../../lib/prefs'
import { Button } from '../../components/ui'

/** Recognition locality plus the on-device language-pack download, shared by setup and the interview. */
export function useSpeechLocality() {
  const [locality, setLocality] = useState<RecognitionLocality | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    void recognitionLocality().then((l) => { if (alive.current) setLocality(l) })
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

  return { locality, installing, installError, install }
}

export function dictationAllowed(locality: RecognitionLocality | null, prefs: Pick<Prefs, 'strictLocal' | 'cloudSpeechOptIn'>): boolean {
  if (locality === 'on-device') return true
  // Without an installed pack, recognition runs in the vendor's cloud: only with explicit opt-in.
  return (locality === 'cloud' || locality === 'on-device-downloadable') && !prefs.strictLocal && prefs.cloudSpeechOptIn
}

/** Why dictation is unavailable and the one action that fixes it. Renders nothing when dictation works. */
export function DictationNotice({ locality, prefs, installing, installError, onInstall, id }: {
  locality: RecognitionLocality | null
  prefs: Pick<Prefs, 'strictLocal' | 'cloudSpeechOptIn'>
  installing: boolean
  installError: string
  onInstall: () => void
  id?: string
}) {
  const { pathname } = useLocation()
  if (locality === null || dictationAllowed(locality, prefs)) return null
  let text: string
  let action: ReactNode = null
  if (locality === 'on-device-downloadable' && canInstallOnDevice()) {
    text = 'Dictation can run on this computer after a one-time English speech download from your browser. Your interview audio never leaves the device.'
    action = <Button size="sm" onClick={onInstall} busy={installing} icon={<Download className="size-4" />}>{installing ? 'Downloading speech pack…' : 'Download on-device speech'}</Button>
  } else if (locality === 'unsupported') {
    text = 'This browser has no speech recognition. Use Chrome or Edge to dictate, or keep typing.'
  } else {
    text = prefs.strictLocal
      ? 'This browser’s dictation sends your voice to its maker’s online service, so it stays off while strict local mode is on.'
      : 'This browser’s dictation sends your voice to its maker’s online service. It stays off until you allow cloud speech recognition.'
    action = (
      <Link to="/settings#s-privacy" state={{ from: pathname }} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-4 hover:underline">
        <Settings2 className="size-4" aria-hidden />Open privacy settings
      </Link>
    )
  }
  return (
    <div id={id} role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-xs text-muted">
      <span className="min-w-0 flex-1 basis-64">{text}</span>
      {action}
      {installError && <span className="w-full text-danger">{installError}</span>}
    </div>
  )
}
