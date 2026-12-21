// Safety copies of the online database on this computer. Firebase's own automatic backups need its paid plan.
//   node backup.mjs                      save a copy, and delete copies older than 35 days (as the privacy policy promises)
//   node backup.mjs restore <file> [uid] put a copy back, for one person or everyone
// Needs a service account key: Firebase console → Project settings → Service accounts → Generate new private key.
// That file opens everyone's data. Keep it, and the copies, out of this folder and out of OneDrive.
import { mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'

const KEEP_DAYS = 35
const HOME = process.env.NEUROCV_BACKUPS ?? join(homedir(), 'NeuroCV-backups')
const KEY = process.env.NEUROCV_SERVICE_KEY ?? join(HOME, 'service-account.json')
const TESTING = !!process.env.FIRESTORE_EMULATOR_HOST

for (const p of [HOME, KEY]) if (/onedrive|dropbox|google drive/i.test(resolve(p))) throw new Error(`${p} is copied to the cloud. Choose another folder with NEUROCV_BACKUPS.`)
mkdirSync(HOME, { recursive: true })
initializeApp(TESTING ? { projectId: 'demo-neurocv' } : { credential: cert(JSON.parse(readFileSync(KEY, 'utf8'))) })
const db = getFirestore()

async function save() {
  const people = {}
  let documents = 0
  for (const user of await db.collection('users').listDocuments()) {
    const mine = (people[user.id] = {})
    for (const coll of await user.listCollections()) {
      for (const d of (await coll.get()).docs) {
        const { json, gz, at } = d.data()
        mine[`${coll.id}/${d.id}`] = { ...(gz ? { gz: gz.toString('base64') } : { json }), at: at.toMillis() }
        documents++
      }
    }
  }
  const file = join(HOME, `neurocv-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`)
  writeFileSync(file, gzipSync(JSON.stringify(people)))
  const old = readdirSync(HOME).filter((f) => /^neurocv-.*\.json\.gz$/.test(f) && Date.now() - statSync(join(HOME, f)).mtimeMs > KEEP_DAYS * 86_400_000)
  old.forEach((f) => unlinkSync(join(HOME, f)))
  console.log(`Saved ${documents} documents of ${Object.keys(people).length} people to ${file}. Deleted ${old.length} old copies.`)
}

async function restore(file, only) {
  const people = JSON.parse(gunzipSync(readFileSync(file)).toString())
  const writer = db.bulkWriter()
  let documents = 0
  for (const [uid, docs] of Object.entries(people)) {
    if (only && uid !== only) continue
    for (const [path, d] of Object.entries(docs)) {
      void writer.set(db.doc(`users/${uid}/${path}`), { ...(d.gz ? { gz: Buffer.from(d.gz, 'base64') } : { json: d.json }), at: Timestamp.fromMillis(d.at) })
      documents++
    }
  }
  await writer.close()
  console.log(`Put back ${documents} documents.`)
}

const [what, file, uid] = process.argv.slice(2)
if (what === 'restore') await restore(file, uid)
else await save()
