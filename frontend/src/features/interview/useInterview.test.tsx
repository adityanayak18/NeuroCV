import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionView, Turn } from '../../lib/types'

vi.mock('../../lib/api', async (orig) => {
  const real = await orig<typeof import('../../lib/api')>()
  return { ...real, api: { session: vi.fn(), draft: vi.fn(), answer: vi.fn(), skip: vi.fn(), hint: vi.fn(), pause: vi.fn(), resume: vi.fn(), finish: vi.fn() } }
})
const { api, ApiError } = await import('../../lib/api')
const { useInterview } = await import('./useInterview')
const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>

const turn = (p: Partial<Turn> = {}): Turn => ({
  id: 'trn_1', position: 0, kind: 'primary', parent_turn_id: null, question_id: 'q1', prompt: 'Explain caching.', mode: 'technical',
  status: 'asked', answer_text: null, draft_text: null, draft_revision: 0, hints_used: 0, hints: [], hints_available: 2,
  competencies: [], evaluation: null, asked_at: null, answered_at: null, ...p,
})
const session = (turns: Turn[], current: string | null = turns[0]?.id ?? null): SessionView => ({
  id: 'ses_1', title: 'Test', status: 'active', config: {} as SessionView['config'], planned: 3, current_index: 0,
  current_turn_id: current, followups_used: 0, max_followups: 2, all_answered: false, has_report: false,
  rubric_version: 'r1.2', bank_version: 'b', elapsed_ms: 0, created_at: '', updated_at: '', turns,
})

beforeEach(() => Object.values(m).forEach((f) => f.mockReset()))

describe('useInterview', () => {
  it('restores the local draft backup when it is newer than the server draft', async () => {
    localStorage.setItem('neurocv.draft.trn_1', JSON.stringify({ text: 'typed offline', rev: 5 }))
    m.session!.mockResolvedValue(session([turn({ draft_text: 'older', draft_revision: 2 })]))
    const { result } = renderHook(() => useInterview('ses_1'))
    await waitFor(() => expect(result.current.text).toBe('typed offline'))
    expect(result.current.save).toBe('offline')
  })

  it('reuses one idempotency key across retries so an answer is never submitted twice', async () => {
    m.session!.mockResolvedValue(session([turn()]))
    const { result } = renderHook(() => useInterview('ses_1'))
    await waitFor(() => expect(result.current.current?.id).toBe('trn_1'))
    act(() => result.current.setText('My answer'))
    m.answer!.mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'down', 'retry'))
    await act(async () => { await result.current.submit() })
    expect(result.current.actionError?.code).toBe('NETWORK')
    const firstKey = m.answer!.mock.calls[0]![2].idempotency_key
    m.answer!.mockResolvedValueOnce(session([turn({ status: 'answered' }), turn({ id: 'trn_2', position: 1 })], 'trn_2'))
    await act(async () => { await result.current.submit() })
    expect(m.answer!.mock.calls[1]![2].idempotency_key).toBe(firstKey)
    expect(m.answer!.mock.calls[1]![2].text).toBe('My answer')
    expect(localStorage.getItem('neurocv.submit.trn_1')).toBeNull()
    expect(result.current.current?.id).toBe('trn_2')
    expect(result.current.text).toBe('')
  })

  it('reloads the authoritative session when a tab is stale', async () => {
    m.session!.mockResolvedValue(session([turn()]))
    const { result } = renderHook(() => useInterview('ses_1'))
    await waitFor(() => expect(result.current.current).not.toBeNull())
    m.skip!.mockRejectedValueOnce(new ApiError(409, 'STALE_TURN', 'stale', 'reload'))
    await act(async () => { await result.current.skip() })
    expect(m.session).toHaveBeenCalledTimes(2)
  })

  it('autosaves drafts after a pause in typing with increasing revisions', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    m.session!.mockResolvedValue(session([turn()]))
    m.draft!.mockResolvedValue({ saved: true, revision: 2 })
    const { result } = renderHook(() => useInterview('ses_1'))
    await waitFor(() => expect(result.current.current).not.toBeNull())
    act(() => { result.current.setText('a'); result.current.setText('ab') })
    await act(async () => { vi.advanceTimersByTime(800) })
    expect(m.draft).toHaveBeenCalledTimes(1)
    expect(m.draft).toHaveBeenCalledWith('ses_1', 'trn_1', 'ab', 2)
    vi.useRealTimers()
  })
})
