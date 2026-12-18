import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecognitionLocality } from '../../adapters/speech'
import type { ModelAvailability } from '../../adapters/dictation/modelEngine'

const model = { value: 'unsupported' as ModelAvailability }
vi.mock('../../adapters/dictation/modelEngine', () => ({ modelAvailability: async () => model.value }))
const { chooseEngine, DictationNotice, useSpeechLocality } = await import('./DictationNotice')

const strict = { strictLocal: true, cloudSpeechOptIn: false }
const optedIn = { strictLocal: false, cloudSpeechOptIn: true }

type FakeSR = { available?: ReturnType<typeof vi.fn>; install?: ReturnType<typeof vi.fn> }
function fakeRecognition(statics: FakeSR) {
  const C = Object.assign(function SpeechRecognition() {}, statics)
  ;(window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = C
}
beforeEach(() => { model.value = 'unsupported' })
afterEach(() => { delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition })

function Harness() {
  const s = useSpeechLocality()
  return (
    <>
      <p data-testid="locality">{s.locality ?? 'checking'}</p>
      <DictationNotice locality={s.locality} model={s.model} prefs={strict} installing={s.installing} installError={s.installError} onInstall={() => void s.install()} />
    </>
  )
}

const renderNotice = (locality: RecognitionLocality, m: ModelAvailability, prefs = strict) =>
  render(<MemoryRouter><DictationNotice locality={locality} model={m} prefs={prefs} installing={false} installError="" onInstall={() => {}} /></MemoryRouter>)

describe('chooseEngine', () => {
  it('prefers the browser’s own on-device recognition', () => {
    expect(chooseEngine('on-device', 'ready', strict)).toBe('browser-local')
  })
  it('uses NeuroCV’s on-device model in strict local mode when the browser would go online', () => {
    expect(chooseEngine('cloud', 'ready', strict)).toBe('model')
    expect(chooseEngine('unsupported', 'ready', strict)).toBe('model')
    expect(chooseEngine('on-device-downloadable', 'ready', strict)).toBe('model')
  })
  it('uses the browser’s online service only with strict mode off and an explicit opt-in', () => {
    expect(chooseEngine('cloud', 'ready', optedIn)).toBe('browser-cloud')
    expect(chooseEngine('cloud', 'missing', { strictLocal: false, cloudSpeechOptIn: false })).toBeNull()
    expect(chooseEngine('cloud', 'missing', { strictLocal: true, cloudSpeechOptIn: true })).toBeNull()
    expect(chooseEngine('on-device-downloadable', 'missing', optedIn)).toBe('browser-cloud')
  })
  it('has no engine when nothing on-device is available and online speech is not allowed', () => {
    expect(chooseEngine('cloud', 'missing', strict)).toBeNull()
    expect(chooseEngine('unsupported', 'unsupported', optedIn)).toBeNull()
    expect(chooseEngine(null, null, optedIn)).toBeNull()
  })
})

describe('DictationNotice', () => {
  it('says how to install the model when the server lacks it', () => {
    renderNotice('cloud', 'missing')
    expect(screen.getByText(/on-device speech model isn’t installed/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open privacy settings/i })).toHaveAttribute('href', '/settings#s-privacy')
  })

  it('explains when the browser cannot run the model and only online speech is left', () => {
    renderNotice('cloud', 'unsupported')
    expect(screen.getByText(/can’t run NeuroCV’s on-device speech model/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open privacy settings/i })).toBeInTheDocument()
  })

  it('renders nothing when an engine is available', () => {
    expect(renderNotice('cloud', 'ready').container).toBeEmptyDOMElement()
    expect(renderNotice('on-device', 'missing').container).toBeEmptyDOMElement()
  })

  it('points browsers with no option at all to typing', () => {
    renderNotice('unsupported', 'unsupported')
    expect(screen.getByText(/can’t run dictation/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('downloads the browser’s on-device pack when the model is unavailable, then enables dictation', async () => {
    let installed = false
    const install = vi.fn(async () => { installed = true; return true })
    const available = vi.fn(async () => (installed ? 'available' : 'downloadable'))
    fakeRecognition({ available, install })
    render(<MemoryRouter><Harness /></MemoryRouter>)

    const btn = await screen.findByRole('button', { name: /download on-device speech/i })
    await userEvent.click(btn)

    await waitFor(() => expect(screen.getByTestId('locality')).toHaveTextContent('on-device'))
    expect(install).toHaveBeenCalledWith({ langs: ['en-US'], processLocally: true })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows the error when the browser refuses the download', async () => {
    fakeRecognition({ available: vi.fn(async () => 'downloadable'), install: vi.fn(async () => false) })
    render(<MemoryRouter><Harness /></MemoryRouter>)
    await userEvent.click(await screen.findByRole('button', { name: /download on-device speech/i }))
    expect(await screen.findByText(/did not install the speech pack/)).toBeInTheDocument()
    expect(screen.getByTestId('locality')).toHaveTextContent('on-device-downloadable')
  })

  it('gives up on a browser download that never finishes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      fakeRecognition({ available: vi.fn(async () => 'downloadable'), install: vi.fn(() => new Promise(() => {})) })
      render(<MemoryRouter><Harness /></MemoryRouter>)
      await userEvent.click(await screen.findByRole('button', { name: /download on-device speech/i }))
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 10)
      expect(await screen.findByText(/did not finish/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /download on-device speech/i })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('needs no download when the on-device model is ready', async () => {
    model.value = 'ready'
    fakeRecognition({ available: vi.fn(async () => 'downloadable'), install: vi.fn() })
    render(<MemoryRouter><Harness /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId('locality')).toHaveTextContent('on-device-downloadable'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
