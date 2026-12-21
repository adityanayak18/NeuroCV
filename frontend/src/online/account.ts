/** What the online edition keeps about a person besides their interviews. */
import { createLocalApi } from '../engine/local'
import { chance } from '../engine/selection'
import type { Collection, Doc, DocStore } from '../engine/store'
import type { Api } from '../lib/api'
import { ApiError } from '../lib/errors'
import { cloudStore } from './cloudStore'
import { TERMS_VERSION } from './config'
import { currentUser } from './firebase'

interface Consent extends Doc { version: string; at: string; adult: true }

const stores = new Map<string, DocStore>()
const storeOf = (uid: string): DocStore => {
  let s = stores.get(uid)
  if (!s) stores.set(uid, (s = cloudStore(uid)))
  return s
}

let uid = ''
export async function open(): Promise<string> {
  const user = await currentUser()
  if (!user) throw new ApiError(401, 'SIGNED_OUT', 'You’re signed out.', 'Sign in again to continue. Your typed text is kept.')
  uid = user.uid
  return uid
}

export const hasConsent = async (): Promise<boolean> =>
  (await storeOf(await open()).get<Consent>('app', 'consent'))?.version === TERMS_VERSION
export const giveConsent = async (): Promise<void> =>
  storeOf(await open()).tx(async (t) => t.put('app', { id: 'consent', version: TERMS_VERSION, at: new Date().toISOString(), adult: true } as Consent))

const local = createLocalApi({
  now: Date.now,
  id: (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`,
  rng: () => chance,
  store: storeOf,
  profile: () => uid,
  setProfile: () => undefined,
  account: true,
  localDrafts: true,
})
/** The same calls as every other edition, on the signed-in person's documents. */
export const browserApi = new Proxy(local, {
  get: (target, name: keyof Api) => async (...args: unknown[]) => {
    await open()
    return (target[name] as (...a: unknown[]) => unknown)(...args)
  },
})

/** Everything NeuroCV has saved about the person, as one file. */
export async function exportEverything(): Promise<Record<string, unknown>> {
  const store = storeOf(await open())
  const colls: Collection[] = ['app', 'sessions', 'reports', 'telemetry', 'threads']
  const parts = await Promise.all(colls.map(async (c) => [c, await store.all(c)] as const))
  return { format: 'neurocv-account', exported_at: new Date().toISOString(), ...Object.fromEntries(parts) }
}

/** Deletes every document, the consent record last. The sign-in itself is deleted by the caller. */
export async function eraseEverything(): Promise<void> {
  await browserApi.clearAll()
  await storeOf(await open()).tx(async (t) => t.del('app', 'consent'))
}
