// Serves a built edition exactly as Cloudflare Pages does, on this computer: node serve.mjs <folder> <port>
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const [folder, port] = process.argv.slice(2)
const child = spawn(process.execPath, [join(here, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'dev', resolve(folder), '--ip', '127.0.0.1', '--port', port,
  '--compatibility-date', '2026-12-01', '--show-interactive-dev-session=false'], { stdio: 'inherit', cwd: here, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })
child.on('exit', (code) => process.exit(code ?? 0))
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s))
