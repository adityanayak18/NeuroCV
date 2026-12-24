// Tries to read, change and flood other people's data. Every attack must fail.
import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

const SES = 'ses_' + 'a'.repeat(20)
const rules = readFileSync('firestore.rules', 'utf8')
let env

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-neurocv', firestore: { rules, host: '127.0.0.1', port: 8080 } })
})
afterAll(() => env.cleanup())
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'config/access'), { emails: ['maya@example.com', 'omar@example.com'] })
    await setDoc(doc(c.firestore(), 'users/omar/sessions', SES), { json: '{"secret":"answer"}', at: serverTimestamp() })
  })
})

const google = (email, more = {}) => ({ email, email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...more })
const as = (uid, token) => env.authenticatedContext(uid, token).firestore()
const maya = () => as('maya', google('maya@example.com'))
const good = () => ({ json: '{}', at: serverTimestamp() })

describe('your own data', () => {
  it('can be saved, read, listed, changed and deleted', async () => {
    const db = maya()
    const mine = doc(db, 'users/maya/sessions', SES)
    await assertSucceeds(getDoc(mine)) // not there yet
    await assertSucceeds(setDoc(mine, good()))
    await assertSucceeds(setDoc(mine, { gz: Bytes.fromUint8Array(new Uint8Array(1000)), at: serverTimestamp() }))
    await assertSucceeds(getDoc(mine))
    await assertSucceeds(getDocs(collection(db, 'users/maya/sessions')))
    await assertSucceeds(deleteDoc(mine))
    for (const id of ['me', 'index', 'consent']) await assertSucceeds(setDoc(doc(db, 'users/maya/app', id), good()))
  })
  it('accepts an address on the list whatever its capital letters', () =>
    assertSucceeds(setDoc(doc(as('maya', google('Maya@Example.com')), 'users/maya/app/me'), good())))
})

describe("someone else's data", () => {
  it('cannot be read, listed, changed or deleted', async () => {
    const theirs = doc(maya(), 'users/omar/sessions', SES)
    await assertFails(getDoc(theirs))
    await assertFails(getDocs(collection(maya(), 'users/omar/sessions')))
    await assertFails(setDoc(theirs, good()))
    await assertFails(updateDoc(theirs, good()))
    await assertFails(deleteDoc(theirs))
    await assertFails(setDoc(doc(maya(), 'users/omar/app/me'), good()))
  })
  it('cannot be searched across people', async () => {
    for (const c of ['sessions', 'reports', 'app', 'threads', 'telemetry']) await assertFails(getDocs(collectionGroup(maya(), c)))
    await assertFails(getDocs(collection(maya(), 'users')))
  })
})

describe('who gets in', () => {
  const tryAs = async (db, uid) => {
    await assertFails(getDoc(doc(db, `users/${uid}/app/me`)))
    await assertFails(setDoc(doc(db, `users/${uid}/app/me`), good()))
  }
  it('anyone with a confirmed Google account, on the list or not', () =>
    assertSucceeds(setDoc(doc(as('eve', google('eve@example.com')), 'users/eve/app/me'), good())))
  it('even when the list is missing', async () => {
    await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), 'config/access')))
    await assertSucceeds(setDoc(doc(as('eve', google('eve@example.com')), 'users/eve/app/me'), good()))
  })
  it('nobody without signing in', () => tryAs(env.unauthenticatedContext().firestore(), 'maya'))
  it('nobody with an unconfirmed address', () => tryAs(as('eve', google('maya@example.com', { email_verified: false })), 'eve'))
  it('nobody who signs in another way', () => tryAs(as('eve', google('maya@example.com', { firebase: { sign_in_provider: 'password' } })), 'eve'))
  it('nobody without an address', () => tryAs(as('eve', { firebase: { sign_in_provider: 'anonymous' } }), 'eve'))
  it('and nobody can see or change the list', async () => {
    await assertFails(getDoc(doc(maya(), 'config/access')))
    await assertFails(setDoc(doc(maya(), 'config/access'), { emails: ['eve@example.com'] }))
  })
})

describe('misuse of your own space', () => {
  it.each([
    ['a text that is too long', () => ({ json: 'x'.repeat(100_001), at: serverTimestamp() })],
    ['a file that is too large', () => ({ gz: Bytes.fromUint8Array(new Uint8Array(700_001)), at: serverTimestamp() })],
    ['extra fields', () => ({ ...good(), admin: true })],
    ['both forms at once', () => ({ ...good(), gz: Bytes.fromUint8Array(new Uint8Array(1)) })],
    ['neither form', () => ({ at: serverTimestamp() })],
    ['the wrong type', () => ({ json: { a: 1 }, at: serverTimestamp() })],
    ['a made-up time', () => ({ json: '{}', at: Timestamp.fromMillis(0) })],
    ['no time', () => ({ json: '{}' })],
  ])('refuses %s', (_, data) => assertFails(setDoc(doc(maya(), 'users/maya/sessions', SES), data())))
  it('refuses other collections, names and deeper levels', async () => {
    await assertFails(setDoc(doc(maya(), 'users/maya/files/me'), good()))
    await assertFails(setDoc(doc(maya(), 'users/maya/sessions', 'A strange name'), good()))
    await assertFails(setDoc(doc(maya(), 'users/maya/sessions', 'x'.repeat(30) + '_1'), good()))
    await assertFails(setDoc(doc(maya(), `users/maya/sessions/${SES}/more/me`), good()))
    await assertFails(setDoc(doc(maya(), 'users/maya'), { a: 1 }))
    await assertFails(setDoc(doc(maya(), 'anything/else'), { a: 1 }))
  })
})
