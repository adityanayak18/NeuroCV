// Developer tool: re-captures public/characters/*.webp from the live interviewer view.
// Usage (app running with a throwaway data folder): node tools/characters/portraits.mjs http://127.0.0.1:4173
import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:4173'
const browser = await chromium.launch({ channel: 'msedge', args: ['--ignore-gpu-blocklist'] })
await Promise.all(['maya', 'claire', 'martin', 'daniel'].map(async (id) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  page.setDefaultTimeout(25_000)
  await page.addInitScript((who) => localStorage.setItem('neurocv.prefs', JSON.stringify({ interviewer: who, voiceOutput: false, quality: 'high' })), id)
  await page.goto(base)
  const session = await page.evaluate(async () => (await (await fetch('/api/v1/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config: { role: 'software_engineering', seniority: 'junior', mode: 'technical', length: 3 }, idempotency_key: `portrait-${Date.now()}-${Math.random().toString(36).slice(2)}` }) })).json()).id)
  await page.goto(`${base}/interview/${session}`)
  await page.waitForSelector('[data-live=true]')
  await page.waitForTimeout(2600)
  const data = await page.evaluate(() => new Promise((done) => {
    const canvas = document.querySelector('.call-window canvas')
    // Queued during a frame, so it runs right after the scene's own draw, before the browser clears the buffer.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const out = document.createElement('canvas')
      out.width = 800
      out.height = 600
      out.getContext('2d').drawImage(canvas, 0, 0, 800, 600)
      done(out.toDataURL('image/webp', 0.86))
    }))
  }))
  await writeFile(new URL(`../../public/characters/${id}.webp`, import.meta.url), Buffer.from(data.split(',')[1], 'base64'))
  console.log(`${id}: ${Math.round(data.length * 0.75 / 1024)} KB`)
}))
await browser.close()
