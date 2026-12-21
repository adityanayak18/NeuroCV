// Compares the browser engine with the Python one on thousands of fresh random answers, interviews and documents.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const python = process.env.NEUROCV_PYTHON ?? resolve('../backend/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const dir = mkdtempSync(join(tmpdir(), 'neurocv-parity-'))
const run = (cmd, args, options) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...options })
  if (r.status !== 0) throw new Error(`${cmd} failed`)
}
try {
  run(python, [resolve('../backend/tools/export_engine.py'), '--fuzz', dir])
  run(process.execPath, [resolve('node_modules/vitest/vitest.mjs'), 'run', '--project', 'parity'], { env: { ...process.env, PARITY_DIR: dir } })
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
} finally {
  rmSync(dir, { recursive: true, force: true })
}
