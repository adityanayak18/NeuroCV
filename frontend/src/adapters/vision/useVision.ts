import { useCallback, useEffect, useRef, useState } from 'react'
import { classifyMediaError, MEDIA_MESSAGES, type MediaFailure } from '../audioLevel'
import { BucketAggregator, median, toSample, type Calibration, type Sample } from './aggregate'
import type { FrameResult } from './faceCore'
import { recordBlocked } from '../../lib/networkGuard'

export type VisionStatus = 'off' | 'starting' | 'calibrating' | 'running' | 'error'

interface Options {
  enabled: boolean
  showMesh: boolean
  micActive?: () => boolean | null
}

/**
 * Optional camera analysis. Runs MediaPipe in a worker (main-thread fallback), samples
 * adaptively (≈4/s, slower under load), and keeps only compact aggregates in memory.
 * Raw frames and landmark streams are never stored or uploaded.
 */
export function useVision(videoRef: React.RefObject<HTMLVideoElement | null>, canvasRef: React.RefObject<HTMLCanvasElement | null>, opts: Options) {
  const [status, setStatus] = useState<VisionStatus>('off')
  const [error, setError] = useState<{ kind: MediaFailure | 'model'; message: string } | null>(null)
  const [last, setLast] = useState<Sample | null>(null)
  const [backend, setBackend] = useState<'worker' | 'main' | null>(null)
  const agg = useRef(new BucketAggregator())
  const turnStart = useRef(performance.now())
  const cal = useRef<Calibration | null>(null)
  const calSamples = useRef<{ yaw: number; pitch: number }[]>([])
  const optsRef = useRef(opts)
  optsRef.current = opts

  const resetTurn = useCallback(() => {
    turnStart.current = performance.now()
    return agg.current.flush()
  }, [])

  const flush = useCallback(() => agg.current.flush(), [])

  const recalibrate = useCallback(() => {
    cal.current = null
    calSamples.current = []
    setStatus((s) => (s === 'running' ? 'calibrating' : s))
  }, [])

  useEffect(() => {
    if (!opts.enabled) { setStatus('off'); return }
    let cancelled = false
    const videoEl = videoRef.current // captured: the element may unmount before cleanup runs
    let stream: MediaStream | null = null
    let worker: Worker | null = null
    let mainLm: { analyse: (v: HTMLVideoElement, ts: number, l: boolean) => FrameResult; close: () => void } | null = null
    let timer = 0
    let interval = 250
    let busy = false
    let prev: FrameResult | null = null
    let lastUi = 0

    const handle = (r: FrameResult) => {
      busy = false
      interval = r.inferenceMs > 250 ? 1000 : r.inferenceMs > 120 ? 500 : 250
      const now = performance.now()
      if (!cal.current && r.face && r.yaw !== null && r.pitch !== null) {
        calSamples.current.push({ yaw: r.yaw, pitch: r.pitch })
        if (calSamples.current.length >= 8) {
          cal.current = { yaw: median(calSamples.current.map((c) => c.yaw)), pitch: median(calSamples.current.map((c) => c.pitch)) }
          setStatus('running')
        }
      }
      const s = toSample(r, now, prev, cal.current, optsRef.current.micActive?.() ?? null)
      prev = r
      if (cal.current) agg.current.add(s, turnStart.current)
      if (now - lastUi > 500) { lastUi = now; setLast(s) }
      drawMesh(r)
    }

    const drawMesh = (r: FrameResult) => {
      const c = canvasRef.current
      const v = videoRef.current
      if (!c || !v) return
      const ctx = c.getContext('2d')
      if (!ctx) return
      c.width = v.clientWidth
      c.height = v.clientHeight
      ctx.clearRect(0, 0, c.width, c.height)
      if (!optsRef.current.showMesh || !r.landmarks) return
      ctx.fillStyle = 'rgba(125,220,207,0.85)'
      for (let i = 0; i < r.landmarks.length; i += 2) {
        ctx.fillRect((1 - r.landmarks[i]!) * c.width, r.landmarks[i + 1]! * c.height, 1.6, 1.6) // mirrored preview
      }
    }

    const loop = async () => {
      if (cancelled) return
      const v = videoRef.current
      if (v && v.readyState >= 2 && !busy && !document.hidden) {
        busy = true
        const ts = performance.now()
        try {
          if (worker) {
            const bmp = await createImageBitmap(v)
            worker.postMessage({ type: 'frame', bitmap: bmp, ts, landmarks: optsRef.current.showMesh }, [bmp])
          } else if (mainLm) {
            handle(mainLm.analyse(v, ts, optsRef.current.showMesh))
          } else busy = false
        } catch {
          busy = false
        }
      }
      timer = window.setTimeout(loop, document.hidden ? 1000 : interval)
    }

    const startMain = async () => {
      const core = await import('./faceCore')
      const lm = await core.createLandmarker()
      mainLm = { analyse: (v, ts, l) => core.analyse(lm, v, ts, l), close: () => lm.close() }
      setBackend('main')
    }

    ;(async () => {
      setStatus('starting')
      setError(null)
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } })
      } catch (e) {
        const kind = classifyMediaError(e)
        if (!cancelled) { setError({ kind, message: MEDIA_MESSAGES[kind] }); setStatus('error') }
        return
      }
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
      stream.getVideoTracks().forEach((t) => t.addEventListener('ended', () => {
        setError({ kind: 'not-found', message: 'The camera was disconnected. Text answers still work.' })
        setStatus('error')
      }))
      const v = videoRef.current
      if (v) {
        v.srcObject = stream
        v.muted = true
        await v.play().catch(() => undefined)
      }
      try {
        worker = new Worker(new URL('./face.worker.ts', import.meta.url))
        await new Promise<void>((resolve, reject) => {
          const t = window.setTimeout(() => reject(new Error('worker timeout')), 20000)
          worker!.onmessage = (ev: MessageEvent) => {
            const d = ev.data as { type: string; result?: FrameResult; message?: string; url?: string }
            if (d.type === 'ready') { clearTimeout(t); resolve() }
            else if (d.type === 'result' && d.result) handle(d.result)
            else if (d.type === 'blocked' && d.url) recordBlocked(d.url)
            else if (d.type === 'error') { busy = false; clearTimeout(t); reject(new Error(d.message)) }
          }
          worker!.onerror = (er) => { clearTimeout(t); reject(new Error(er.message)) }
          worker!.postMessage({ type: 'init' })
        })
        setBackend('worker')
      } catch {
        worker?.terminate()
        worker = null
        try {
          await startMain()
        } catch (e) {
          if (!cancelled) {
            setError({ kind: 'model', message: `Face analysis assets could not load (${String((e as Error).message).slice(0, 80)}). Run "npm run setup:assets". The camera preview and text answers still work.` })
            setStatus('error')
          }
          return
        }
      }
      if (cancelled) return
      setStatus(cal.current ? 'running' : 'calibrating')
      void loop()
    })()

    return () => {
      cancelled = true
      clearTimeout(timer)
      if (worker) {
        // Let the worker release MediaPipe cleanly; force-terminate if it doesn't answer quickly.
        const w = worker
        const kill = window.setTimeout(() => w.terminate(), 1000)
        w.onmessage = null
        w.addEventListener('message', (ev: MessageEvent) => {
          const d = ev.data as { type: string; url?: string }
          if (d.type === 'blocked' && d.url) recordBlocked(d.url)
          if (d.type === 'closed') { clearTimeout(kill); w.terminate() }
        })
        w.postMessage({ type: 'close' })
      }
      mainLm?.close()
      stream?.getTracks().forEach((t) => t.stop())
      if (videoEl) videoEl.srcObject = null
      setStatus('off')
    }
  }, [opts.enabled, videoRef, canvasRef])

  return { status, error, last, backend, resetTurn, flush, recalibrate, calibrated: !!cal.current }
}
