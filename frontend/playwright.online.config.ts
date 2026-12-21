import { defineConfig, devices } from '@playwright/test'

// The online edition with Google sign-in and the database, against Google's local test copies of both
// (hosting/with-emulators.mjs starts them). Nothing here touches a real account.
const PORT = 4177
const channel = process.env.PW_CHANNEL ?? 'msedge'

export default defineConfig({
  testDir: './e2e-online',
  outputDir: 'test-results/online',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Edge'], channel, viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { channel, viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true }, grep: /@mobile/ },
  ],
  webServer: {
    command: `npx vite build --mode online && node ../hosting/serve.mjs dist-online-test ${PORT}`,
    url: `http://127.0.0.1:${PORT}/privacy`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEUROCV_OUT: 'dist-online-test', VITE_FIREBASE_EMULATORS: '1', VITE_FIREBASE_API_KEY: 'test', VITE_FIREBASE_AUTH_DOMAIN: 'demo-neurocv.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-neurocv', VITE_FIREBASE_APP_ID: 'test', VITE_CONTACT_EMAIL: 'help@example.com', VITE_LISTED: '',
    },
  },
})
