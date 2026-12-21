import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Real results of the Python engine: the committed set, or a large random one when `npm run parity` sets PARITY_DIR. */
const DIR = process.env.PARITY_DIR ?? resolve(import.meta.dirname, 'fixtures')
export const load = <T>(name: string): T => JSON.parse(readFileSync(resolve(DIR, `${name}.json`), 'utf8')) as T

const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v ?? null)
/** Same fingerprint as `digest()` in backend/tools/export_engine.py. */
export const digest = (v: unknown): string => createHash('sha1').update(canonical(v)).digest('hex').slice(0, 16)
