import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Button, Spinner } from '../components/ui'
import type { ApiError } from '../lib/errors'
import { hasConsent } from './account'
import { currentUser, leave, onSignedOut } from './firebase'

const toSignIn = () => window.location.replace('/signin') // a full page load: that page has its own security headers

/** Shows the app only to someone who is signed in and has agreed to the current terms. */
export default function RequireAccount({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setError(null)
    void (async () => {
      try {
        if (!(await currentUser()) || !(await hasConsent())) toSignIn()
        else if (alive) setReady(true)
      } catch (e) {
        if (alive) setError(e as ApiError)
      }
    })()
    return () => { alive = false }
  }, [tick])
  useEffect(() => (ready ? onSignedOut(toSignIn) : undefined), [ready])

  if (ready) return children
  return (
    <main className="mx-auto grid min-h-dvh max-w-lg place-items-center px-4">
      {error ? (
        <Alert tone="error" title={error.message} action={<div className="flex gap-2"><Button size="sm" onClick={() => setTick((t) => t + 1)}>Try again</Button>
          <Button size="sm" variant="ghost" onClick={() => void leave()}>Sign out</Button></div>}>{error.recovery}</Alert>
      ) : <Spinner label="Opening your account" />}
    </main>
  )
}
