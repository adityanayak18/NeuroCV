import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { expect, it } from 'vitest'

it('saves everyone’s documents, puts one person’s back and drops old copies', async () => {
  const home = mkdtempSync(join(tmpdir(), 'neurocv-backup-'))
  const run = (...args) => execFileSync(process.execPath, ['backup.mjs', ...args], { encoding: 'utf8', env: { ...process.env, NEUROCV_BACKUPS: home, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' } })
  const env = await initializeTestEnvironment({ projectId: 'demo-neurocv', firestore: { host: '127.0.0.1', port: 8080, rules: 'service cloud.firestore { match /{d=**} { allow read, write: if false; } }' } })
  try {
    await env.clearFirestore()
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore()
      await setDoc(doc(db, 'users/maya/app/me'), { json: '{"a":"é"}', at: serverTimestamp() })
      await setDoc(doc(db, 'users/maya/reports/r'), { gz: Bytes.fromUint8Array(new Uint8Array([1, 2, 255])), at: serverTimestamp() })
      await setDoc(doc(db, 'users/omar/app/me'), { json: '{}', at: serverTimestamp() })
      const old = join(home, 'neurocv-old.json.gz')
      writeFileSync(old, 'x')
      utimesSync(old, new Date(0), new Date(0))

      expect(run()).toContain('3 documents of 2 people')
      const files = readdirSync(home)
      expect(files).toHaveLength(1)

      for (const p of ['maya/app/me', 'maya/reports/r', 'omar/app/me']) await deleteDoc(doc(db, `users/${p}`))
      expect(run('restore', join(home, files[0]), 'maya')).toContain('2 documents')
      expect((await getDoc(doc(db, 'users/maya/app/me'))).data().json).toBe('{"a":"é"}')
      expect([...(await getDoc(doc(db, 'users/maya/reports/r'))).data().gz.toUint8Array()]).toEqual([1, 2, 255])
      expect((await getDoc(doc(db, 'users/omar/app/me'))).exists()).toBe(false)
    })
  } finally {
    await env.cleanup()
    rmSync(home, { recursive: true, force: true })
  }
}, 60_000)
