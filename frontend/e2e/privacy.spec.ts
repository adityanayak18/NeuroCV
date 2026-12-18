import { expect, test } from '@playwright/test'

// A synthetic camera (Chromium's fake device: a moving test pattern, no face) exercises the real pipeline:
// getUserMedia → worker → local MediaPipe WASM + model → per-frame ratios. Nothing may leave 127.0.0.1.
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['camera', 'microphone'],
})

test('camera check runs fully on-device and makes no off-device requests', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'runs once')
  const offDevice: string[] = []
  const watch = (url: string) => {
    const u = new URL(url)
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !['blob:', 'data:'].includes(u.protocol)) offDevice.push(url)
  }
  context.on('request', (r) => watch(r.url()))
  page.on('worker', (w) => watch(w.url()))
  const blockedLogs: string[] = []
  page.on('console', (m) => { if (m.text().includes('[NeuroCV] Blocked an off-device request')) blockedLogs.push(m.text()) })

  await page.goto('/setup')
  await page.getByText('Device check (optional)').click()
  await page.getByRole('button', { name: 'Check camera' }).click()

  // The fake stream has no face: the pipeline must run and say so, rather than error out.
  await expect(page.getByText('No face')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/model is missing|could not start|not available/i)).toHaveCount(0)

  // Rather than wait for MediaPipe's 60 s usage-log flush, stop the camera: close() flushes the logger at once.
  await page.getByRole('button', { name: 'Stop camera' }).click()
  await page.waitForTimeout(1500)

  expect(offDevice, 'requests that left the device').toEqual([])
  // MediaPipe tried to send its usage log on close(); the guard stopped it before it reached the network.
  if (process.env.NEUROCV_DEBUG_PRIVACY) console.log('blocked:', blockedLogs)
  for (const line of blockedLogs) expect(line).toContain('odml.pa.googleapis.com')
})
