import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { SERVERLESS } from './lib/edition'
import { installNetworkGuard } from './lib/networkGuard'

// Refuse any browser request to another origin (see networkGuard.ts). Online, only the account services are allowed.
installNetworkGuard(undefined, undefined, __ACCOUNT_ORIGINS__)

// After an update online, an open tab may ask for a file that no longer exists: load the new version once.
if (SERVERLESS) {
  window.addEventListener('vite:preloadError', (e) => {
    if (Date.now() - Number(sessionStorage.getItem('neurocv.reloaded') ?? 0) < 60_000) return
    sessionStorage.setItem('neurocv.reloaded', String(Date.now()))
    e.preventDefault()
    window.location.reload()
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
