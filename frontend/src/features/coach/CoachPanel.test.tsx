import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', async (orig) => {
  const real = await orig<typeof import('../../lib/api')>()
  return { ...real, api: { createThread: vi.fn(), sendCoach: vi.fn(), thread: vi.fn() } }
})
const { api, ApiError } = await import('../../lib/api')
const { CoachPanel } = await import('./CoachPanel')
const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>

const msg = (id: string, role: 'user' | 'coach', content: string) => ({ id, role, content, source: 'local', created_at: '', citations: [], actions: [] })

beforeEach(() => Object.values(m).forEach((f) => f.mockReset()))

describe('CoachPanel', () => {
  it('creates the thread only when the first message is sent, then shows the grounded reply', async () => {
    const onCreated = vi.fn()
    m.createThread!.mockResolvedValue({ id: 'thr_1', title: 'Coaching', session_ids: ['ses_1'] })
    m.sendCoach!.mockResolvedValue({ user: msg('u1', 'user', 'How do I improve?'), coach: msg('c1', 'coach', 'Here is **what** your sessions show') })
    render(<MemoryRouter><CoachPanel sessionId="ses_1" onThreadCreated={onCreated} /></MemoryRouter>)
    expect(m.createThread).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Message the coach'), 'How do I improve?')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(await screen.findByText('what')).toBeInTheDocument()
    expect(m.createThread).toHaveBeenCalledWith(['ses_1'], 'Coaching')
    expect(onCreated).toHaveBeenCalledWith('thr_1')
  })

  it('retries a failed send with the same idempotency key', async () => {
    m.createThread!.mockResolvedValue({ id: 'thr_1', title: 'Coaching', session_ids: [] })
    m.sendCoach!.mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'Service unreachable', 'Retry.'))
    render(<MemoryRouter><CoachPanel /></MemoryRouter>)
    await userEvent.click(screen.getByRole('button', { name: /study plan/i }))
    expect(await screen.findByText('Service unreachable')).toBeInTheDocument()
    m.sendCoach!.mockResolvedValueOnce({ user: msg('u1', 'user', '[study plan]'), coach: msg('c1', 'coach', 'Plan ready') })
    await userEvent.click(screen.getByRole('button', { name: /study plan/i }))
    await waitFor(() => expect(screen.getByText('Plan ready')).toBeInTheDocument())
    const [k1, k2] = m.sendCoach!.mock.calls.map((c) => c[1].idempotency_key)
    expect(k1).toBe(k2)
    expect(m.createThread).toHaveBeenCalledTimes(1)
  })
})
