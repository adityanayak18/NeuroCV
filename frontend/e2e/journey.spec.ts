import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const ANSWER =
  'A hash map stores key-value pairs in an array of buckets. It hashes the key to choose a bucket, so lookups are ' +
  'O(1) on average because we jump straight to the right slot. Collisions are handled with chaining or open addressing. ' +
  'Performance depends on the hash function and the load factor: when the table gets too full it resizes and rehashes, ' +
  'which is an O(n) trade-off, and in the worst case with many collisions lookups degrade to O(n).'

test.beforeEach(async ({ request }) => {
  // Each run starts from an empty throwaway database (see playwright.config.ts).
  const r = await request.delete('/api/v1/data')
  expect(r.ok()).toBeTruthy()
})

async function noHorizontalOverflow(page: Page) {
  const [inner, scroll] = await page.evaluate(() => [window.innerWidth, document.documentElement.scrollWidth])
  expect(scroll, `page ${page.url()} overflows horizontally`).toBeLessThanOrEqual(inner)
}

test('setup → answer → refresh → finish → report → export → delete', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'desktop', 'full journey runs once, on desktop')

  // Setup: quick start from the home screen.
  await page.goto('/')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  await expect(page).toHaveURL(/\/interview\/ses_/)
  const sessionId = page.url().split('/').pop()!
  await expect(page.getByText('Question 1', { exact: true })).toBeVisible()

  // Answer, then refresh before submitting: the draft must survive.
  const box = page.getByLabel('Your answer (editable)')
  await box.fill(ANSWER)
  await expect(page.getByText('Draft saved')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Your answer (editable)')).toHaveValue(ANSWER)

  const saved = page.waitForResponse((r) => r.url().includes('/answer') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Submit' }).click()
  expect((await saved).status()).toBe(200)
  // Next is either question 2 or an adaptive follow-up, depending on the (seeded, random) question and answer.
  await expect(page.getByText(/^(Question 2|Follow-up)$/).first()).toBeVisible()
  await expect(page.getByLabel('Your answer (editable)')).toHaveValue('')

  // Skip the rest (including any follow-up) until the end panel appears.
  const finish = page.getByRole('button', { name: 'Finish and see review' })
  for (let i = 0; i < 6 && !(await finish.isVisible()); i++) {
    await page.getByRole('button', { name: 'Skip', exact: true }).click()
    await page.waitForResponse((r) => r.url().includes('/skip') && r.ok())
  }
  await finish.click()

  // Report.
  await expect(page).toHaveURL(new RegExp(`/review/${sessionId}`))
  await expect(page.getByText('Highest-priority next action')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Question-level review' })).toBeVisible()
  await expect(page.locator('details#Q1')).toContainText('array of buckets')

  // Exports: Markdown and JSON are real downloads of the saved report.
  const [md] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Markdown' }).click()])
  expect(md.suggestedFilename()).toBe(`neurocv-${sessionId}.md`)
  const mdText = await readFile((await md.path())!, 'utf8')
  expect(mdText).toContain('hash map')
  expect(mdText).toMatch(/practice estimate/i)

  const [js] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'JSON' }).click()])
  const exported = JSON.parse(await readFile((await js.path())!, 'utf8'))
  expect(exported.format).toBe('neurocv-report')
  expect(exported.report.session.id).toBe(sessionId)
  expect(exported.report.questions[0].answer).toBe(ANSWER)

  // Delete with confirmation; the session is gone from the UI and the API.
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page).toHaveURL(/\/history$/)
  await expect(page.getByText('No interviews yet')).toBeVisible()
  expect((await request.get(`/api/v1/sessions/${sessionId}`)).status()).toBe(404)
  expect((await request.get(`/api/v1/sessions/${sessionId}/export.json`)).status()).toBe(404)
})

test('core screens fit the viewport without horizontal scrolling', async ({ page }) => {
  for (const path of ['/', '/setup', '/history', '/coach', '/settings']) {
    await page.goto(path)
    await expect(page.locator('main')).toBeVisible()
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true }))
    await noHorizontalOverflow(page)
  }
})

test('the app works when the backend reports an error, without losing typed text', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  await expect(page).toHaveURL(/\/interview\/ses_/)
  await page.getByLabel('Your answer (editable)').fill('My answer that must not be lost.')
  await page.route('**/answer', (route) => route.abort('connectionrefused'))
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText('The local NeuroCV service is not reachable.')).toBeVisible()
  await expect(page.getByLabel('Your answer (editable)')).toHaveValue('My answer that must not be lost.')
  await page.unroute('**/answer')
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText(/^(Question 2|Follow-up)$/).first()).toBeVisible()
})
