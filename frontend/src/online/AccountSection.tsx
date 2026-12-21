import { useEffect, useState } from 'react'
import { Download, LogOut, Trash2 } from 'lucide-react'
import type { User } from 'firebase/auth'
import { Button } from '../components/ui'
import { useToast } from '../components/overlays'
import { ApiError } from '../lib/errors'
import { exportEverything } from './account'
import { currentUser, leave } from './firebase'

/** Settings: who is signed in, a copy of everything, and leaving for good. */
export default function AccountSection() {
  const toast = useToast()
  const [user, setUser] = useState<User | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void currentUser().then(setUser) }, [])

  const download = async () => {
    setBusy(true)
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await exportEverything(), null, 2)], { type: 'application/json' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: 'neurocv-my-data.json' })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'The download didn’t work. Try again.', 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p className="text-sm">Signed in as <span className="font-medium">{user?.email ?? '…'}</span></p>
      <div className="flex flex-wrap gap-2">
        <Button icon={<LogOut className="size-4" />} onClick={() => void leave()}>Sign out</Button>
        <Button icon={<Download className="size-4" />} busy={busy} onClick={download}>Download my data</Button>
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => window.location.assign('/signin?delete=1')}>Delete my account</Button>
      </div>
      <p className="text-xs text-muted">Signing out also removes unsent drafts from this browser.</p>
    </>
  )
}
