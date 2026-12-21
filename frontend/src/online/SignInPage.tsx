import { useEffect, useState, type ReactNode } from 'react'
import { BrainCircuit, ShieldCheck, Trash2 } from 'lucide-react'
import { browserPopupRedirectResolver, deleteUser, GoogleAuthProvider, reauthenticateWithPopup, signInWithPopup, signOut } from 'firebase/auth'
import { FirebaseError } from 'firebase/app'
import { Alert, Button, Card, Spinner } from '../components/ui'
import { ApiError } from '../lib/errors'
import { clearPrivateStore, readStore, writeStore } from '../lib/storage'
import { eraseEverything, giveConsent, hasConsent } from './account'
import { getAuth } from './firebase'

// This page is always opened by itself (never by in-app navigation), because only it may load Google's scripts.
const auth = getAuth(browserPopupRedirectResolver)
const google = new GoogleAuthProvider()
google.setCustomParameters({ prompt: 'select_account' })

const DELETING = new URLSearchParams(window.location.search).has('delete')

function message(e: unknown): string | null {
  if (e instanceof ApiError) return `${e.message} ${e.recovery}`
  if (e instanceof FirebaseError) {
    if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return null
    if (e.code === 'auth/popup-blocked') return 'Your browser blocked the Google window. Allow pop-ups for this site, then try again.'
    if (e.code === 'auth/user-mismatch') return 'That is a different Google account. Choose the one you’re signed in with here.'
    if (e.code === 'auth/network-request-failed') return 'Google can’t be reached. Check your internet connection, then try again.'
  }
  return 'Sign-in didn’t work. Please try again.'
}

function Page({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-5 px-4 py-10">
      <p className="flex items-center gap-2 font-display text-2xl"><BrainCircuit className="size-7 text-accent" aria-hidden />NeuroCV</p>
      {children}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"><a className="underline" href="/privacy">Privacy policy</a><a className="underline" href="/terms">Terms</a></p>
    </main>
  )
}

function DeleteAccount() {
  const [state, setState] = useState<'ask' | 'busy' | 'done'>('ask')
  const [error, setError] = useState<string | null>(null)
  const run = async () => {
    setError(null)
    setState('busy')
    try {
      await auth.authStateReady()
      if (!auth.currentUser) { window.location.replace('/signin'); return }
      await reauthenticateWithPopup(auth.currentUser, google)
      await eraseEverything()
      await deleteUser(auth.currentUser)
      clearPrivateStore()
      setState('done')
    } catch (e) {
      setError(message(e))
      setState('ask')
    }
  }
  if (state === 'done') {
    return <Page><Card><h1 className="font-display text-2xl">Your account is deleted</h1>
      <p className="mt-2 text-sm text-muted">Your interviews, reports, coach conversations, resume facts and sign-in are gone. Files you exported stay with you.</p></Card></Page>
  }
  return (
    <Page>
      <Card>
        <h1 className="font-display text-2xl">Delete your account</h1>
        <p className="mt-2 text-sm">This permanently deletes every interview, report, coach conversation and resume fact, and your NeuroCV sign-in. It cannot be undone.</p>
        <p className="mt-2 text-sm text-muted">Google asks you to choose your account once more, so nobody else can do this for you.</p>
        {error && <div className="mt-3"><Alert tone="error" title="Not deleted">{error}</Alert></div>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="danger" busy={state === 'busy'} icon={<Trash2 className="size-4" />} onClick={run}>Confirm with Google and delete</Button>
          <Button onClick={() => window.location.assign('/settings')}>Keep my account</Button>
        </div>
      </Card>
    </Page>
  )
}

function SignIn() {
  const [checking, setChecking] = useState(true)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null)

  useEffect(() => {
    void auth.authStateReady().then(async () => {
      if (auth.currentUser && await hasConsent().catch(() => false)) window.location.replace('/')
      else setChecking(false)
    })
  }, [])

  const start = async () => {
    setProblem(null)
    setBusy(true)
    try {
      const { user } = await signInWithPopup(auth, google)
      if (readStore('neurocv.account', user.uid) !== user.uid) clearPrivateStore() // drafts of whoever was here before
      writeStore('neurocv.account', user.uid)
      try {
        await giveConsent()
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'NO_ACCESS')) throw e
        // Not on the list: keep nothing, not even the address.
        await deleteUser(user).catch(() => signOut(auth))
        setProblem({ title: 'NeuroCV is in a private test', text: 'This Google account isn’t on the list yet. Nothing about you was saved.' })
        return
      }
      window.location.assign('/')
    } catch (e) {
      const text = message(e)
      if (text) setProblem({ title: 'Couldn’t sign in', text })
    } finally {
      setBusy(false)
    }
  }

  if (checking) return <Page><Spinner label="Checking your sign-in" /></Page>
  return (
    <Page>
      <Card>
        <h1 className="font-display text-3xl">Practise interviews, face to face</h1>
        <p className="mt-2 text-muted">A lifelike 3D interviewer asks you real interview questions out loud. You answer by typing or speaking, and get a clear review after.</p>
        <section className="mt-5 rounded-xl border border-line p-4 text-sm" aria-labelledby="what">
          <h2 id="what" className="flex items-center gap-2 font-medium"><ShieldCheck className="size-4 text-accent" aria-hidden />What is saved</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li>Your name, email address and picture link from Google, to sign you in.</li>
            <li>Your answers, scores and coach messages, to show your progress.</li>
            <li>Skills, projects and job requirements, only if you add and confirm them.</li>
          </ul>
          <p className="mt-2 text-muted"><strong className="font-medium text-text">Never uploaded to NeuroCV:</strong> your voice, camera pictures and resume files. They are handled in your browser.</p>
          <p className="mt-2 text-muted">Google Firebase signs you in and stores your interviews in India (Mumbai). You can download or delete everything at any time in Settings.</p>
        </section>
        <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I am 18 or older. I agree to this use of my data, the <a className="underline" href="/privacy" target="_blank" rel="noreferrer">privacy policy</a> and the <a className="underline" href="/terms" target="_blank" rel="noreferrer">terms</a>.</span>
        </label>
        {problem && <div className="mt-4"><Alert tone="error" title={problem.title}>{problem.text}</Alert></div>}
        <Button variant="primary" size="lg" className="mt-4 w-full" disabled={!agreed} busy={busy} onClick={start}>Continue with Google</Button>
      </Card>
    </Page>
  )
}

export default function SignInPage() {
  return DELETING ? <DeleteAccount /> : <SignIn />
}
