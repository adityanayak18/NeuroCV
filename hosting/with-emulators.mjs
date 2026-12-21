// Runs a command against Google's free local copies of sign-in and the database: node with-emulators.mjs <command…>
// The database copy needs Java 21. It is looked for in JAVA_HOME, the PATH and the usual editors' own copies.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const exe = process.platform === 'win32' ? 'java.exe' : 'java'
const inside = (dir, match, ...rest) => { try { return readdirSync(dir).filter((n) => match.test(n)).map((n) => join(dir, n, ...rest)) } catch { return [] } }
const programs = process.env.ProgramFiles ?? '/usr/lib'
const bins = [
  process.env.JAVA_HOME && join(process.env.JAVA_HOME, 'bin'), ...(process.env.PATH ?? '').split(delimiter),
  join(programs, 'Android', 'Android Studio', 'jbr', 'bin'), ...inside(join(programs, 'JetBrains'), /./, 'jbr', 'bin'),
  ...inside(join(programs, 'Eclipse Adoptium'), /./, 'bin'), ...inside(join(homedir(), '.p2', 'pool', 'plugins'), /justj/, 'jre', 'bin'),
].filter(Boolean)
const version = (bin) => {
  if (!existsSync(join(bin, exe))) return 0
  const out = spawnSync(join(bin, exe), ['-version'], { encoding: 'utf8' }).stderr ?? ''
  return Number(/version "(\d+)/.exec(out)?.[1] ?? 0)
}
const java = bins.find((b) => version(b) >= 21)
if (!java) {
  console.error('The database tests need Java 21 or newer. Install it from https://adoptium.net and try again.')
  process.exit(1)
}

const command = process.argv.slice(2).map((a) => (/[\s|&<>^]/.test(a) ? `"${a}"` : a)).join(' ')
const firebase = join(here, 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js')
const cwd = process.cwd()
const r = spawnSync(process.execPath, [firebase, 'emulators:exec', '--project', 'demo-neurocv', '--config', join(here, 'firebase.json'),
  `cd "${cwd}" && ${command}`], { stdio: 'inherit', cwd: here, env: { ...process.env, PATH: `${java}${delimiter}${process.env.PATH}`, JAVA_HOME: dirname(java) } })
process.exit(r.status ?? 1)
