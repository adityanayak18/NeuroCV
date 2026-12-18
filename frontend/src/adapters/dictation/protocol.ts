/** Messages between the page and the on-device speech worker. */
export const SPEECH_MODEL_ID = 'moonshine-tiny-ONNX'
/** Served by NeuroCV itself (installed by `npm run setup:assets`). */
export const SPEECH_MODEL_PROBE = `/models/${SPEECH_MODEL_ID}/config.json`
/** Transformers.js browser cache (Cache Storage) that holds downloaded model files. */
export const MODEL_CACHE = 'transformers-cache'

export type WorkerIn =
  | { type: 'load' }
  | { type: 'transcribe'; id: number; audio: Float32Array }

export type WorkerOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; ms: number; threads: number }
  | { type: 'result'; id: number; text: string; ms: number }
  | { type: 'error'; id?: number; message: string }
  | { type: 'blocked'; url: string }
