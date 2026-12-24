import { readFile } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test'

// The online edition against Google's local test copies of sign-in (9099) and the database (8080).

const DB = 'http://127.0.0.1:8080'
const AUTH = 'http://127.0.0.1:9099'
const DOCS = `${DB}/v1/projects/demo-neurocv/databases/(default)/documents`
const OWNER = { Authorization: 'Bearer owner' } // the test copy's administrator
const ANSWER = 'I would clarify the requirements first, because the right approach depends on scale. For example, a hash map gives O(1) lookups '
  + 'but uses more memory, so it is a trade-off. In my last project I measured it and requests became 40% faster.'

const problems: string[] = []
/** Address of the page that made a request. A window that is still opening has none yet: only the sign-in pop-up does that. */
function pageOf(r: Request): string {
  try {
    return r.frame().url()
  } catch {
    return AUTH
  }
}
function watch(context: BrowserContext, origin: string) {
  context.on('request', (r) => {
    const url = new URL(r.url())
    // Google's scripts and fonts may load in the pop-up and on the sign-in page, nowhere else.
    const from = pageOf(r)
    const fine = [origin, DB, AUTH].includes(url.origin) || !/^(http|ws)/.test(url.protocol) || from.includes('/signin') || from.startsWith(AUTH)
    if (!fine) problems.push(`unexpected address: ${r.url()}`)
    if (url.pathname.startsWith('/api')) problems.push(`asked for a server: ${r.url()}`)
  })
  context.on('page', (p) => p.on('console', (m) => { if (/Content Security Policy|violates/i.test(m.text())) problems.push(m.text()) }))
  context.on('weberror', (e) => problems.push(`page error: ${e.error().message}`))
}

test.beforeEach(async ({ request, context, baseURL }) => {
  problems.length = 0
  watch(context, baseURL!)
  await request.delete(`${DB}/emulator/v1/projects/demo-neurocv/databases/(default)/documents`)
  await request.delete(`${AUTH}/emulator/v1/projects/demo-neurocv/accounts`, { headers: OWNER })
  const list = { fields: { emails: { arrayValue: { values: [{ stringValue: 'maya@example.com' }, { stringValue: 'omar@example.com' }] } } } }
  expect((await request.patch(`${DOCS}/config/access`, { headers: OWNER, data: list })).ok()).toBe(true)
})
test.afterEach(() => { expect(problems).toEqual([]) })

/** Uses the real pop-up flow; the test copy shows its own page instead of Google's. */
async function chooseAccount(page: Page, button: string, email: string, existing = false) {
  const popup = page.waitForEvent('popup')
  await page.getByRole('button', { name: button }).click()
  const p = await popup
  await p.waitForLoadState('networkidle')
  const closed = p.waitForEvent('close', { timeout: 20_000 })
  if (existing) await p.getByText(email).click()
  else {
    await p.getByText('Add new account').click()
    await p.locator('#email-input').fill(email)
    await p.locator('#display-name-input').fill(email.split('@')[0]!)
    await p.locator('#sign-in').click()
  }
  await closed
}
async function signIn(page: Page, email: string, existing = false) {
  await page.goto('/')
  await expect(page).toHaveURL(/\/signin$/)
  const go = page.getByRole('button', { name: 'Continue with Google' })
  await expect(go).toBeDisabled() // nothing happens before the person agrees
  await page.getByRole('checkbox').check()
  await chooseAccount(page, 'Continue with Google', email, existing)
}
const documents = async (page: Page, path: string) => {
  const r = await page.request.get(`${DOCS}/${path}`, { headers: OWNER })
  return ((await r.json()) as { documents?: { name: string }[] }).documents ?? []
}
const uid = async (page: Page) => {
  const r = await page.request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-neurocv/accounts:query`, { headers: OWNER, data: {} })
  return ((await r.json()) as { userInfo?: { localId: string; email: string }[] }).userInfo ?? []
}
const box = (page: Page) => page.getByLabel('Your answer (editable)')

async function interview(page: Page): Promise<string> {
  await page.getByRole('button', { name: /^(Start|New) interview$/ }).first().click()
  await expect(page).toHaveURL(/\/(interview\/ses_|setup)/)
  if (page.url().endsWith('/setup')) await page.getByRole('button', { name: /^Start/ }).first().click()
  await expect(page).toHaveURL(/\/interview\/ses_/)
  const finish = page.getByRole('button', { name: 'Finish and see review' })
  const submit = page.getByRole('button', { name: 'Submit' })
  await expect(submit).toBeVisible()
  while (await submit.isVisible()) {
    const question = await page.getByRole('heading', { level: 1 }).innerText()
    await box(page).fill(ANSWER)
    await submit.click()
    await expect(page.getByRole('heading', { level: 1, name: question, exact: true })).toHaveCount(0)
    await expect(submit.or(finish)).toBeVisible()
  }
  await finish.click()
  await expect(page.getByText('Highest-priority next action')).toBeVisible()
  return page.url().split('/').pop()!
}

test('sign in, practise, continue on another device, take the data and delete the account @mobile', async ({ page, browser, baseURL }) => {
  await signIn(page, 'maya@example.com')
  await expect(page.getByRole('button', { name: 'Start interview' }).first()).toBeVisible()
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true) // the app itself keeps the strict headers
  await expect(page.locator('body')).not.toContainText(/this computer|setup\.ps1|start\.ps1/)

  const id = await interview(page)
  const me = (await uid(page))[0]!.localId
  expect(await documents(page, `users/${me}/sessions`)).toHaveLength(1)
  expect(await documents(page, `users/${me}/reports`)).toHaveLength(1)

  // A second device: a separate browser with the same Google account.
  const other = await browser.newContext({ baseURL })
  const phone = await other.newPage()
  await signIn(phone, 'maya@example.com', true)
  await phone.getByRole('link', { name: 'History' }).first().click()
  await phone.getByRole('link', { name: /Junior Software Engineering/ }).first().click()
  await expect(phone).toHaveURL(new RegExp(`/review/${id}`))
  await expect(phone.locator('details#Q1')).toContainText('clarify the requirements first')
  await other.close()

  // Settings: the right wording, a copy of everything, then goodbye.
  await page.goto('/settings')
  await expect(page.getByText('Signed in as maya@example.com')).toBeVisible()
  await expect(page.locator('body')).not.toContainText(/this computer|this PC|\.ps1|backend\/\.env|SQLite/)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()])
  const copy = JSON.parse(await readFile((await file.path())!, 'utf8')) as { sessions: { id: string }[]; app: { id: string }[] }
  expect(copy.sessions.map((s) => s.id)).toEqual([id])
  expect(copy.app.map((a) => a.id)).toContain('consent')

  await page.getByRole('button', { name: 'Delete my account' }).click()
  await expect(page).toHaveURL(/\/signin\?delete=1/)
  await chooseAccount(page, 'Confirm with Google and delete', 'maya@example.com', true)
  await expect(page.getByRole('heading', { name: 'Your account is deleted' })).toBeVisible()
  expect(await uid(page)).toEqual([])
  for (const c of ['app', 'sessions', 'reports', 'telemetry', 'threads']) expect(await documents(page, `users/${me}/${c}`), c).toEqual([])
  await page.goto('/')
  await expect(page).toHaveURL(/\/signin$/)
})

test('anyone with a Google account can sign up, no invitation needed', async ({ page }) => {
  await signIn(page, 'eve@example.com')
  await expect(page.getByRole('button', { name: 'Start interview' }).first()).toBeVisible()
  await expect(page.getByText('NeuroCV is in a private test')).toHaveCount(0)
  const me = (await uid(page))[0]!.localId
  await expect.poll(async () => (await documents(page, `users/${me}/app`)).length).toBeGreaterThan(0) // the consent was saved
})

test('two people at one computer never see each other’s interviews', async ({ page }) => {
  await signIn(page, 'maya@example.com')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  await expect(page).toHaveURL(/\/interview\/ses_/)
  const url = page.url()
  await box(page).fill('Private words from Maya.')
  await expect(page.getByText('Draft kept in this browser')).toBeVisible()
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/signin$/)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('Private words')

  await signIn(page, 'omar@example.com')
  await expect(page.getByRole('button', { name: 'Start interview' }).first()).toBeVisible()
  await page.goto(url)
  await expect(page.getByText('Interview was not found.')).toBeVisible()
  await page.goto('/history')
  await expect(page.getByText('No interviews yet')).toBeVisible()
})

test('losing the connection keeps the typed answer', async ({ page, context }) => {
  await signIn(page, 'maya@example.com')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  await expect(box(page)).toBeVisible()
  const question = await page.getByRole('heading', { level: 1 }).innerText()
  await box(page).fill(ANSWER)
  await context.route(`${DB}/**`, (r) => r.abort('internetdisconnected'))
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText('NeuroCV can’t reach your account.')).toBeVisible({ timeout: 40_000 })
  await expect(box(page)).toHaveValue(ANSWER)
  await context.unroute(`${DB}/**`)
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText('NeuroCV can’t reach your account.')).toBeVisible({ timeout: 2000 })
  await context.setOffline(false)
  await page.reload()
  await expect(box(page)).toHaveValue(ANSWER)
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByRole('heading', { level: 1, name: question, exact: true })).toHaveCount(0)
})

test('the interviewer speaks with the recorded voice', async ({ page }) => {
  const audio: string[] = []
  page.on('response', (r) => { if (/\/recordings\/.*\.mp3/.test(r.url())) audio.push(`${r.status()} ${r.headers()['content-type']}`) })
  await signIn(page, 'maya@example.com')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  await expect(box(page)).toBeVisible()
  await expect.poll(() => audio.length).toBeGreaterThanOrEqual(2) // the greeting and the question
  expect(audio.every((a) => a === '200 audio/mpeg')).toBe(true)
  await expect(page.getByText(/Speaking|Asking/).first()).toBeVisible()
})

test('policy pages open without signing in and headers are strict', async ({ page, request }) => {
  for (const [path, title] of [['/privacy', 'Privacy policy'], ['/terms', 'Terms of use']] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByRole('link', { name: 'help@example.com' }).first()).toBeVisible()
  }
  const app = (await request.get('/history')).headers()
  expect(app['cross-origin-embedder-policy']).toBe('require-corp')
  expect(app['content-security-policy']).toContain("frame-src 'none'")
  expect(app['x-robots-tag']).toContain('noindex')
  const door = (await request.get('/signin')).headers()
  expect(door['cross-origin-opener-policy']).toBe('same-origin-allow-popups')
  expect(door['cross-origin-embedder-policy']).toBeUndefined()
  expect(door['x-frame-options']).toBe('DENY')
  expect(door['content-security-policy']).toContain("default-src 'self'")
  expect(door['content-security-policy']!.match(/default-src/g)).toHaveLength(1)
})
