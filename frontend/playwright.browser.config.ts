import { defineConfig, devices } from '@playwright/test'

// The version that needs no server (`npm run build:browser`), served as plain files. Python is not running here.
const PORT = 4174
const channel = process.env.PW_CHANNEL ?? 'msedge'

export default defineConfig({
  testDir: './e2e-browser',
  outputDir: 'test-results/browser',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 2,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel, trace: 'retain-on-failure', permissions: ['microphone', 'camera'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Edge'], channel, viewport: { width: 1440, height: 900 } } }],
  // Served the way Cloudflare Pages does it, with the same security headers.
  webServer: { command: 'npm run preview:browser', url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: false, timeout: 60_000 },
})
