import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, RouterProvider, Link } from 'react-router-dom'
import { AppShell } from './layout/AppShell'
import { PrefsProvider } from './lib/prefs'
import { ToastProvider } from './components/overlays'
import { EmptyState, Spinner } from './components/ui'
import HomePage from './features/home/HomePage'

const SetupPage = lazy(() => import('./features/setup/SetupPage'))
const InterviewPage = lazy(() => import('./features/interview/InterviewPage'))
const ReviewPage = lazy(() => import('./features/review/ReviewPage'))
const HistoryPage = lazy(() => import('./features/history/HistoryPage'))
const ComparePage = lazy(() => import('./features/history/ComparePage'))
const CoachPage = lazy(() => import('./features/coach/CoachPage'))
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'))

const wrap = (el: React.ReactNode) => <Suspense fallback={<div className="p-8"><Spinner /></div>}>{el}</Suspense>

/** Only for people who are signed in, in the online edition. The other editions have no accounts. */
// (The build mode is compared here, not imported, so the other editions don't even contain these pages.)
const RequireAccount = import.meta.env.MODE === 'online' ? lazy(() => import('./online/RequireAccount')) : ({ children }: { children: ReactNode }) => children
const onlinePages = () => {
  const SignInPage = lazy(() => import('./online/SignInPage'))
  const PrivacyPage = lazy(() => import('./online/LegalPages').then((m) => ({ default: m.PrivacyPage })))
  const TermsPage = lazy(() => import('./online/LegalPages').then((m) => ({ default: m.TermsPage })))
  return [
    { path: '/signin', element: wrap(<SignInPage />) },
    { path: '/privacy', element: wrap(<PrivacyPage />) },
    { path: '/terms', element: wrap(<TermsPage />) },
  ]
}

const NotFound = () => (
  <EmptyState title="Page not found" action={<Link className="text-accent underline" to="/">Go home</Link>}>
    This address doesn’t match any NeuroCV page.
  </EmptyState>
)

export const routes = [
  ...(import.meta.env.MODE === 'online' ? onlinePages() : []),
  { path: '/interview/:id', element: wrap(<RequireAccount><InterviewPage /></RequireAccount>) },
  {
    path: '/',
    element: wrap(<RequireAccount><AppShell /></RequireAccount>),
    children: [
      { index: true, element: <HomePage /> },
      { path: 'setup', element: wrap(<SetupPage />) },
      { path: 'review/:id', element: wrap(<ReviewPage />) },
      { path: 'history', element: wrap(<HistoryPage />) },
      { path: 'compare', element: wrap(<ComparePage />) },
      { path: 'coach', element: wrap(<CoachPage />) },
      { path: 'settings', element: wrap(<SettingsPage />) },
      { path: '*', element: <NotFound /> },
    ],
  },
]

const router = createBrowserRouter(routes)

export default function App() {
  return (
    <PrefsProvider>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </PrefsProvider>
  )
}
