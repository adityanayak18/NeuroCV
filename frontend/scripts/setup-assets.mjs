// One-time asset setup so the app never needs a CDN at runtime.
//  1. Copies the MediaPipe Tasks Vision WASM runtime from node_modules to public/mediapipe/wasm.
//  2. Downloads the Face Landmarker model (Apache-2.0) once and verifies its SHA-256.
// Usage: npm run setup:assets            (use --offline to skip the download)
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const WASM_SRC = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
const WASM_DST = join(root, 'public', 'mediapipe', 'wasm')
const MODEL_DST = join(root, 'public', 'models', 'face_landmarker.task')
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
// Pinned digest of the float16 v1 model. If Google republishes the file the check fails loudly instead of
// silently shipping a different model.
const MODEL_SHA256 = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
const offline = process.argv.includes('--offline')

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const exists = (p) => stat(p).then(() => true, () => false)

async function copyWasm() {
  await mkdir(WASM_DST, { recursive: true })
  // Only the classic loader is used (FilesetResolver.forVisionTasks without useModule).
  const files = (await readdir(WASM_SRC)).filter((f) => f.startsWith('vision_wasm_internal'))
  for (const f of files) await copyFile(join(WASM_SRC, f), join(WASM_DST, f))
  console.log(`✓ Copied ${files.length} MediaPipe WASM files to public/mediapipe/wasm`)
}

async function fetchModel() {
  if (await exists(MODEL_DST)) {
    const digest = sha256(await readFile(MODEL_DST))
    if (digest === MODEL_SHA256) { console.log('✓ Face Landmarker model present and verified'); return }
    console.warn('! Existing model has an unexpected digest; downloading again')
  }
  if (offline) {
    console.warn('! --offline: model not downloaded. Camera framing checks will report that the model is missing; everything else works.')
    return
  }
  console.log('… Downloading Face Landmarker model (~3.6 MB, one time)')
  const res = await fetch(MODEL_URL)
  if (!res.ok) throw new Error(`Model download failed: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const digest = sha256(buf)
  if (digest !== MODEL_SHA256) throw new Error(`Model checksum mismatch (got ${digest}). Not installed.`)
  await mkdir(dirname(MODEL_DST), { recursive: true })
  await writeFile(MODEL_DST + '.part', buf)
  await rename(MODEL_DST + '.part', MODEL_DST)
  console.log('✓ Face Landmarker model downloaded and verified')
}

try {
  await copyWasm()
  await fetchModel()
} catch (e) {
  console.error(`✗ ${e.message}`)
  console.error('  The app still runs; only the optional camera framing check needs these assets.')
  process.exit(1)
}
