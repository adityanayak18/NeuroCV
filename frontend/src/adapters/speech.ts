/**
 * Speech adapters behind a small interface so a native mobile client can swap them.
 *
 * Locality rules:
 * - Synthesis uses only voices that report `localService === true` in strict local mode.
 * - Recognition in Chromium-based browsers normally streams audio to a cloud service.
 *   It is treated as OFF-DEVICE unless the browser confirms on-device processing
 *   (`SpeechRecognition.available({ processLocally: true })`). Off-device recognition
 *   needs a separate explicit opt-in and is blocked in strict local mode.
 */

import { naturalVoiceSpeaking, speakNaturally, stopNaturalVoice, type SpeakResult } from './naturalVoice'
import { pulseSpeech } from '../studio/sceneBus'

type SRConstructor = (new () => SpeechRecognitionLike) & {
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>
  install?: (o: { langs: string[]; processLocally: boolean }) => Promise<boolean>
}

export interface SpeechRecognitionLike extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally?: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onspeechstart: (() => void) | null
  onspeechend: (() => void) | null
}

function SR(): SRConstructor | null {
  const w = window as unknown as { SpeechRecognition?: SRConstructor; webkitSpeechRecognition?: SRConstructor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export type RecognitionLocality = 'on-device' | 'on-device-downloadable' | 'cloud' | 'unsupported'

export async function recognitionLocality(lang = 'en-US'): Promise<RecognitionLocality> {
  const C = SR()
  if (!C) return 'unsupported'
  if (typeof C.available === 'function') {
    try {
      const r = await C.available({ langs: [lang], processLocally: true })
      if (r === 'available') return 'on-device'
      if (r === 'downloadable' || r === 'downloading') return 'on-device-downloadable'
    } catch {
      /* fall through */
    }
  }
  return 'cloud'
}

export const INSTALL_TIMEOUT_MS = 5 * 60_000

/** True when the browser can download an on-device language pack on request (Chrome 139+). */
export function canInstallOnDevice(): boolean {
  return typeof SR()?.install === 'function'
}

/**
 * Ask the browser to download its on-device speech pack. Must run from a user gesture.
 * The browser downloads from its own vendor; no interview audio or text is sent.
 * Resolves with the locality after the attempt.
 */
export async function installOnDeviceSpeech(lang = 'en-US'): Promise<RecognitionLocality> {
  const C = SR()
  if (!C?.install) throw new Error('This browser cannot download on-device speech.')
  // Some Chromium builds never settle this promise (e.g. when the component updater is disabled), so give up
  // after a generous limit instead of leaving the button spinning.
  let timer = 0
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('The browser’s speech download did not finish. Check your connection and try again.')), INSTALL_TIMEOUT_MS)
  })
  const ok = await Promise.race([C.install({ langs: [lang], processLocally: true }), timeout]).finally(() => clearTimeout(timer))
  if (!ok) throw new Error('The browser did not install the speech pack. Check your connection and try again.')
  return recognitionLocality(lang)
}

export function localVoices(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return []
  return speechSynthesis.getVoices().filter((v) => v.localService && v.lang.toLowerCase().startsWith('en'))
}

export function synthesisSupported(): boolean {
  return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

export interface SpeakOptions {
  strictLocal: boolean
  /** Natural voice to use. Without it, or when it isn't installed, the browser's own voice speaks. */
  voice?: string
  gender?: 'female' | 'male'
  onStart?: () => void
}

/** Speak text. Resolves when finished or cancelled; 'blocked' when the browser wants a click first. */
export async function speak(text: string, opts: SpeakOptions = { strictLocal: true }): Promise<SpeakResult> {
  if (opts.voice) {
    const r = await speakNaturally(text, opts.voice, opts.onStart)
    if (r !== 'unavailable') return r
  }
  return speakWithBrowser(text, opts)
}

const FEMALE = /zira|jenny|aria|samantha|susan|hazel|heera|female|catherine|karen|moira|tessa/i
const MALE = /david|mark|guy|daniel|george|ravi|male|james|richard|alex\b|fred/i

/** The browser's own voice. `gender` picks a matching system voice when there is one. */
function speakWithBrowser(text: string, opts: SpeakOptions): Promise<SpeakResult> {
  return new Promise((resolve) => {
    if (!synthesisSupported()) return resolve('unavailable')
    const voices = opts.strictLocal ? localVoices() : speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'))
    if (!voices.length) return resolve('unavailable')
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    const wanted = opts.gender === 'female' ? voices.find((v) => FEMALE.test(v.name)) : opts.gender === 'male' ? voices.find((v) => MALE.test(v.name) && !/female/i.test(v.name)) : undefined
    u.voice = wanted ?? voices.find((v) => v.default) ?? voices[0]!
    u.rate = 1
    u.onstart = () => opts.onStart?.()
    u.onboundary = () => pulseSpeech() // real synthesis events, not an invented waveform
    u.onend = () => resolve('done')
    u.onerror = (e) => resolve(e.error === 'interrupted' || e.error === 'canceled' ? 'cancelled' : 'unavailable')
    speechSynthesis.speak(u)
  })
}

export function stopSpeaking(): void {
  stopNaturalVoice()
  if (synthesisSupported()) speechSynthesis.cancel()
}

export function isSpeaking(): boolean {
  return naturalVoiceSpeaking() || (synthesisSupported() && speechSynthesis.speaking)
}

export interface DictationHandle {
  stop: () => void
  abort: () => void
  /** Stop and wait until every utterance already heard has been transcribed (model engine only). */
  finish?: () => Promise<void>
}

export interface DictationEvents {
  onText: (finalText: string, interim: string) => void
  onState: (s: 'listening' | 'stopped' | 'error', detail?: string) => void
  onTiming: (speechMs: number) => void
}

/** Start dictation. Caller must have verified locality / consent. Never starts while synthesis speaks. */
export function startDictation(locality: RecognitionLocality, ev: DictationEvents, lang = 'en-US'): DictationHandle | null {
  const C = SR()
  if (!C || locality === 'unsupported') return null
  stopSpeaking() // never transcribe the interviewer's own voice
  const rec = new C()
  rec.lang = lang
  rec.continuous = true
  rec.interimResults = true
  if (locality === 'on-device') rec.processLocally = true
  let speechStart = 0
  let total = 0
  rec.onspeechstart = () => { speechStart = performance.now() }
  rec.onspeechend = () => {
    if (speechStart) { total += performance.now() - speechStart; speechStart = 0; ev.onTiming(total) }
  }
  rec.onresult = (e) => {
    let fin = ''
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]!
      if (r.isFinal) fin += r[0]!.transcript
      else interim += r[0]!.transcript
    }
    ev.onText(fin, interim)
  }
  rec.onerror = (e) => ev.onState('error', e.error)
  rec.onend = () => {
    if (speechStart) { total += performance.now() - speechStart; speechStart = 0; ev.onTiming(total) }
    ev.onState('stopped')
  }
  try {
    rec.start()
    ev.onState('listening')
  } catch (e) {
    ev.onState('error', String(e))
    return null
  }
  return { stop: () => rec.stop(), abort: () => rec.abort() }
}
