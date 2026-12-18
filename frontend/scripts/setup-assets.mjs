// One-time asset setup so the app never needs a CDN at runtime.
//  1. Copies the MediaPipe Tasks Vision WASM runtime from node_modules to public/mediapipe/wasm.
//  2. Copies the ONNX Runtime Web WASM runtime (used by on-device dictation) to public/ort.
//  3. Downloads the Face Landmarker model (Apache-2.0) once and verifies its SHA-256.
//  4. Downloads the Moonshine Tiny speech model (MIT) once and verifies every file's SHA-256.
// Usage: npm run setup:assets            (use --offline to skip the downloads)
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const WASM_SRC = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
const WASM_DST = join(root, 'public', 'mediapipe', 'wasm')
const ORT_SRC = join(root, 'node_modules', 'onnxruntime-web', 'dist')
const ORT_DST = join(root, 'public', 'ort')
// The plain CPU build: dictation runs on the WASM backend only, and this build is the smallest (~14 MB).
const ORT_FILES = ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']
const MODELS = join(root, 'public', 'models')
const offline = process.argv.includes('--offline')

// Pinned digests. If a publisher replaces a file the check fails loudly instead of silently shipping a different model.
const FACE = {
  label: 'Face Landmarker model (~3.6 MB)',
  url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  dst: join(MODELS, 'face_landmarker.task'),
  sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
}
// Moonshine Tiny (Useful Sensors, MIT), ONNX export by onnx-community, pinned to a commit. 8-bit quantised.
export const SPEECH_MODEL_ID = 'moonshine-tiny-ONNX'
const SPEECH_REV = 'a6da1241cd305dcd64eab1edbd615f2bb9aabb95'
const SPEECH_FILES = {
  'config.json': '558e1e02069137c796ace1e50c48d8fe451f04a295929138e6bea885517f0edb',
  'generation_config.json': 'f9b3f711b57be7def2e50a8942f64f36ee0a55fad5b84ff93a687b6c5bcc1d44',
  'preprocessor_config.json': 'fa43a7017ef85cd1d0fba0d9aae77c8adb16990ae6f11115631f41ec5d8aa679',
  'special_tokens_map.json': 'ca3d163bab055381827226140568f3bef7eaac187cebd76878e0b63e9e442356',
  'tokenizer.json': '7b913404bdd039af4756783218af4440bc07fb7d6d8258d677e34f95b3ec416f',
  'tokenizer_config.json': 'edaee394565d428ea98a663ae7209cdcfeefc5585c42d7a570ff7c986df2cd15',
  'onnx/encoder_model_quantized.onnx': 'c6fc4b7bc5af75c0591fd157a1f3829b533d18e9769a888fd95a62e470dd4f4a',
  'onnx/decoder_model_merged_quantized.onnx': 'eed87831c3a6103534aae7d47a5d485025c659a1323901513961c39fe8a1a367',
}
const SPEECH = Object.entries(SPEECH_FILES).map(([f, sha256]) => ({
  label: `speech model ${f}`,
  url: `https://huggingface.co/onnx-community/${SPEECH_MODEL_ID}/resolve/${SPEECH_REV}/${f}`,
  dst: join(MODELS, SPEECH_MODEL_ID, ...f.split('/')),
  sha256,
}))

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const exists = (p) => stat(p).then(() => true, () => false)

async function copyRuntime(src, dst, files, label) {
  await mkdir(dst, { recursive: true })
  for (const f of files) await copyFile(join(src, f), join(dst, f))
  console.log(`✓ Copied ${files.length} ${label} files`)
}

/** Returns true when the file is present and verified after this call. */
async function fetchVerified({ label, url, dst, sha256: want }) {
  if (await exists(dst)) {
    if (sha256(await readFile(dst)) === want) return true
    console.warn(`! ${label} has an unexpected digest; downloading again`)
  }
  if (offline) return false
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${label} download failed: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const got = sha256(buf)
  if (got !== want) throw new Error(`${label} checksum mismatch (got ${got}). Not installed.`)
  await mkdir(dirname(dst), { recursive: true })
  await writeFile(dst + '.part', buf)
  await rename(dst + '.part', dst)
  return true
}

let failed = false
async function step(name, fn) {
  try { await fn() } catch (e) { failed = true; console.error(`✗ ${name}: ${e.message}`) }
}

await step('MediaPipe runtime', async () => {
  const files = (await readdir(WASM_SRC)).filter((f) => f.startsWith('vision_wasm_internal'))
  await copyRuntime(WASM_SRC, WASM_DST, files, 'MediaPipe WASM')
})
await step('ONNX runtime', () => copyRuntime(ORT_SRC, ORT_DST, ORT_FILES, 'ONNX Runtime WASM'))
await step('Face model', async () => {
  if (!offline && !(await exists(FACE.dst))) console.log(`… Downloading ${FACE.label}, one time`)
  if (await fetchVerified(FACE)) console.log('✓ Face Landmarker model present and verified')
  else console.warn('! --offline: face model not downloaded. Camera framing checks stay off; everything else works.')
})
await step('Speech model', async () => {
  if (!offline) console.log('… Checking the on-device speech model (Moonshine Tiny, ~31 MB, downloaded once)')
  let ok = true
  for (const f of SPEECH) ok = (await fetchVerified(f)) && ok
  if (ok) console.log('✓ Speech model present and verified')
  else console.warn('! --offline: speech model not downloaded. On-device dictation stays off unless the browser provides its own.')
})

if (failed) {
  console.error('  The app still runs; only the optional camera check and on-device dictation need these assets.')
  process.exit(1)
}
