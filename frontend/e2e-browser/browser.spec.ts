import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

// The whole app with no server behind it: only files. Every test starts with an empty browser.

const ANSWER =
  'I would start by clarifying the requirements, because the right approach depends on scale. For example, a hash map gives O(1) '
  + 'lookups on average, but it uses more memory, so that is a trade-off. In my last project I measured the result: requests became 40% faster.'

const problems = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page, context, baseURL }) => {
  const seen: string[] = []
  problems.set(page, seen)
  context.on('request', (r) => {
    const url = new URL(r.url())
    if (url.pathname.startsWith('/api')) seen.push(`asked a server: ${r.url()}`)
    if (url.origin !== baseURL && /^(http|ws)/.test(url.protocol)) seen.push(`left this device: ${r.url()}`)
  })
  page.on('pageerror', (e) => seen.push(`page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('INFO:')) seen.push(`console error: ${m.text()}`) })
})
test.afterEach(({ page }) => { expect(problems.get(page)).toEqual([]) })

const box = (page: Page) => page.getByLabel('Your answer (editable)')
const finishButton = (page: Page) => page.getByRole('button', { name: 'Finish and see review' })

async function startInterview(page: Page): Promise<string> {
  await page.goto('/')
  await page.getByRole('button', { name: /^(Start|New) interview$/ }).first().click()
  await expect(page).toHaveURL(/\/(interview\/ses_|setup)/)
  if (page.url().endsWith('/setup')) await page.getByRole('button', { name: /^Start/ }).first().click() // no longer the first visit
  await expect(page).toHaveURL(/\/interview\/ses_/)
  await expect(page.getByText('Question 1', { exact: true })).toBeVisible()
  return page.url().split('/').pop()!
}

/** Answers every question and follow-up, then opens the review. */
async function completeInterview(page: Page): Promise<string> {
  const id = await startInterview(page)
  for (let i = 0; i < 6 && !(await finishButton(page).isVisible()); i++) {
    await box(page).fill(`${ANSWER} (${i + 1})`)
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(async () => {
      expect(await finishButton(page).isVisible() || (await box(page).inputValue()) === '').toBe(true)
    }).toPass()
  }
  await finishButton(page).click()
  await expect(page).toHaveURL(new RegExp(`/review/${id}`))
  await expect(page.getByText('Highest-priority next action')).toBeVisible()
  return id
}

test('an interview from start to deletion', async ({ page }) => {
  const id = await startInterview(page)

  // A refresh in the middle keeps the typed text.
  await box(page).fill(ANSWER)
  await expect(page.getByText('Draft saved')).toBeVisible()
  await page.reload()
  await expect(box(page)).toHaveValue(ANSWER)
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText(/^(Question 2|Follow-up)$/).first()).toBeVisible()
  await expect(box(page)).toHaveValue('')

  // Closing the tab and coming back later offers to continue.
  await page.goto('/')
  await expect(page.getByRole('button', { name: /Resume|Continue/ }).first()).toBeVisible()
  await page.goto(`/interview/${id}`)

  const skip = page.getByRole('button', { name: 'Skip', exact: true })
  await expect(skip).toBeVisible()
  while (await skip.isVisible()) {
    const question = await page.getByRole('heading', { level: 1 }).innerText()
    await skip.click()
    await expect(page.getByRole('heading', { level: 1, name: question, exact: true })).toHaveCount(0)
    await expect(skip.or(finishButton(page))).toBeVisible()
  }
  await finishButton(page).click()
  await expect(page).toHaveURL(new RegExp(`/review/${id}`))
  await expect(page.locator('details#Q1')).toContainText('clarifying the requirements')

  const [md] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Markdown' }).click()])
  expect(await readFile((await md.path())!, 'utf8')).toMatch(/practice estimate/i)
  const [js] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'JSON' }).click()])
  const exported = JSON.parse(await readFile((await js.path())!, 'utf8'))
  expect(exported.report.questions[0].answer).toBe(ANSWER)
  expect(exported.report.session.id).toBe(id)

  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page.getByText('No interviews yet')).toBeVisible()
  await page.reload()
  await expect(page.getByText('No interviews yet')).toBeVisible()
})

test('history, comparison, coach and deleting everything', async ({ page }) => {
  await completeInterview(page)
  await completeInterview(page)

  await page.goto('/history')
  const picks = page.getByRole('checkbox', { name: /for comparison/ })
  await expect(picks).toHaveCount(2)
  await expect(page.getByText('Progress over time')).toBeVisible()
  await picks.first().check()
  await picks.last().check()
  await page.getByRole('button', { name: 'Compare selected' }).click()
  await expect(page).toHaveURL(/\/compare\?a=ses_/)
  await expect(page.locator('main')).toContainText('Correctness')

  await page.goto('/coach')
  await page.getByRole('textbox').last().fill('What should I practise first?')
  await page.getByRole('button', { name: 'Send message' }).click()
  const talk = page.getByRole('list', { name: 'Coaching conversation' })
  await expect(talk).toContainText(/Practise .+ first/)
  await page.reload()
  await expect(page.locator('main')).toContainText('What should I practise first?')

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Delete all my data' }).click()
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await page.goto('/history')
  await expect(page.getByText('No interviews yet')).toBeVisible()
})

test('two tabs cannot answer the same question twice', async ({ page, context }) => {
  const id = await startInterview(page)
  const other = await context.newPage()
  await other.goto(`/interview/${id}`)
  await expect(box(other)).toBeVisible()
  await box(page).fill(ANSWER)
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText(/^(Question 2|Follow-up)$/).first()).toBeVisible()
  await box(other).fill('A different answer from the old tab.')
  await other.getByRole('button', { name: 'Submit' }).click()
  await expect(other.getByText('That question is no longer the active one.').first()).toBeVisible()
  await page.reload()
  await expect(box(page)).toHaveValue('')
  await expect(page.locator('body')).not.toContainText('A different answer from the old tab.')
})

test('profiles keep separate histories', async ({ page }) => {
  await startInterview(page)
  await page.goto('/settings')
  await page.getByPlaceholder('New profile name').fill('Second')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('main')).toContainText('Second')
  const change = page.getByRole('button', { name: 'Switch' })
  if (await change.isVisible()) await change.click()
  await page.goto('/history')
  await expect(page.getByText('No interviews yet')).toBeVisible()
})

test('PDFs give the same facts as the Python version', async ({ page }) => {
  const dir = 'parity/pdf'
  const expected = JSON.parse(readFileSync('parity/fixtures/pdf.json', 'utf8')) as
    Record<string, { error?: string; skills: string[]; projects: { name: string; summary: string }[]; requirements: string[] }>
  const files = readdirSync(dir).filter((f) => f.endsWith('.pdf'))
  expect(Object.keys(expected).sort()).toEqual(files.sort())
  const messages: Record<string, RegExp> = { PDF_ENCRYPTED: /password-protected/, PDF_NO_TEXT: /No selectable text/, PDF_UNREADABLE: /could not be read/ }

  for (const file of files) {
    await page.goto('/setup')
    await page.getByText('Resume and job description (optional)').click()
    if (file.startsWith('jd')) await page.getByRole('radio', { name: /job description/i }).click()
    await page.getByLabel(/^Upload .* file$/).setInputFiles(`${dir}/${file}`)
    const want = expected[file]!
    if (want.error) {
      await expect(page.getByText(messages[want.error]!).first(), file).toBeVisible()
      continue
    }
    const skills = page.getByRole('list', { name: /^Skills you have/ }).getByRole('listitem')
    const needs = page.getByRole('list', { name: /^Job requirements/ }).getByRole('listitem')
    if (want.skills.length && !file.startsWith('jd')) await expect(skills, file).toHaveText(want.skills)
    if (want.requirements.length) await expect(needs, file).toHaveText(want.requirements)
    for (const [i, p] of want.projects.entries()) await expect(page.getByLabel(`Project ${i + 1} name`), file).toHaveValue(p.name)
    await expect(page.getByLabel(/^Project \d+ name$/), file).toHaveCount(want.projects.length)
    await page.getByRole('button', { name: 'Clear context' }).click()
  }
})

test('blocked storage gives a clear message', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => { throw new DOMException('blocked', 'SecurityError') }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  await expect(page.getByText("This browser couldn't save or read your interviews.").first()).toBeVisible()
})

test('dictation starts even when a model download drops', async ({ page, context }) => {
  // The browser's own recognition is removed, so NeuroCV's speech model must be used.
  await page.addInitScript(() => {
    for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, k, { value: undefined })
  })
  let dropped = 0
  await context.route('**/decoder_model*.onnx', (route) => (dropped++ < 2 ? route.abort('connectionreset') : route.continue()))
  await startInterview(page)
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  await page.getByRole('button', { name: 'Dictate' }).click()
  await expect(page.getByRole('button', { name: 'Stop dictation' })).toBeVisible({ timeout: 45_000 })
  expect(dropped).toBeGreaterThan(2)
  problems.set(page, problems.get(page)!.filter((x) => !x.includes('ERR_CONNECTION_RESET')))
})

test('the camera check works under the strict security rules', async ({ page }) => {
  await page.goto('/setup')
  await page.getByText('Device check (optional)').click()
  await page.getByRole('button', { name: 'Check camera' }).click()
  await expect(page.getByText('No face')).toBeVisible({ timeout: 30_000 }) // the test camera shows a moving pattern
  await page.getByRole('button', { name: 'Stop camera' }).click()
  await page.waitForTimeout(1000) // MediaPipe tries to report its usage now; the guard stops that
})
