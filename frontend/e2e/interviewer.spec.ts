import { expect, test } from '@playwright/test'

test.beforeEach(async ({ request }) => { await request.delete('/api/v1/data') })

test('a person interviews you face to face, out loud, and stays the same after a refresh', async ({ page, request }) => {
  const voice = (await (await request.get('/api/v1/voice')).json()) as { available: boolean }
  const outside: string[] = []
  page.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1:|blob:|data:)/.test(r.url())) outside.push(r.url()) })
  const spoken: string[] = []
  page.on('request', (r) => { if (r.url().endsWith('/voice/speech')) spoken.push((r.postDataJSON() as { text: string }).text) })

  await page.goto('/')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  const call = page.locator('.call-window')
  await expect(call).toBeVisible()
  const who = await call.getAttribute('data-interviewer')
  const question = (await page.getByRole('heading', { level: 1 }).textContent())!
  await expect(page.getByRole('img', { name: /your practice interviewer/ })).toHaveJSProperty('complete', true)
  if (voice.available) {
    await expect(call).toContainText('Asking')
    await expect.poll(() => spoken.length, { timeout: 30_000 }).toBeGreaterThan(1)
    expect(spoken[0]).toMatch(/^Hi, I'm /)
    expect(question).toContain(spoken[1]!.slice(0, 20))
  }
  await page.getByRole('button', { name: 'Voice' }).click() // off: silence at once
  await expect(call).not.toContainText('Asking')

  await page.reload()
  await expect(page.locator('.call-window')).toHaveAttribute('data-interviewer', who!)
  expect(outside).toEqual([])
})

test('you can pick your interviewer, or none', async ({ page }) => {
  await page.goto('/setup')
  const group = page.getByRole('radiogroup', { name: 'Who interviews you' })
  await group.getByText('Martin', { exact: true }).click()
  await expect(group.getByRole('radio', { name: /Martin/ })).toBeChecked()
  await page.getByRole('button', { name: /^Start/ }).last().click()
  await expect(page.locator('.call-window')).toHaveAttribute('data-interviewer', 'martin')

  await page.goto('/settings')
  await page.getByRole('radiogroup', { name: 'Who interviews you' }).getByText('No person').click()
  await page.goBack()
  await expect(page.getByLabel('Your answer (editable)')).toBeVisible()
  await expect(page.locator('.call-window')).toHaveCount(0)
})
