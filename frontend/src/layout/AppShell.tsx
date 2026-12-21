import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { BrainCircuit, ChevronUp, History, Home, MessagesSquare, Play, Settings, WifiOff } from 'lucide-react'
import { api } from '../lib/api'
import type { Capabilities } from '../lib/types'
import { Button } from '../components/ui'
import { ONLINE, SERVERLESS } from '../lib/edition'

const NAV = [
  { to: '/', label: 'Home', Icon: Home, end: true },
  { to: '/setup', label: 'Practice', Icon: Play },
  { to: '/history', label: 'History', Icon: History },
  { to: '/coach', label: 'Coach', Icon: MessagesSquare },
  { to: '/settings', label: 'Settings', Icon: Settings },
]

function useBackend() {
  const [caps, setCaps] = useState<Capabilities>()
  const [down, setDown] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    api.capabilities().then((c) => { if (alive) { setCaps(c); setDown(false) } }).catch(() => alive && setDown(true))
    return () => { alive = false }
  }, [tick])
  return { caps, down, retry: () => setTick((t) => t + 1) }
}

function StatusIndicator({ caps }: { caps?: Capabilities }) {
  const [open, setOpen] = useState(false)
  const [usage, setUsage] = useState<Record<string, unknown>>()
  useEffect(() => {
    if (open) api.usage().then(setUsage).catch(() => setUsage(undefined))
  }, [open])
  const local = !caps || caps.processing_mode === 'local'
  const cache = usage?.cache as { hits: number; misses: number; writes: number; hit_ratio: number | null } | undefined
  const cloud = usage?.cloud_requests_estimate as Record<string, { day: number; minute: number }> | undefined
  return (
    <div className="text-xs">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-muted hover:bg-surface-2">
        <span className={`size-2 rounded-full ${local ? 'bg-accent' : 'bg-violet'}`} aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          {caps ? (local ? 'Local · rules engine' : `Local rules + ${caps.processing_mode === 'cloud' ? 'cloud (opt-in)' : 'local model'}`) : 'Connecting…'}
        </span>
        <ChevronUp className={`size-3.5 transition-transform ${open ? '' : 'rotate-180'}`} aria-hidden />
      </button>
      {open && (
        <div className="mt-1 space-y-1 rounded-lg border border-line bg-surface p-2.5 text-muted">
          <p>Feedback source: <span className="text-text">{caps?.active_feedback_source ?? '—'}</span></p>
          <p>Rubric {caps?.rubric_version} · bank {caps?.bank_version}</p>
          {cache && <p>Cache (since start): {cache.hits} hits · {cache.misses} misses{cache.hit_ratio != null ? ` · ${Math.round(cache.hit_ratio * 100)}%` : ''}</p>}
          {cloud && <p>Cloud requests today (local estimate): {Object.values(cloud).reduce((a, b) => a + b.day, 0)}</p>}
          <p className="text-[11px]">Values are measured locally by this app.</p>
        </div>
      )}
    </div>
  )
}

export function AppShell({ children }: { children?: ReactNode }) {
  const { caps, down, retry } = useBackend()
  const loc = useLocation()
  useEffect(() => {
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [loc.pathname])
  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only-focusable fixed left-3 top-3 z-50 rounded-lg bg-surface px-3 py-2 shadow-soft">Skip to content</a>
      <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface/60 px-3 py-4 md:flex">
        <NavLink to="/" className="mb-6 flex items-center gap-2 px-2">
          <BrainCircuit className="size-6 text-accent" aria-hidden />
          <span className="font-display text-xl">NeuroCV</span>
        </NavLink>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {NAV.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => `flex h-10 items-center gap-3 rounded-xl px-3 text-sm ${isActive ? 'bg-accent-soft font-medium text-text' : 'text-muted hover:bg-surface-2 hover:text-text'}`}>
              <Icon className="size-4.5" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-2">
          {!ONLINE && <StatusIndicator caps={caps} />}
          <p className="px-2 text-[11px] text-muted">{ONLINE ? <><a className="underline" href="/privacy">Privacy</a> · <a className="underline" href="/terms">Terms</a></>
            : `Personal local build · data stays ${SERVERLESS ? 'in this browser' : 'on this computer'}`}</p>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {down && (
          <div className="no-print border-b border-danger/30 bg-danger-soft px-4 py-3 text-sm" role="alert">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
              <WifiOff className="size-4" aria-hidden />
              <span className="flex-1">The local NeuroCV service isn’t reachable. Start it with <code>scripts\start.ps1</code>. Nothing you typed is lost.</span>
              <Button size="sm" onClick={retry}>Retry</Button>
            </div>
          </div>
        )}
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-28 pt-6 outline-none md:px-8 md:pb-10 md:pt-8">
          {children ?? <Outlet />}
        </main>
        <nav aria-label="Main" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface/95 backdrop-blur md:hidden">
          {NAV.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] ${isActive ? 'text-accent' : 'text-muted'}`}>
              <Icon className="size-5" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  )
}
