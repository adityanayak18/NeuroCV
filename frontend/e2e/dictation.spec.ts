import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'

// Real end-to-end dictation: a spoken sentence (made with Windows' built-in offline voice) is played into Edge
// as a fake microphone. It must flow through the page's capture and pause detection, NeuroCV's on-device model
// in its worker, and into the answer box, with nothing leaving 127.0.0.1.
const SENTENCE = 'A process has its own memory space, while threads inside a process share memory.'
const wav = resolve('.e2e-data', 'dictation.wav')

function makeWav(): boolean {
  if (existsSync(wav)) return true
  if (process.platform !== 'win32') return false
  mkdirSync(resolve('.e2e-data'), { recursive: true })
  // 1 s of silence either side so pause detection sees a complete utterance.
  const ps = `Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}', $f)
$p = New-Object System.Speech.Synthesis.PromptBuilder
$p.AppendBreak([TimeSpan]::FromMilliseconds(1000)); $p.AppendText('${SENTENCE}'); $p.AppendBreak([TimeSpan]::FromMilliseconds(1500))
$s.Speak($p); $s.Dispose()`
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' })
    return existsSync(wav)
  } catch {
    return false
  }
}
const haveWav = makeWav()

test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`],
  },
  permissions: ['microphone'],
})

test('dictation runs on the device model and fills the answer', async ({ page, context, request }, info) => {
  test.skip(info.project.name !== 'desktop', 'runs once')
  test.skip(!haveWav, 'needs Windows speech synthesis to create the test audio')
  test.skip(!existsSync(resolve('dist', 'models', 'moonshine-tiny-ONNX', 'config.json')), 'speech model not installed (npm run setup:assets)')
  test.setTimeout(150_000)
  expect((await request.delete('/api/v1/data')).ok()).toBeTruthy()

  // Pretend the browser has no speech recognition of its own (as in Firefox), so the model engine is used.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    delete w.SpeechRecognition
    delete w.webkitSpeechRecognition
  })
  const offDevice: string[] = []
  context.on('request', (r) => {
    const u = new URL(r.url())
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !['blob:', 'data:'].includes(u.protocol)) offDevice.push(r.url())
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Start interview' }).first().click()
  await expect(page).toHaveURL(/\/interview\/ses_/)
  expect(await page.evaluate(() => crossOriginIsolated), 'multi-threaded WASM needs cross-origin isolation').toBe(true)

  const started = Date.now()
  await page.getByRole('button', { name: 'Dictate', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop dictation' })).toBeVisible({ timeout: 60_000 })
  const ready = Date.now()

  const box = page.getByLabel('Your answer (editable)')
  await expect(box).toHaveValue(/process.*own memory.*threads.*share memory/i, { timeout: 60_000 })
  console.log(`dictation: model ready in ${ready - started} ms, text in ${Date.now() - ready} ms → "${await box.inputValue()}"`)

  await page.getByRole('button', { name: 'Stop dictation' }).click()
  await expect(page.getByRole('button', { name: 'Dictate', exact: true })).toBeVisible()

  // The model files are cached in this browser, so the next visit needs no download.
  const cached = await page.evaluate(async () => (await (await caches.open('transformers-cache')).keys()).map((k) => new URL(k.url).pathname))
  expect(cached).toContain('/models/moonshine-tiny-ONNX/onnx/encoder_model_quantized.onnx')

  // The dictated answer submits like a typed one, recorded as spoken.
  const saved = page.waitForRequest((r) => r.url().includes('/answer') && r.method() === 'POST')
  await page.getByRole('button', { name: 'Submit' }).click()
  const body = (await saved).postDataJSON() as { text: string; speech: { source: string; spoken_words: number } }
  expect(body.text).toMatch(/share memory/i)
  expect(body.speech.source).toBe('speech')
  expect(body.speech.spoken_words).toBeGreaterThan(8)

  // A later visit loads the model from the browser cache instead of downloading it.
  await page.reload()
  const t2 = Date.now()
  await page.getByRole('button', { name: 'Dictate', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop dictation' })).toBeVisible({ timeout: 60_000 })
  console.log(`dictation: cached model ready in ${Date.now() - t2} ms`)
  await page.getByRole('button', { name: 'Stop dictation' }).click()

  expect(offDevice, 'requests that left the device').toEqual([])
})
