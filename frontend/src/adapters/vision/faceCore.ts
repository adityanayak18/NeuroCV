/**
 * Shared MediaPipe Face Landmarker logic (used in the worker and the main-thread fallback).
 * Assets are served locally from /mediapipe/wasm and /models (see scripts/setup-assets.mjs).
 * Only compact per-frame numbers leave this module; frames and landmarks are never stored.
 */
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision'

export const WASM_BASE = '/mediapipe/wasm'
export const MODEL_URL = '/models/face_landmarker.task'

export interface FrameResult {
  face: boolean
  noseX: number | null
  noseY: number | null
  yaw: number | null
  pitch: number | null
  luminance: number
  contrast: number
  inferenceMs: number
  landmarks?: number[] // flattened x,y pairs (subsampled) for the optional on-screen mesh only
}

export async function createLandmarker(wasmBase = WASM_BASE, modelUrl = MODEL_URL): Promise<FaceLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(wasmBase)
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
    outputFaceBlendshapes: false,
  })
}

let lumCanvas: OffscreenCanvas | HTMLCanvasElement | null = null

function luminanceOf(source: CanvasImageSource): { mean: number; std: number } {
  if (!lumCanvas) {
    lumCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(32, 24) : Object.assign(document.createElement('canvas'), { width: 32, height: 24 })
  }
  const ctx = lumCanvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
  if (!ctx) return { mean: 0.5, std: 0.2 }
  ctx.drawImage(source, 0, 0, 32, 24)
  const d = ctx.getImageData(0, 0, 32, 24).data
  let sum = 0
  let sq = 0
  const n = d.length / 4
  for (let i = 0; i < d.length; i += 4) {
    const y = (0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!) / 255
    sum += y
    sq += y * y
  }
  const mean = sum / n
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) }
}

export function eulerFromMatrix(m: ArrayLike<number>): { yaw: number; pitch: number } {
  // column-major 4x4
  const r20 = m[2]!, r21 = m[6]!, r22 = m[10]!
  const pitch = Math.atan2(r21, r22)
  const yaw = Math.atan2(-r20, Math.hypot(r21, r22))
  return { yaw: (yaw * 180) / Math.PI, pitch: (pitch * 180) / Math.PI }
}

export function analyse(lm: FaceLandmarker, source: ImageBitmap | HTMLVideoElement, ts: number, withLandmarks: boolean): FrameResult {
  const t0 = performance.now()
  const res = lm.detectForVideo(source, ts)
  const inferenceMs = performance.now() - t0
  const { mean, std } = luminanceOf(source)
  const pts = res.faceLandmarks?.[0]
  if (!pts || !pts.length) {
    return { face: false, noseX: null, noseY: null, yaw: null, pitch: null, luminance: mean, contrast: std, inferenceMs }
  }
  const nose = pts[1] ?? pts[0]!
  const mat = res.facialTransformationMatrixes?.[0]?.data
  const e = mat ? eulerFromMatrix(mat) : { yaw: null, pitch: null }
  let landmarks: number[] | undefined
  if (withLandmarks) {
    landmarks = []
    for (let i = 0; i < pts.length; i += 3) landmarks.push(pts[i]!.x, pts[i]!.y)
  }
  return { face: true, noseX: nose.x, noseY: nose.y, yaw: e.yaw, pitch: e.pitch, luminance: mean, contrast: std, inferenceMs, landmarks }
}
