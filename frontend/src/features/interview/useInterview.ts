import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from '../../lib/api'
import { newKey, readStore, removeStore, writeStore } from '../../lib/storage'
import type { SessionView, Turn } from '../../lib/types'

export type SaveState = 'idle' | 'saving' | 'saved' | 'offline'

interface LocalDraft { text: string; rev: number }
const draftKey = (turnId: string) => `neurocv.draft.${turnId}`
const submitKey = (turnId: string) => `neurocv.submit.${turnId}`

/**
 * Client side of the authoritative server session. Keeps the typed answer safe across
 * refreshes (server draft + local backup), reuses one idempotency key per turn so
 * retries can never double-submit, and recovers from stale tabs.
 */
export function useInterview(id: string) {
  const [session, setSession] = useState<SessionView | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [actionError, setActionError] = useState<ApiError | null>(null)
  const [text, setTextState] = useState('')
  const [save, setSave] = useState<SaveState>('idle')
  const [busy, setBusy] = useState<null | 'submit' | 'skip' | 'hint' | 'pause' | 'finish'>(null)
  const rev = useRef(0)
  const timer = useRef<number>(0)
  const turnIdRef = useRef<string | null>(null)

  const current: Turn | null = useMemo(
    () => session?.turns.find((t) => t.id === session.current_turn_id) ?? null, [session])

  const adopt = useCallback((s: SessionView) => {
    setSession(s)
    const t = s.turns.find((x) => x.id === s.current_turn_id) ?? null
    if (t && t.id !== turnIdRef.current) {
      turnIdRef.current = t.id
      const local = readStore<LocalDraft | null>(draftKey(t.id), null)
      const useLocal = local && local.rev > t.draft_revision
      setTextState(useLocal ? local.text : t.draft_text ?? '')
      rev.current = Math.max(t.draft_revision, local?.rev ?? 0)
      setSave(useLocal ? 'offline' : 'idle')
    } else if (!t) {
      turnIdRef.current = null
    }
  }, [])

  const load = useCallback(async () => {
    try {
      setLoadError(null)
      adopt(await api.session(id))
    } catch (e) {
      setLoadError(e as ApiError)
    }
  }, [id, adopt])

  useEffect(() => { void load() }, [load])

  const pushDraft = useCallback(async (turnId: string, value: string, r: number) => {
    setSave('saving')
    try {
      await api.draft(id, turnId, value, r)
      if (turnIdRef.current === turnId) setSave('saved')
    } catch (e) {
      const err = e as ApiError
      if (err.code === 'STALE_TURN') return
      setSave('offline')
    }
  }, [id])

  const setText = useCallback((value: string) => {
    setTextState(value)
    const t = turnIdRef.current
    if (!t) return
    rev.current += 1
    const r = rev.current
    writeStore(draftKey(t), { text: value, rev: r })
    setSave('saving')
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void pushDraft(t, value, r), 700)
  }, [pushDraft])

  useEffect(() => () => clearTimeout(timer.current), [])

  const handleError = useCallback(async (e: unknown) => {
    const err = e as ApiError
    setActionError(err)
    if (err.code === 'STALE_TURN' || err.code === 'SESSION_COMPLETED' || err.code === 'SESSION_PAUSED') await load()
  }, [load])

  const submit = useCallback(async (meta?: { speech_ms?: number | null; spoken_words?: number | null; source: 'typed' | 'speech' | 'mixed'; elapsed_ms?: number }, finalText?: string) => {
    if (!current || busy) return null
    clearTimeout(timer.current)
    setBusy('submit')
    setActionError(null)
    const key = readStore<string | null>(submitKey(current.id), null) ?? newKey('a')
    writeStore(submitKey(current.id), key)
    try {
      const s = await api.answer(id, current.id, {
        text: finalText ?? text, idempotency_key: key, elapsed_ms: meta?.elapsed_ms,
        speech: meta ? { source: meta.source, speech_ms: meta.speech_ms ?? null, spoken_words: meta.spoken_words ?? null } : undefined,
      })
      removeStore(draftKey(current.id))
      removeStore(submitKey(current.id))
      adopt(s)
      return s
    } catch (e) {
      await handleError(e)
      return null
    } finally {
      setBusy(null)
    }
  }, [current, busy, id, text, adopt, handleError])

  const skip = useCallback(async () => {
    if (!current || busy) return
    setBusy('skip')
    setActionError(null)
    const key = readStore<string | null>(submitKey(current.id), null) ?? newKey('k')
    writeStore(submitKey(current.id), key)
    try {
      const s = await api.skip(id, current.id, key)
      removeStore(draftKey(current.id))
      removeStore(submitKey(current.id))
      adopt(s)
    } catch (e) {
      await handleError(e)
    } finally {
      setBusy(null)
    }
  }, [current, busy, id, adopt, handleError])

  const hint = useCallback(async () => {
    if (!current) return
    setBusy('hint')
    try {
      const r = await api.hint(id, current.id)
      setSession((s) => s && { ...s, turns: s.turns.map((t) => (t.id === current.id ? { ...t, hints: r.hints, hints_used: r.hints.length } : t)) })
    } catch (e) {
      await handleError(e)
    } finally {
      setBusy(null)
    }
  }, [current, id, handleError])

  const pause = useCallback(async (on: boolean) => {
    setBusy('pause')
    try {
      adopt(on ? await api.pause(id) : await api.resume(id))
    } catch (e) {
      await handleError(e)
    } finally {
      setBusy(null)
    }
  }, [id, adopt, handleError])

  const finish = useCallback(async () => {
    setBusy('finish')
    setActionError(null)
    const key = readStore<string | null>(`neurocv.finish.${id}`, null) ?? newKey('f')
    writeStore(`neurocv.finish.${id}`, key)
    try {
      await api.finish(id, key)
      removeStore(`neurocv.finish.${id}`)
      return true
    } catch (e) {
      await handleError(e)
      return false
    } finally {
      setBusy(null)
    }
  }, [id, handleError])

  return { session, current, text, setText, save, busy, loadError, actionError, setActionError, reload: load, submit, skip, hint, pause, finish }
}
