/// <reference lib="webworker" />
/**
 * On-device speech-to-text worker. Runs the Moonshine Tiny model with Transformers.js on ONNX Runtime's
 * WASM backend. The model and runtime are served by NeuroCV itself; remote model hubs are disabled and the
 * network guard blocks anything else, so audio and text never leave the device.
 */
import { env, pipeline } from '@huggingface/transformers'
import { installNetworkGuard } from '../../lib/networkGuard'
import { SPEECH_MODEL_ID, type WorkerIn, type WorkerOut } from './protocol'

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m)
installNetworkGuard(self as never, (url) => post({ type: 'blocked', url }))

env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = '/models/'
env.backends.onnx.wasm!.wasmPaths = { mjs: '/ort/ort-wasm-simd-threaded.mjs', wasm: '/ort/ort-wasm-simd-threaded.wasm' }

type Asr = (audio: Float32Array, opts?: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>
let asr: Promise<Asr> | null = null

/**
 * Downloads can drop: on a weak connection, or when a server compresses the model, because the library asks for each file
 * twice and the browser's cache may then fail one of them. Finished files are kept, so trying again is cheap.
 */
async function retry<T>(run: () => Promise<T>, times = 3): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await run()
    } catch (e) {
      if (n >= times) throw e
      await new Promise((r) => setTimeout(r, 500 * n))
    }
  }
}

function load(): Promise<Asr> {
  asr ??= (async () => {
    const t = performance.now()
    const p = await retry(() => pipeline('automatic-speech-recognition', SPEECH_MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (i: { status: string; loaded?: number; total?: number }) => {
        if (i.status === 'progress_total' && i.total) post({ type: 'progress', loaded: i.loaded ?? 0, total: i.total })
      },
    }))
    // Warm up once so the first real answer isn't slowed by kernel initialisation.
    await p(new Float32Array(16_000), { max_new_tokens: 4 })
    post({ type: 'ready', ms: Math.round(performance.now() - t), threads: env.backends.onnx.wasm?.numThreads ?? 1 })
    return p as unknown as Asr
  })()
  asr.catch(() => { asr = null })
  return asr
}

/** Moonshine can loop on silence; cap output at roughly the speaking rate for the clip length. */
const maxTokens = (samples: number) => Math.ceil((samples / 16_000) * 7) + 4

self.onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const m = ev.data
  try {
    if (m.type === 'load') {
      await load()
    } else if (m.type === 'transcribe') {
      const p = await load()
      const t = performance.now()
      const r = await p(m.audio, { max_new_tokens: maxTokens(m.audio.length) })
      const text = (Array.isArray(r) ? r.map((x) => x.text).join(' ') : r.text).trim()
      post({ type: 'result', id: m.id, text, ms: Math.round(performance.now() - t) })
    }
  } catch (e) {
    post({ type: 'error', id: m.type === 'transcribe' ? m.id : undefined, message: e instanceof Error ? e.message : String(e) })
  }
}
