import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DictationNotice, dictationAllowed, useSpeechLocality } from './DictationNotice'
import type { RecognitionLocality } from '../../adapters/speech'

const strict = { strictLocal: true, cloudSpeechOptIn: false }
const optedIn = { strictLocal: false, cloudSpeechOptIn: true }

type FakeSR = { available?: ReturnType<typeof vi.fn>; install?: ReturnType<typeof vi.fn> }
function fakeRecognition(statics: FakeSR) {
  const C = Object.assign(function SpeechRecognition() {}, statics)
  ;(window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = C
}
afterEach(() => { delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition })

function Harness() {
  const s = useSpeechLocality()
  return (
    <>
      <p data-testid="locality">{s.locality ?? 'checking'}</p>
      <DictationNotice locality={s.locality} prefs={strict} installing={s.installing} installError={s.installError} onInstall={() => void s.install()} />
    </>
  )
}

const renderNotice = (locality: RecognitionLocality, prefs = strict) =>
  render(<MemoryRouter><DictationNotice locality={locality} prefs={prefs} installing={false} installError="" onInstall={() => {}} /></MemoryRouter>)

describe('dictationAllowed', () => {
  it('allows on-device recognition without any opt-in', () => {
    expect(dictationAllowed('on-device', strict)).toBe(true)
  })
  it('allows cloud recognition only with strict mode off and explicit opt-in', () => {
    expect(dictationAllowed('cloud', strict)).toBe(false)
    expect(dictationAllowed('cloud', { strictLocal: false, cloudSpeechOptIn: false })).toBe(false)
    expect(dictationAllowed('cloud', optedIn)).toBe(true)
    expect(dictationAllowed('on-device-downloadable', strict)).toBe(false)
    expect(dictationAllowed('on-device-downloadable', optedIn)).toBe(true)
    expect(dictationAllowed('unsupported', optedIn)).toBe(false)
    expect(dictationAllowed(null, optedIn)).toBe(false)
  })
})

describe('DictationNotice', () => {
  it('explains the cloud block and links to privacy settings', () => {
    renderNotice('cloud')
    expect(screen.getByText(/stays off while strict local mode is on/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open privacy settings/i })).toHaveAttribute('href', '/settings#s-privacy')
  })

  it('asks for the cloud opt-in when strict mode is already off', () => {
    renderNotice('cloud', { strictLocal: false, cloudSpeechOptIn: false })
    expect(screen.getByText(/until you allow cloud speech recognition/)).toBeInTheDocument()
  })

  it('renders nothing when dictation is allowed', () => {
    const { container } = renderNotice('on-device')
    expect(container).toBeEmptyDOMElement()
  })

  it('points unsupported browsers to typing', () => {
    renderNotice('unsupported')
    expect(screen.getByText(/no speech recognition/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('downloads the on-device pack and then enables dictation', async () => {
    let installed = false
    const install = vi.fn(async () => { installed = true; return true })
    const available = vi.fn(async () => (installed ? 'available' : 'downloadable'))
    fakeRecognition({ available, install })
    render(<MemoryRouter><Harness /></MemoryRouter>)

    const btn = await screen.findByRole('button', { name: /download on-device speech/i })
    expect(screen.getByText(/never leaves the device/)).toBeInTheDocument()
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

  it('falls back to the settings link when the browser cannot download a pack', async () => {
    fakeRecognition({ available: vi.fn(async () => 'downloadable') })
    render(<MemoryRouter><Harness /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: /open privacy settings/i })).toBeInTheDocument()
  })
})
