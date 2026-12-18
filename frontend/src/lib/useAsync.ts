import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from './api'

export interface AsyncState<T> {
  data: T | undefined
  error: ApiError | undefined
  loading: boolean
  reload: () => void
  setData: (d: T) => void
}

/** Load data once per dependency change; ignores stale responses. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<ApiError>()
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const seq = useRef(0)
  const fnRef = useRef(fn)
  fnRef.current = fn

  useEffect(() => {
    const my = ++seq.current
    setLoading(true)
    setError(undefined)
    fnRef.current()
      .then((d) => { if (my === seq.current) setData(d) })
      .catch((e: unknown) => {
        if (my !== seq.current) return
        setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', String(e), 'Reload the page.'))
      })
      .finally(() => { if (my === seq.current) setLoading(false) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload, setData }
}
