import { expect, it } from 'vitest'
import { decodeText, extract } from '../src/engine/documents'
import { createLocalApi } from '../src/engine/local'
import { chance } from '../src/engine/selection'
import { memoryStore, type DocStore } from '../src/engine/store'

const cp1252 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const utf16le = (s: string) => new Uint8Array([0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])])

it('reads text files in the encodings people really have', () => {
  for (const text of ['Projets réalisés: Python, SQL', 'Projets réalisés: Python, SQL.']) { // odd and even byte lengths
    expect(decodeText(cp1252(text))).toBe(text)
    expect(decodeText(utf16le(text))).toBe(text)
    expect(decodeText(new TextEncoder().encode(`\ufeff${text}`))).toBe(text)
  }
  expect(decodeText(new TextEncoder().encode('Tra\ufb03c\r\n\n\n\nend'))).toBe('Traffic \n\nend')
  expect(() => decodeText(new Uint8Array([0x81, 0xff, 0x8d]))).toThrow('encoding could not be read')
})

it('explains why a file cannot be used', async () => {
  const code = (name: string, body: BlobPart) => extract('resume', new File([body], name), null).then(() => 'ok', (e: { code: string }) => e.code)
  expect(await code('cv.docx', 'PK')).toBe('UNSUPPORTED_TYPE')
  expect(await code('cv.pdf', 'plain text')).toBe('PDF_UNREADABLE')
  expect(await code('cv.txt', '')).toBe('FILE_EMPTY')
  expect(await code('cv.txt', 'x'.repeat(5 * 1024 * 1024 + 1))).toBe('FILE_TOO_LARGE')
  expect(await code('cv.txt', 'Skills: Python')).toBe('ok')
  await expect(extract('jd', null, '  ')).rejects.toMatchObject({ code: 'NO_DOCUMENT' })
})

function local() {
  const stores = new Map<string, DocStore>()
  let active = 'prof_default'
  let n = 0
  return createLocalApi({
    now: () => 1_800_000_000_000 + n++, id: (p) => `${p}_${n++}`, rng: () => chance,
    store: (pid) => stores.get(pid) ?? (stores.set(pid, memoryStore()), stores.get(pid)!), profile: () => active, setProfile: (id) => { active = id },
  })
}

it('rejects fields that are too long or empty, like the server', async () => {
  const api = local()
  const ctx = { target_role: '', skills: [], projects: [], jd_requirements: [], confirmed: true }
  await expect(api.saveContext({ ...ctx, target_role: 'x'.repeat(81) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: [{ field: 'target_role' }] })
  await expect(api.saveContext({ ...ctx, projects: [{ name: ' ', summary: '' }] })).rejects.toMatchObject({ details: [{ field: 'projects.0.name' }] })
  await expect(api.createSession({ role: 'custom', custom_role_title: ' ', seniority: 'mid', mode: 'mixed', difficulty: 'hard', length: 3, practice: 'guided',
    use_context: false, followups: true, show_timer: true }, 'key-000001')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
})

it('changes nothing when a change fails halfway', async () => {
  const store = memoryStore()
  await store.tx(async (t) => t.put('threads', { id: 'a' }))
  await expect(store.tx(async (t) => {
    t.del('threads', 'a')
    t.put('threads', { id: 'b' })
    throw new Error('stop')
  })).rejects.toThrow('stop')
  expect(await store.all('threads')).toEqual([{ id: 'a' }])
})
