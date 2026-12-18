import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// Exploratory walk-through for manual QA (not part of the regular suite): QA_BASE=http://127.0.0.1:8766 npx playwright test e2e/qa-walkthrough.spec.ts
const BASE = process.env.QA_BASE
const OUT = process.env.QA_OUT ?? 'test-results/qa'
test.skip(!BASE, 'set QA_BASE to run the walk-through')
test.use({ baseURL: BASE, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }, permissions: ['camera', 'microphone'] })
test.setTimeout(240_000)

const problems: string[] = []
function watch(page: Page, project: string) {
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${project}] console ${m.type()}: ${m.text().slice(0, 200)} @ ${page.url()}`) })
  page.on('pageerror', (e) => problems.push(`[${project}] page error: ${e.message} @ ${page.url()}`))
  page.on('response', (r) => { if (r.status() >= 500 || (r.status() >= 400 && !r.url().includes('/models/'))) problems.push(`[${project}] HTTP ${r.status()} ${r.request().method()} ${r.url()}`) })
}
async function snap(page: Page, project: string, name: string) {
  mkdirSync(OUT, { recursive: true })
  const [w, sw] = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])
  if (sw > w) problems.push(`[${project}] horizontal overflow ${sw}>${w} on ${name}`)
  const empty = await page.evaluate(() => [...document.querySelectorAll('button, a')].filter((e) => {
    const r = (e as HTMLElement).getBoundingClientRect()
    const labelled = e instanceof HTMLButtonElement && [...e.labels].some((l) => (l.textContent ?? '').trim())
    return r.width > 0 && !labelled && !(e.textContent ?? '').trim() && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.getAttribute('title')
  }).length)
  if (empty) problems.push(`[${project}] ${empty} unlabeled button/link(s) on ${name}`)
  await page.screenshot({ path: `${OUT}/${project}-${name}.png`, fullPage: true })
}

test('walk every screen', async ({ page }, info) => {
  const p = info.project.name
  watch(page, p)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await snap(page, p, '01-home')

  // Setup with a pasted resume
  await page.goto('/setup')
  await snap(page, p, '02-setup')
  for (const role of ['AI / ML', 'Data Science', 'Product', 'Behavioral / HR', 'Custom role', 'Software Engineering']) {
    await page.getByText(role, { exact: true }).first().click()
  }
  const docs = page.getByText(/resume|job description/i).first()
  if (await docs.isVisible()) await docs.click()
  await snap(page, p, '03-setup-options')

  // Interview: hint, pause/resume, answer, follow-up, skip, finish
  await page.goto('/')
  await page.getByRole('button', { name: /New interview|Start interview/ }).first().click()
  if (page.url().includes('/setup')) await page.getByRole('button', { name: /^Start/ }).last().click()
  await expect(page).toHaveURL(/\/interview\//, { timeout: 15_000 })
  await page.waitForTimeout(1500)
  await snap(page, p, '04-interview')
  const hint = page.getByRole('button', { name: /^Hint/ })
  if (await hint.isVisible()) { await hint.click(); await page.waitForTimeout(500) }
  const pause = page.getByRole('button', { name: /Pause/ })
  if (await pause.isVisible()) {
    await pause.click()
    await page.waitForTimeout(500)
    await snap(page, p, '05-paused')
    await page.getByRole('button', { name: /Resume/ }).first().click()
  }
  await page.getByRole('button', { name: /Dictate/ }).first().click()
  await page.waitForTimeout(800)
  await snap(page, p, '06-dictate')
  await page.getByRole('button', { name: /Stop dictation/ }).click().catch(() => undefined)
  await page.getByLabel('Your answer (editable)').fill('I would clarify the requirements first, because the right approach depends on scale. For example a hash map gives O(1) lookups but uses more memory, so it is a trade-off.')
  await page.getByRole('button', { name: 'Submit' }).click()
  await page.waitForTimeout(1500)
  await snap(page, p, '07-after-answer')
  await page.getByRole('button', { name: 'Skip' }).click()
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: /End|Finish/ }).first().click()
  const confirm = page.getByRole('button', { name: /End and review/ })
  if (await confirm.isVisible()) await confirm.click()
  await expect(page).toHaveURL(/\/review\//, { timeout: 20_000 })
  await page.waitForTimeout(1500)
  await snap(page, p, '08-review')
  const details = page.locator('details').first()
  if (await details.isVisible()) { await details.locator('summary').first().click(); await page.waitForTimeout(300) }
  await snap(page, p, '09-review-details')
  const coachBtn = page.getByRole('button', { name: /coach/i }).first()
  if (await coachBtn.isVisible()) { await coachBtn.click(); await page.waitForTimeout(800); await snap(page, p, '10-coach-drawer'); await page.keyboard.press('Escape') }

  await page.goto('/history')
  await page.waitForTimeout(1000)
  await snap(page, p, '11-history')
  const search = page.getByRole('searchbox').or(page.getByPlaceholder(/search/i)).first()
  if (await search.isVisible()) { await search.fill('Product'); await page.waitForTimeout(600); await snap(page, p, '12-history-search'); await search.fill('') }
  await page.goto('/compare')
  await page.waitForTimeout(800)
  await snap(page, p, '13-compare')

  await page.goto('/coach')
  await page.waitForTimeout(800)
  await snap(page, p, '14-coach')

  await page.goto('/settings')
  await page.waitForTimeout(1000)
  await snap(page, p, '15-settings')

  await page.goto('/this-page-does-not-exist')
  await page.waitForTimeout(500)
  await snap(page, p, '16-not-found')
  await page.goto('/review/ses_doesnotexist')
  await page.waitForTimeout(800)
  await snap(page, p, '17-missing-review')
})

test.afterAll(() => {
  console.log(`\n==== ${problems.length} problem(s)`)
  for (const x of [...new Set(problems)]) console.log(' -', x)
})
