import { useEffect, useRef, useState } from 'react'
import { Camera, Mic, Volume2 } from 'lucide-react'
import { classifyMediaError, MEDIA_MESSAGES, startMicMeter, type MicMeter } from '../../adapters/audioLevel'
import { localVoices, speak, synthesisSupported, type RecognitionLocality } from '../../adapters/speech'
import { DictationNotice, useSpeechLocality } from '../interview/DictationNotice'
import { useVision } from '../../adapters/vision/useVision'
import { usePrefs } from '../../lib/prefs'
import { Alert, Badge, Button, Toggle } from '../../components/ui'

const LOCALITY_TEXT: Record<RecognitionLocality, string> = {
  'on-device': 'On-device speech recognition is available in this browser.',
  'on-device-downloadable': 'On-device recognition can be enabled by your browser after a language-pack download.',
  cloud: 'This browser’s speech recognition sends audio to its vendor’s cloud service. It stays off unless you opt in.',
  unsupported: 'Speech recognition is not supported in this browser. Typing always works.',
}

/** Optional checks. Every device stops when this panel closes. */
export function DeviceCheck() {
  const { prefs } = usePrefs()
  const [level, setLevel] = useState(0)
  const [mic, setMic] = useState<'off' | 'on' | 'error'>('off')
  const [micErr, setMicErr] = useState('')
  const meter = useRef<MicMeter | null>(null)
  const [cam, setCam] = useState(false)
  const [mesh, setMesh] = useState(true)
  const speech = useSpeechLocality()
  const [voiceMsg, setVoiceMsg] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const vision = useVision(video, canvas, { enabled: cam, showMesh: mesh })

  useEffect(() => () => meter.current?.stop(), [])

  const toggleMic = async () => {
    if (meter.current) { meter.current.stop(); meter.current = null; setMic('off'); return }
    try {
      meter.current = await startMicMeter(setLevel, () => { setMic('error'); setMicErr(MEDIA_MESSAGES['not-found']) })
      setMic('on')
    } catch (e) {
      setMic('error')
      setMicErr(MEDIA_MESSAGES[classifyMediaError(e)])
    }
  }

  const testVoice = async () => {
    const r = await speak('Hello. This is how interview questions will sound.', { strictLocal: prefs.strictLocal })
    setVoiceMsg(r === 'unavailable' ? (synthesisSupported() ? 'No on-device voice is installed, so voice output stays off. Questions are always shown as text.' : 'Speech output is not supported in this browser.') : '')
  }

  const s = vision.last
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="rounded-xl border border-line p-4">
        <p className="flex items-center gap-2 text-sm font-semibold"><Mic className="size-4" aria-hidden /> Microphone level</p>
        <p className="mt-1 text-xs text-muted">Measured locally with Web Audio. Nothing is recorded.</p>
        <div className="mt-3 h-2 rounded bg-surface-2" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
          <div className="h-2 rounded bg-accent transition-[width]" style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
        <Button size="sm" className="mt-3" onClick={toggleMic}>{mic === 'on' ? 'Stop test' : 'Test microphone'}</Button>
        {mic === 'error' && <p className="mt-2 text-xs text-danger">{micErr}</p>}
        {speech.locality && <p className="mt-3 text-xs text-muted">{LOCALITY_TEXT[speech.locality]}</p>}
        <div className="mt-2"><DictationNotice locality={speech.locality} prefs={prefs} installing={speech.installing} installError={speech.installError} onInstall={() => void speech.install()} /></div>
      </div>

      <div className="rounded-xl border border-line p-4">
        <p className="flex items-center gap-2 text-sm font-semibold"><Volume2 className="size-4" aria-hidden /> Interviewer voice</p>
        <p className="mt-1 text-xs text-muted">{localVoices().length ? `${localVoices().length} on-device English voice(s) found.` : 'Uses on-device voices only in strict local mode.'}</p>
        <Button size="sm" className="mt-3" onClick={testVoice} disabled={!synthesisSupported()}>Play sample</Button>
        {voiceMsg && <p className="mt-2 text-xs text-muted">{voiceMsg}</p>}
      </div>

      <div className="rounded-xl border border-line p-4">
        <p className="flex items-center gap-2 text-sm font-semibold"><Camera className="size-4" aria-hidden /> Camera framing (optional)</p>
        <p className="mt-1 text-xs text-muted">Face analysis runs on this computer. Frames are never saved or sent.</p>
        <Button size="sm" className="mt-3" onClick={() => setCam((c) => !c)}>{cam ? 'Stop camera' : 'Check camera'}</Button>
        {cam && (
          <div className="mt-3">
            <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
              <video ref={video} className="size-full -scale-x-100 object-cover" playsInline muted aria-label="Camera preview" />
              <canvas ref={canvas} className="pointer-events-none absolute inset-0 size-full" aria-hidden />
            </div>
            <Toggle label="Show face mesh" checked={mesh} onChange={setMesh} />
            {vision.status === 'calibrating' && <p className="text-xs text-muted">Calibrating — look at the screen naturally for a moment.</p>}
            {s && (
              <ul className="mt-1 flex flex-wrap gap-1.5 text-xs">
                <li><Badge tone={s.face ? 'ok' : 'warn'}>{s.face ? 'Face found' : 'No face'}</Badge></li>
                {s.centered !== null && <li><Badge tone={s.centered ? 'ok' : 'warn'}>{s.centered ? 'Centred' : 'Off-centre'}</Badge></li>}
                {s.lightingOk !== null && <li><Badge tone={s.lightingOk ? 'ok' : 'warn'}>{s.lightingOk ? 'Lighting OK' : 'Adjust lighting'}</Badge></li>}
              </ul>
            )}
          </div>
        )}
        {vision.error && <div className="mt-2"><Alert tone="warn">{vision.error.message}</Alert></div>}
      </div>
    </div>
  )
}
