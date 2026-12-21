import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { loadPrefs, PrefsProvider, usePrefs } from './prefs'

const wrapper = ({ children }: { children: ReactNode }) => <PrefsProvider>{children}</PrefsProvider>

describe('preferences', () => {
  it('defaults to strict local mode and blocks cloud speech while it is on', () => {
    const { result } = renderHook(() => usePrefs(), { wrapper })
    expect(result.current.prefs.strictLocal).toBe(true)
    act(() => result.current.set({ cloudSpeechOptIn: true }))
    expect(result.current.prefs.cloudSpeechOptIn).toBe(false)
    act(() => result.current.set({ strictLocal: false, cloudSpeechOptIn: true }))
    expect(result.current.prefs.cloudSpeechOptIn).toBe(true)
    act(() => result.current.set({ strictLocal: true }))
    expect(result.current.prefs.cloudSpeechOptIn).toBe(false)
  })

  it('persists and applies theme and contrast to the document', () => {
    const { result } = renderHook(() => usePrefs(), { wrapper })
    act(() => result.current.set({ theme: 'dark', contrast: 'high' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.contrast).toBe('high')
    expect(JSON.parse(localStorage.getItem('neurocv.prefs')!)).toMatchObject({ theme: 'dark' })
  })

  it('turns the voice on once for people whose settings predate the interviewer, then respects their choice', () => {
    localStorage.setItem('neurocv.prefs', JSON.stringify({ theme: 'dark', voiceOutput: false }))
    expect(loadPrefs()).toMatchObject({ theme: 'dark', voiceOutput: true, interviewer: 'random' })
    localStorage.setItem('neurocv.prefs', JSON.stringify({ voiceOutput: false, interviewer: 'maya' }))
    expect(loadPrefs()).toMatchObject({ voiceOutput: false, interviewer: 'maya' })
  })
})
