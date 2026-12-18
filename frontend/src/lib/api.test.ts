import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, activeProfile, setActiveProfile } from './api'

afterEach(() => vi.unstubAllGlobals())

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('api client', () => {
  it('sends the active profile header and parses JSON', async () => {
    setActiveProfile('prof_abc')
    const fetchMock = vi.fn().mockResolvedValue(json(200, { status: 'ok', version: '0.1.0', schema_version: 2, schema_head: 2 }))
    vi.stubGlobal('fetch', fetchMock)
    const h = await api.health()
    expect(h.status).toBe('ok')
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/v1/health')
    expect((init as RequestInit).headers).toMatchObject({ 'X-Profile-Id': 'prof_abc' })
  })

  it('maps structured errors to ApiError with recovery text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(409, { error: { code: 'STALE_TURN', message: 'Old tab', recovery: 'Reload.' } })))
    const err = await api.session('ses_x').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, code: 'STALE_TURN', message: 'Old tab', recovery: 'Reload.' })
  })

  it('reports an unreachable backend as an offline error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const err = (await api.health().catch((e: unknown) => e)) as ApiError
    expect(err.code).toBe('NETWORK')
    expect(err.offline).toBe(true)
  })

  it('falls back to the default profile when the stored one no longer exists', async () => {
    setActiveProfile('prof_gone')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(404, { error: { code: 'PROFILE_NOT_FOUND', message: 'x', recovery: 'y' } })))
    await api.settings().catch(() => undefined)
    expect(activeProfile()).toBe('prof_default')
  })
})
