/** What a plain file host needs for the editions without a server: security headers, recordings and size limits. */
import { createHash } from 'node:crypto'
import { cp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Plugin } from 'vite'

export interface Online {
  authDomain: string
  /** Use Google's free local test copies instead of the real services. */
  emulators: boolean
  /** Let search engines list the site. Off during the private test. */
  listed: boolean
}
const EMULATORS = ['http://127.0.0.1:8080', 'http://127.0.0.1:9099']

/** The only outside addresses the app itself may contact: sign-in, keeping people signed in, and the database. */
export const accountOrigins = (o: Online | null): string[] => o === null ? []
  : o.emulators ? EMULATORS : ['https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://firestore.googleapis.com']

type Headers = Record<string, string>
const policy = (rules: Record<string, string[]>): string => Object.entries(rules).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ')

/** Headers for every page, and the looser ones for the sign-in page, which has to open Google's window. */
export function headers(o: Online | null, inlineScripts: string[]): { all: Headers; signIn: Headers } {
  const own = ["'self'"]
  const content = {
    'default-src': own,
    'script-src': [...own, "'wasm-unsafe-eval'", 'blob:', ...inlineScripts.map((s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`)],
    'style-src': [...own, "'unsafe-inline'"],
    'img-src': [...own, 'blob:', 'data:'],
    'font-src': [...own, 'data:'],
    'media-src': [...own, 'blob:'],
    'worker-src': [...own, 'blob:'],
    'connect-src': [...own, 'blob:', 'data:', ...accountOrigins(o)],
    'frame-src': ["'none'"],
    'object-src': ["'none'"],
    'base-uri': own,
    'form-action': own,
    'frame-ancestors': ["'none'"],
  }
  const all: Headers = {
    'Content-Security-Policy': policy(content),
    // Together these two isolate the page, so the on-device speech model can use several threads.
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...(o?.listed ? {} : { 'X-Robots-Tag': 'noindex, nofollow' }),
  }
  const google = o?.emulators ? [EMULATORS[1]!] : [`https://${o?.authDomain}`]
  const signIn: Headers = {
    'Content-Security-Policy': policy({
      ...content,
      'script-src': [...content['script-src'], 'https://apis.google.com', ...google],
      'connect-src': [...content['connect-src'], 'https://apis.google.com'],
      'frame-src': google,
    }),
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  }
  return { all, signIn }
}

/** Cloudflare's `_headers` file. A page that matches two rules gets both, so the sign-in rule first removes what it changes. */
export function headersFile(o: Online | null, inlineScripts: string[]): string {
  const { all, signIn } = headers(o, inlineScripts)
  const lines = (h: Headers) => Object.entries(h).map(([k, v]) => `  ${k}: ${v}`)
  return [
    '/*', ...lines(all),
    ...(o ? ['/signin', ...[...Object.keys(signIn), 'Cross-Origin-Embedder-Policy'].map((k) => `  ! ${k}`), ...lines(signIn)] : []),
    // File names in this folder contain a fingerprint of their content, so they never change.
    '/assets/*', '  Cache-Control: public, max-age=31536000, immutable', '',
  ].join('\n')
}

const LIMIT = 25 * 1024 * 1024 // Cloudflare Pages: 25 MiB per file and 20,000 files

export function hosting(o: Online | null, outDir: string, recordings: string): Plugin {
  return {
    name: 'neurocv-hosting',
    apply: 'build',
    closeBundle: async () => {
      const html = await readFile(join(outDir, 'index.html'), 'utf8')
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
      await writeFile(join(outDir, '_headers'), headersFile(o, inline))
      await writeFile(join(outDir, 'robots.txt'), o?.listed ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n')
      await rm(join(outDir, 'recordings'), { recursive: true, force: true })
      await cp(recordings, join(outDir, 'recordings'), { recursive: true })
      const files = await readdir(outDir, { recursive: true, withFileTypes: true })
      const sizes = await Promise.all(files.filter((f) => f.isFile()).map(async (f) => ({ f, size: (await stat(join(f.parentPath, f.name))).size })))
      const big = sizes.filter((x) => x.size > LIMIT).map((x) => x.f.name)
      if (big.length || sizes.length > 20_000) throw new Error(`Too much for the free host: ${big.join(', ') || `${sizes.length} files`}`)
      console.info(`${sizes.length} files, ${Math.round(sizes.reduce((n, x) => n + x.size, 0) / 1e6)} MB, ready to upload from ${outDir}`)
    },
  }
}

/** Transformers.js brings a second, 26 MB copy of its engine that dictation doesn't use (see speech.worker.ts). */
export const dropUnusedEngine = (): Plugin => ({
  name: 'neurocv-drop-unused-engine',
  generateBundle(_, bundle) {
    for (const name of Object.keys(bundle)) if (/ort-wasm-simd-threaded\.asyncify.*\.wasm$/.test(name)) delete bundle[name]
  },
})
