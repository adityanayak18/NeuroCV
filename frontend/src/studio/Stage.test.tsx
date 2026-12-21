import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PrefsProvider } from '../lib/prefs'
import { CHARACTERS } from './characters'
import { Stage } from './Stage'

describe('Stage', () => {
  it('shows the person’s portrait and name when 3D isn’t available', () => {
    render(<PrefsProvider><Stage character={CHARACTERS[1]!} /></PrefsProvider>)
    expect(screen.getByRole('img', { name: /Claire, your practice interviewer/ })).toHaveAttribute('src', '/characters/claire.webp')
    expect(screen.getByText('Claire')).toBeInTheDocument()
  })
  it('shows no person when the orb is chosen', () => {
    render(<PrefsProvider><Stage character={null} /></PrefsProvider>)
    expect(screen.queryByRole('img', { name: /interviewer/ })).toBeNull()
  })
})
