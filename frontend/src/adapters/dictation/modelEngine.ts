/**
 * On-device dictation with NeuroCV's own speech model (Moonshine Tiny in a worker).
 *
 * Privacy: microphone samples stay in memory only. Each utterance is resampled to 16 kHz, handed to the
 * worker, transcribed and dropped. Nothing is stored or sent anywhere: the model files come from NeuroCV's
 * own server and the worker cannot reach any other origin.
 */
import type { DictationEvents, DictationHandle } from '../speech'
import { stopSpeaking } from '../speech'
import { recordBlocked } from '../../lib/networkGuard'
import { Segmenter } from './segmenter'
import { MODEL_CACHE, SPEECH_MODEL_ID, SPEECH_MODEL_PROBE, type WorkerIn, type WorkerOut } from './protocol'

export type ModelAvailability = 'ready' | 'missing' | 'unsupported'

export function modelSupported(): boolean {
  return typeof window !== 'undefined' && typeof WebAssembly === 'object' && typeof Worker === 'function'
    && typeof AudioWorkletNode === 'function' && typeof OfflineAudioContext === 'function'
    && !!navigator.mediaDevices?.getUserMedia
}

let availability: Promise<ModelAvailability> | null = null
/** Whether this browser can run the model and the server hosts its files. */
export function modelAvailability(): Promise<ModelAvailability> {
  availability ??= (async () => {
    if (!modelSupported()) return 'unsupported'
    try {
      const r = await fetch(SPEECH_MODEL_PROBE, { cache: 'no-store' })
      return r.ok && (r.headers.get('content-type') ?? '').includes('json') ? 'ready' : 'missing'
    } catch {
      return 'missing'
    }
  })()
  return availability
}

/** True when the model files are already in this browser's cache (no download needed). */
export async function modelCached(): Promise<boolean> {
  if (typeof caches === 'undefined') return false
  try {
    if (!(await caches.has(MODEL_CACHE))) return false
    const keys = await (await caches.open(MODEL_CACHE)).keys()
    return keys.some((k) => k.url.includes(`${SPEECH_MODEL_ID}/onnx/`))
  } catch {
    return false
  }
}

/** Unload the model and delete its cached files from this browser. It downloads again on next use. */
export async function removeModelCache(): Promise<void> {
  disposeModel()
  if (typeof caches !== 'undefined') await caches.delete(MODEL_CACHE)
}

// ------------------------------------------------------------------ worker

let worker: Worker | null = null
let loaded: Promise<void> | null = null
const listeners = new Set<(m: WorkerOut) => void>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./speech.worker.ts', import.meta.url))
  worker.onmessage = (ev: MessageEvent<WorkerOut>) => {
    if (ev.data.type === 'blocked') recordBlocked(ev.data.url)
    for (const l of listeners) l(ev.data)
  }
  return worker
}

function send(m: WorkerIn, transfer: Transferable[] = []) { getWorker().postMessage(m, transfer) }

export function disposeModel(): void {
  worker?.terminate()
  worker = null
  loaded = null
}

export interface LoadProgress { loaded: number; total: number }

/** Load (and on first use download) the model. Resolves when it is warmed up. */
export function loadModel(onProgress?: (p: LoadProgress) => void): Promise<void> {
  const sub = (m: WorkerOut) => { if (m.type === 'progress') onProgress?.(m) }
  listeners.add(sub)
  loaded ??= new Promise<void>((resolve, reject) => {
    const done = (m: WorkerOut) => {
      if (m.type === 'ready') { listeners.delete(done); resolve() }
      if (m.type === 'error' && m.id === undefined) { listeners.delete(done); reject(new Error(m.message)) }
    }
    listeners.add(done)
    send({ type: 'load' })
  })
  const p = loaded
  p.catch(() => { if (loaded === p) disposeModel() }).finally(() => listeners.delete(sub))
  return p
}

let nextId = 1
function transcribe(audio: Float32Array): Promise<string> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    const on = (m: WorkerOut) => {
      if (m.type === 'result' && m.id === id) { listeners.delete(on); resolve(m.text) }
      if (m.type === 'error' && m.id === id) { listeners.delete(on); reject(new Error(m.message)) }
    }
    listeners.add(on)
    send({ type: 'transcribe', id, audio }, [audio.buffer])
  })
}

// ------------------------------------------------------------------ capture

// Copies microphone frames to the page in ~85 ms batches. Inline so it needs no extra file or CDN.
const WORKLET = `class P extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(4096); this.n = 0 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      if (this.n + ch.length > this.buf.length) { this.port.postMessage(this.buf.slice(0, this.n)); this.n = 0 }
      this.buf.set(ch, this.n); this.n += ch.length
    }
    return true
  }
}
registerProcessor('neurocv-pcm', P)`

export async function resampleTo16k(pcm: Float32Array, rate: number): Promise<Float32Array> {
  if (rate === 16_000) return pcm
  const len = Math.max(1, Math.ceil((pcm.length * 16_000) / rate))
  const oc = new OfflineAudioContext(1, len, 16_000)
  const b = oc.createBuffer(1, pcm.length, rate)
  b.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0)
  const s = oc.createBufferSource()
  s.buffer = b
  s.connect(oc.destination)
  s.start()
  return (await oc.startRendering()).getChannelData(0).slice()
}

/**
 * Start dictation with the on-device model. Loads the model first (reporting download progress), then opens
 * the microphone. Text arrives after each pause. `stop()` finishes the current utterance before reporting
 * 'stopped'; `abort()` drops it.
 */
export async function startModelDictation(ev: DictationEvents & { onProgress?: (p: LoadProgress) => void }): Promise<DictationHandle | null> {
  try {
    await loadModel(ev.onProgress)
  } catch {
    ev.onState('error', 'model')
    return null
  }

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    ev.onState('error', e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'not-allowed' : 'audio-capture')
    return null
  }

  stopSpeaking() // never transcribe the interviewer's own voice
  const ctx = new AudioContext()
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  let node: AudioWorkletNode
  try {
    await ctx.audioWorklet.addModule(url)
    node = new AudioWorkletNode(ctx, 'neurocv-pcm')
  } catch {
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
    ev.onState('error', 'audio-capture')
    return null
  } finally {
    URL.revokeObjectURL(url)
  }

  let state: 'listening' | 'stopping' | 'stopped' = 'listening'
  let queue = Promise.resolve()
  let pending = 0
  const showInterim = () => ev.onText('', pending ? 'Transcribing…' : '')

  const rate = ctx.sampleRate
  const aborted = () => state === 'stopped'
  const seg = new Segmenter({ sampleRate: rate }, (pcm) => {
    pending++
    showInterim()
    ev.onTiming(seg.totalSpeechMs)
    queue = queue.then(async () => {
      try {
        if (aborted()) return
        const text = await transcribe(await resampleTo16k(pcm, rate))
        if (!aborted() && text) ev.onText(text, '')
      } catch {
        if (!aborted()) ev.onState('error', 'transcribe')
      } finally {
        pending--
        if (!aborted()) showInterim()
      }
    })
  })

  node.port.onmessage = (e: MessageEvent<Float32Array>) => { if (state === 'listening') seg.push(e.data) }
  const src = ctx.createMediaStreamSource(stream)
  src.connect(node)
  node.connect(ctx.destination) // keeps the node pulled; the processor writes silence
  const track = stream.getAudioTracks()[0]
  if (track) track.onended = () => handle.stop()

  const release = () => {
    node.port.onmessage = null
    src.disconnect()
    node.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
  }

  let finished: Promise<void> | null = null
  const finish = (): Promise<void> => {
    if (finished) return finished
    if (state !== 'listening') return Promise.resolve()
    state = 'stopping'
    seg.flush()
    release()
    finished = queue.then(() => {
      if (state === 'stopped') return
      state = 'stopped'
      ev.onTiming(seg.totalSpeechMs)
      ev.onState('stopped')
    })
    return finished
  }

  const handle: DictationHandle = {
    stop: () => { void finish() },
    finish,
    abort: () => {
      if (state === 'stopped') return
      const wasListening = state === 'listening'
      state = 'stopped'
      if (wasListening) release()
      ev.onText('', '')
    },
  }
  ev.onState('listening')
  return handle
}
