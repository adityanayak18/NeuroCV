import { describe, expect, it, vi } from 'vitest'
import { blocked, installNetworkGuard, isSameOrigin } from './networkGuard'

function fakeScope() {
  const realFetch = vi.fn().mockResolvedValue(new Response('ok'))
  const opened: string[] = []
  class FakeXHR { open(_m: string, url: string) { opened.push(url) } }
  const beacons: string[] = []
  const scope = {
    location: { origin: 'http://127.0.0.1:8000', href: 'http://127.0.0.1:8000/interview/x' },
    fetch: realFetch as unknown as typeof fetch,
    XMLHttpRequest: FakeXHR as unknown as typeof XMLHttpRequest,
    navigator: { sendBeacon: (u: string | URL) => { beacons.push(String(u)); return true } },
  }
  installNetworkGuard(scope)
  return { scope, realFetch, opened, beacons }
}

describe('network guard', () => {
  it('classifies origins', () => {
    const s = { location: { origin: 'http://127.0.0.1:8000', href: 'http://127.0.0.1:8000/' } }
    expect(isSameOrigin('/api/v1/health', s)).toBe(true)
    expect(isSameOrigin('http://127.0.0.1:8000/models/x.task', s)).toBe(true)
    expect(isSameOrigin('blob:http://127.0.0.1:8000/abc', s)).toBe(true)
    expect(isSameOrigin('https://odml.pa.googleapis.com/v1/log', s)).toBe(false)
    expect(isSameOrigin('http://localhost:8000/', s)).toBe(false)
  })

  it('lets same-origin requests through and blocks third-party telemetry', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const { scope, realFetch, opened, beacons } = fakeScope()
    await scope.fetch('/api/v1/health')
    expect(realFetch).toHaveBeenCalledTimes(1)
    await expect(scope.fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' })).rejects.toThrow(/blocked/)
    expect(realFetch).toHaveBeenCalledTimes(1)
    expect(blocked).toContain('https://odml.pa.googleapis.com/v1/log')
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('odml.pa.googleapis.com'))

    const x = new scope.XMLHttpRequest()
    x.open('GET', '/mediapipe/wasm/vision_wasm_internal.js')
    expect(() => x.open('POST', 'https://example.com/collect')).toThrow(/blocked/)
    expect(opened).toEqual(['/mediapipe/wasm/vision_wasm_internal.js'])

    expect(scope.navigator.sendBeacon('https://example.com/b')).toBe(false)
    expect(scope.navigator.sendBeacon('/api/v1/x')).toBe(true)
    expect(beacons).toEqual(['/api/v1/x'])
  })
})
