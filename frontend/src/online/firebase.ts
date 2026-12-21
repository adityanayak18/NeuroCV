/** Google sign-in (Firebase Authentication) and the database (Firestore). Only the online edition loads this file. */
import { initializeApp } from 'firebase/app'
import {
  connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signOut, type Auth, type PopupRedirectResolver, type User,
} from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore/lite'
import { clearPrivateStore } from '../lib/storage'

const env = import.meta.env
/** Free local copies of Google's services, for tests. */
const TESTING = env.VITE_FIREBASE_EMULATORS === '1'

// These identify the project; they are not secrets. What protects the data is hosting/firestore.rules.
const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID,
})

export const db = getFirestore(app)
if (TESTING) connectFirestoreEmulator(db, '127.0.0.1', 8080)

let auth: Auth | null = null
/**
 * Only the sign-in page passes `popup`: it lets Firebase load Google's scripts. Every other page runs without any
 * outside script (see hosting headers in vite.config.ts).
 */
export function getAuth(popup?: PopupRedirectResolver): Auth {
  if (!auth) {
    auth = initializeAuth(app, { persistence: indexedDBLocalPersistence, popupRedirectResolver: popup })
    if (TESTING) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  }
  return auth
}

/** The signed-in person, or null. Waits until the browser's saved sign-in has been read. */
export async function currentUser(): Promise<User | null> {
  const a = getAuth()
  await a.authStateReady()
  return a.currentUser
}

/** Runs when the person signs out, including in another tab. */
export const onSignedOut = (run: () => void): (() => void) => onAuthStateChanged(getAuth(), (user) => { if (!user) run() })

/** Signs out and removes unsent drafts, so the next person at this computer finds nothing. */
export async function leave(): Promise<void> {
  clearPrivateStore()
  await signOut(getAuth())
  window.location.assign('/signin')
}
