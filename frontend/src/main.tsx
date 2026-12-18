import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { installNetworkGuard } from './lib/networkGuard'

// Local-only: refuse any browser request to another origin (see networkGuard.ts).
installNetworkGuard()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
