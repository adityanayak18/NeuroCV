import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// The journey runs against the real backend serving the production build (frontend/dist),
// using a throwaway data directory so it never touches your own interviews.
const PORT = 8765
const dataDir = resolve(process.env.NEUROCV_E2E_DATA ?? '.e2e-data')
const python = resolve('../backend/.venv/Scripts/python.exe')

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Uses the installed Microsoft Edge so no browser download is needed.
    channel: process.env.PW_CHANNEL ?? 'msedge',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Edge'], channel: process.env.PW_CHANNEL ?? 'msedge', viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { channel: process.env.PW_CHANNEL ?? 'msedge', viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    command: `"${python}" -m neurocv`,
    cwd: resolve('../backend'),
    url: `http://127.0.0.1:${PORT}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NEUROCV_PORT: String(PORT),
      NEUROCV_DATA_DIR: dataDir,
      NEUROCV_ALLOWED_ORIGINS: `["http://127.0.0.1:${PORT}"]`,
      NEUROCV_ALLOWED_HOSTS: '["127.0.0.1","localhost"]',
    },
  },
})
