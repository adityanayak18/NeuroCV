/**
 * One person's documents in Firestore: users/{uid}/{collection}/{id}. Each is saved as one text field, compressed when it
 * is long. That keeps within Firestore's 1 MiB per document and stretches the free storage about four times.
 */
import { FirebaseError } from 'firebase/app'
import { Bytes, collection, doc, getDoc, getDocs, runTransaction, serverTimestamp, type DocumentData } from 'firebase/firestore/lite'
import type { Collection, Doc, DocStore } from '../engine/store'
import { ApiError } from '../lib/errors'
import { db } from './firebase'

const COMPRESS_FROM = 4000

const through = async (data: BodyInit, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Response(data).body!.pipeThrough(stream)).arrayBuffer())

export async function pack(value: Doc): Promise<DocumentData> {
  const json = JSON.stringify(value)
  return json.length < COMPRESS_FROM ? { json, at: serverTimestamp() }
    : { gz: Bytes.fromUint8Array(await through(json, new CompressionStream('gzip'))), at: serverTimestamp() }
}
export async function unpack<T>(data: DocumentData): Promise<T> {
  const json = data.gz ? new TextDecoder().decode(await through(new Uint8Array((data.gz as Bytes).toUint8Array()), new DecompressionStream('gzip'))) : (data.json as string)
  return JSON.parse(json) as T
}

const unreachable = () => new ApiError(0, 'NETWORK', 'NeuroCV can’t reach your account.', 'Check your internet connection, then try again. Your typed text is kept.')
/** Firestore's errors in plain words. */
function explain(e: unknown): unknown {
  if (!(e instanceof FirebaseError)) {
    return e instanceof TypeError ? unreachable() : e
  }
  switch (e.code) {
    case 'permission-denied':
      return new ApiError(403, 'NO_ACCESS', 'This account can’t be used right now.', 'Sign out and in again. If NeuroCV is still in private testing, ask to be added.')
    case 'unauthenticated':
      return new ApiError(401, 'SIGNED_OUT', 'You’re signed out.', 'Sign in again to continue. Your typed text is kept.')
    case 'resource-exhausted':
      return new ApiError(429, 'BUSY', 'NeuroCV has reached its free limit for today.', 'Your typed text is kept in this browser. Please try again tomorrow.')
    case 'aborted':
    case 'failed-precondition':
      return new ApiError(409, 'CHANGED', 'This changed in another tab or on another device.', 'Try again.')
    default:
      return unreachable()
  }
}
async function guard<T>(run: () => Promise<T>): Promise<T> {
  if (!navigator.onLine) throw unreachable() // say so at once instead of after several attempts
  try {
    return await run()
  } catch (e) {
    throw explain(e)
  }
}

export function cloudStore(uid: string): DocStore {
  const at = (coll: Collection, id: string) => doc(db, 'users', uid, coll, id)
  const reports = new Map<string, Doc>() // a finished report never changes, so it is read only once per visit
  return {
    get: <T extends Doc>(coll: Collection, id: string) => guard(async () => {
      const known = coll === 'reports' ? reports.get(id) : undefined
      if (known) return structuredClone(known) as T
      const snap = await getDoc(at(coll, id))
      if (!snap.exists()) return undefined
      const value = await unpack<T>(snap.data())
      if (coll === 'reports') reports.set(id, structuredClone(value))
      return value
    }),
    all: <T extends Doc>(coll: Collection) => guard(async () =>
      Promise.all((await getDocs(collection(db, 'users', uid, coll))).docs.map((d) => unpack<T>(d.data())))),
    tx: (run) => guard(() => runTransaction(db, async (t) => {
      const puts: { coll: Collection; id: string; data: Promise<DocumentData> }[] = []
      const dels: { coll: Collection; id: string }[] = []
      const result = await run({
        get: async <T extends Doc>(coll: Collection, id: string) => {
          const snap = await t.get(at(coll, id))
          return snap.exists() ? unpack<T>(snap.data()) : undefined
        },
        put: (coll, value) => puts.push({ coll, id: value.id, data: pack(value) }),
        del: (coll, id) => dels.push({ coll, id }),
      })
      for (const p of puts) t.set(at(p.coll, p.id), await p.data)
      for (const d of dels) {
        t.delete(at(d.coll, d.id))
        reports.delete(d.id)
      }
      return result
    }, { maxAttempts: 4 })),
  }
}
