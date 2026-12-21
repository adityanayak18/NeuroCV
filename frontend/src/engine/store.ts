/**
 * Where the browser engine keeps its data: small collections of documents, each found by id. The interface is kept
 * this narrow so an online database can be put behind it later without touching the engine.
 */
import { ApiError } from '../lib/errors'

export type Collection = 'app' | 'sessions' | 'reports' | 'telemetry' | 'threads'
export interface Doc { id: string }

/** Reads and writes that all happen or none do. Read before writing. */
export interface Tx {
  get<T extends Doc>(coll: Collection, id: string): Promise<T | undefined>
  put<T extends Doc>(coll: Collection, doc: T): void
  del(coll: Collection, id: string): void
}
export interface DocStore {
  get<T extends Doc>(coll: Collection, id: string): Promise<T | undefined>
  all<T extends Doc>(coll: Collection): Promise<T[]>
  tx<T>(run: (t: Tx) => Promise<T>): Promise<T>
}

/** Keeps everything in memory. Used by tests. */
export function memoryStore(): DocStore {
  const docs = new Map<string, Doc>()
  const key = (coll: Collection, id: string) => `${coll}/${id}`
  const get = async <T extends Doc>(coll: Collection, id: string) => structuredClone(docs.get(key(coll, id))) as T | undefined
  return {
    get,
    all: async <T extends Doc>(coll: Collection) =>
      [...docs].filter(([k]) => k.startsWith(`${coll}/`)).map(([, d]) => structuredClone(d) as T),
    tx: async (run) => {
      const writes: (() => void)[] = []
      const result = await run({
        get,
        put: (coll, doc) => {
          const copy = structuredClone(doc)
          writes.push(() => docs.set(key(coll, doc.id), copy))
        },
        del: (coll, id) => writes.push(() => docs.delete(key(coll, id))),
      })
      writes.forEach((w) => w())
      return result
    },
  }
}

const DOCS = 'docs'
let opened: Promise<IDBDatabase> | null = null

const failed = (): ApiError => new ApiError(0, 'STORAGE', "This browser couldn't save or read your interviews.",
  'Leave private browsing, or free some space for this site, then try again.')

function openDb(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('neurocv', 1)
    req.onupgradeneeded = () => req.result.createObjectStore(DOCS)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      // Another tab may need to upgrade the database, or the browser may close it: reopen on the next call.
      db.onversionchange = () => db.close()
      db.onclose = () => { opened = null }
      resolve(db)
    }
  }).catch((e: unknown) => {
    opened = null
    throw e
  })
  return opened
}

const result = <T>(req: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})

/** Keeps one profile's documents in this browser's IndexedDB. */
export function browserStore(profile: string): DocStore {
  async function within<T>(mode: IDBTransactionMode, run: (docs: IDBObjectStore) => Promise<T>): Promise<T> {
    let tx: IDBTransaction | undefined
    try {
      tx = (await openDb()).transaction(DOCS, mode)
      const done = new Promise<void>((resolve, reject) => {
        tx!.oncomplete = () => resolve()
        tx!.onabort = () => reject(tx!.error)
      })
      done.catch(() => undefined) // handled below, or replaced by the error that caused it
      const value = await run(tx.objectStore(DOCS))
      await done
      return value
    } catch (e) {
      try {
        tx?.abort()
      } catch {
        /* already finished */
      }
      if (e instanceof ApiError) throw e
      if (e instanceof DOMException || e === null || e === undefined) throw failed()
      throw e
    }
  }
  const read = <T extends Doc>(docs: IDBObjectStore, coll: Collection, id: string) =>
    result(docs.get([profile, coll, id]) as IDBRequest<T | undefined>)
  return {
    get: (coll, id) => within('readonly', (docs) => read(docs, coll, id)),
    // Arrays sort after text, so this range covers every id in the collection.
    all: <T extends Doc>(coll: Collection) => within('readonly', (docs) =>
      result(docs.getAll(IDBKeyRange.bound([profile, coll], [profile, coll, []])) as IDBRequest<T[]>)),
    tx: (run) => within('readwrite', (docs) => run({
      get: (coll, id) => read(docs, coll, id),
      put: (coll, doc) => { docs.put(doc, [profile, coll, doc.id]) },
      del: (coll, id) => { docs.delete([profile, coll, id]) },
    })),
  }
}
