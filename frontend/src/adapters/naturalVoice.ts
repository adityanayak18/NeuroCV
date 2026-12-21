/**
 * The interviewer's natural voice. In the PC version NeuroCV's own server on this computer turns the text into speech;
 * nothing goes to the internet and no audio is saved. Without a server, recorded lines are played. Clips arrive with mouth-shape timings, so the character's lips follow the sound
 * that is actually playing.
 */
import { api, ApiError } from '../lib/api'
import type { SpeechClip } from '../lib/types'
import { pulseSpeech, sceneBus } from '../studio/sceneBus'
import { SERVERLESS } from '../lib/edition'
import { recordedClip, recordedLines, type Clip } from './recordedVoice'

const MAX_CLIPS = 40
const clips = new Map<string, Promise<Clip>>()
let status: Promise<boolean> | null = null
let ctx: AudioContext | null = null
let current: { stop: () => void } | null = null

/** Is the natural voice installed? Asked once; a failed request is asked again next time. */
export function naturalVoiceAvailable(): Promise<boolean> {
  if (SERVERLESS) return Promise.resolve(true)
  status ??= api.voiceStatus().then((s) => s.available, () => { status = null; return false })
  return status
}

/** Sentences, so the first one can start while the rest is still being prepared. Tiny ones join their neighbour. */
export function sentences(text: string): string[] {
  const parts = text.replace(/\s+/g, ' ').trim().match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+(?=\S)[^.!?]*)*[.!?]*\s*/g) ?? []
  const out: string[] = []
  for (const p of parts.map((x) => x.trim()).filter(Boolean)) {
    const last = out.length - 1
    if (last >= 0 && (p.length < 16 || out[last]!.length < 16) && out[last]!.length + p.length < 200) out[last] += ` ${p}`
    else out.push(p)
  }
  return out.flatMap((s) => (s.length <= 400 ? [s] : s.match(/.{1,380}(?:[,;:]?\s|$)/g)?.map((x) => x.trim()) ?? [s.slice(0, 400)]))
}

/** What to fetch and play one after the other. Null when it can't be said with this voice. */
const pieces = async (text: string, voice: string): Promise<string[] | null> => (SERVERLESS ? recordedLines(text, voice) : sentences(text))

function decode(c: SpeechClip): Clip {
  const raw = atob(c.audio)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  const pcm = new DataView(bytes.buffer)
  const samples = new Float32Array(bytes.length >> 1)
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768
  return { samples, rate: c.sample_rate, visemes: c.visemes }
}

/** The server speaks one clip at a time, so requests wait here: what is being said now goes before what comes later. */
const waiting: { run: () => Promise<unknown>; urgent: boolean; key: string }[] = []
let working = false
async function work(): Promise<void> {
  if (working) return
  working = true
  while (waiting.length) {
    const i = Math.max(0, waiting.findIndex((w) => w.urgent))
    await waiting.splice(i, 1)[0]!.run().catch(() => undefined)
  }
  working = false
}

function clip(text: string, voice: string, urgent: boolean): Promise<Clip> {
  const key = `${voice}|${text}`
  let p = clips.get(key)
  if (!p) {
    if (SERVERLESS) p = recordedClip(text, voice)
    else {
      p = new Promise<Clip>((resolve, reject) => {
        waiting.push({ key, urgent, run: () => api.speech(text, voice).then(decode).then(resolve, reject) })
      })
      void work()
    }
    p.catch(() => clips.delete(key))
    clips.set(key, p)
    if (clips.size > MAX_CLIPS) clips.delete(clips.keys().next().value!)
  } else if (urgent) waiting.forEach((w) => { if (w.key === key) w.urgent = true })
  return p
}

/** Get speech ready ahead of time. Failures are ignored here and handled when it is actually spoken. */
export async function prepareSpeech(text: string, voice: string): Promise<void> {
  if (!(await naturalVoiceAvailable())) return
  const parts = await pieces(text, voice).catch(() => null)
  for (const s of parts ?? []) await clip(s, voice, false).catch(() => undefined)
}

export function forgetSpeech(): void { clips.clear() }

/** Mouth shape at time `t` seconds into a clip. */
export function shapeAt(visemes: [number, number][], t: number): number {
  let lo = 0
  let hi = visemes.length - 1
  if (hi < 0 || t < visemes[0]![0]) return 0
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (visemes[mid]![0] <= t) lo = mid
    else hi = mid - 1
  }
  return visemes[lo]![1]
}

export type SpeakResult = 'done' | 'unavailable' | 'cancelled' | 'blocked'

/**
 * Speak with a natural voice. 'blocked' means the browser refuses sound until the user interacts with the page
 * (for example right after a refresh).
 */
export async function speakNaturally(text: string, voice: string, onStart?: () => void): Promise<SpeakResult> {
  stopNaturalVoice()
  let cancelled = false
  let wake: () => void = () => undefined
  const cancelledPromise = new Promise<void>((r) => { wake = r })
  const sources = new Set<AudioBufferSourceNode>()
  const playing: { start: number; end: number; visemes: [number, number][] }[] = []
  let pulse = 0
  const me = {
    stop: () => {
      cancelled = true
      sources.forEach((s) => { try { s.stop() } catch { /* already ended */ } })
      wake()
    },
  }
  current = me
  const tidy = () => {
    clearInterval(pulse)
    if (current === me) { current = null; sceneBus.mouth = null }
  }
  try {
    if (!(await naturalVoiceAvailable())) return 'unavailable'
    if (cancelled) return 'cancelled'
    ctx ??= new AudioContext()
    if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 400))])
    if (cancelled) return 'cancelled'
    if (ctx.state !== 'running') return 'blocked'
    const audio = ctx
    const parts = await pieces(text, voice)
    if (cancelled) return 'cancelled'
    if (!parts) return 'unavailable'
    parts.forEach((p) => void clip(p, voice, true).catch(() => undefined)) // all queued now, in order
    let next = 0
    let started = false
    for (const p of parts) {
      const c = await Promise.race([clip(p, voice, true), cancelledPromise])
      if (cancelled || !c) return 'cancelled'
      const buf = audio.createBuffer(1, c.samples.length, c.rate)
      buf.getChannelData(0).set(c.samples)
      const src = audio.createBufferSource()
      src.buffer = buf
      src.connect(audio.destination)
      const start = Math.max(next, audio.currentTime + 0.04)
      src.start(start)
      sources.add(src)
      src.onended = () => sources.delete(src)
      next = start + buf.duration
      playing.push({ start, end: next, visemes: c.visemes })
      if (!started) {
        started = true
        const heard = () => audio.currentTime - (audio.outputLatency || 0)
        sceneBus.mouth = () => {
          const t = heard()
          const seg = playing.find((s) => t >= s.start && t < s.end)
          return seg ? shapeAt(seg.visemes, t - seg.start) : 0
        }
        pulse = window.setInterval(() => { if (sceneBus.mouth?.()) pulseSpeech() }, 110)
        onStart?.()
      }
    }
    const left = Math.max(0, next - audio.currentTime) * 1000 + 60
    let timer = 0
    await Promise.race([new Promise((r) => { timer = window.setTimeout(r, left) }), cancelledPromise])
    clearTimeout(timer)
    return cancelled ? 'cancelled' : 'done'
  } catch (e) {
    if (cancelled) return 'cancelled'
    if (e instanceof ApiError && e.code === 'VOICE_NOT_INSTALLED') status = null
    sources.forEach((s) => { try { s.stop() } catch { /* already ended */ } })
    return 'unavailable'
  } finally {
    tidy()
  }
}

export function stopNaturalVoice(): void {
  current?.stop()
  current = null
  sceneBus.mouth = null
}

export const naturalVoiceSpeaking = (): boolean => current !== null
