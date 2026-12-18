/// <reference lib="webworker" />
/* MediaPipe's loader calls importScripts(). Module workers (Vite dev) forbid it, so we
 * fall back to a synchronous same-origin fetch + global eval of the local loader file. */
const g = self as unknown as { importScripts: (...u: string[]) => void }
const nativeImport = typeof g.importScripts === 'function' ? g.importScripts.bind(self) : null
g.importScripts = (...urls: string[]) => {
  for (const url of urls) {
    try {
      if (!nativeImport) throw new Error('no importScripts')
      nativeImport(url)
    } catch {
      const x = new XMLHttpRequest()
      x.open('GET', url, false)
      x.send()
      if (x.status >= 400) throw new Error(`failed to load ${url}`)
      ;(0, eval)(x.responseText)
    }
  }
}

import type { FaceLandmarker } from '@mediapipe/tasks-vision'
import { installNetworkGuard } from '../../lib/networkGuard'
import { analyse, createLandmarker } from './faceCore'

// MediaPipe's bundled usage logger would otherwise POST to Google from this worker. Blocks are reported to
// the page so they show up in Settings → Diagnostics.
installNetworkGuard(self as never, (url) => (self as unknown as Worker).postMessage({ type: 'blocked', url }))

let lm: FaceLandmarker | null = null

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data as { type: 'init' } | { type: 'frame'; bitmap: ImageBitmap; ts: number; landmarks: boolean } | { type: 'close' }
  try {
    if (msg.type === 'init') {
      lm = await createLandmarker(new URL('/mediapipe/wasm', self.location.origin).href,
        new URL('/models/face_landmarker.task', self.location.origin).href)
      ;(self as unknown as Worker).postMessage({ type: 'ready' })
    } else if (msg.type === 'frame') {
      if (!lm) { msg.bitmap.close(); return }
      const r = analyse(lm, msg.bitmap, msg.ts, msg.landmarks)
      msg.bitmap.close()
      ;(self as unknown as Worker).postMessage({ type: 'result', result: r })
    } else if (msg.type === 'close') {
      lm?.close() // releases WASM memory; MediaPipe also flushes its (blocked) usage log here
      lm = null
      ;(self as unknown as Worker).postMessage({ type: 'closed' })
      self.close()
    }
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ type: 'error', message: String((err as Error)?.message ?? err) })
  }
}
