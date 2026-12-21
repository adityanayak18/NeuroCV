/// <reference types="vite/client" />

/** Set by vite.config.ts. */
declare const __APP_VERSION__: string
/** Google's sign-in and database addresses. Empty except in the online edition. */
declare const __ACCOUNT_ORIGINS__: string[]

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY: string
  readonly VITE_FIREBASE_AUTH_DOMAIN: string
  readonly VITE_FIREBASE_PROJECT_ID: string
  readonly VITE_FIREBASE_APP_ID: string
  readonly VITE_FIREBASE_EMULATORS?: string
  readonly VITE_CONTACT_EMAIL: string
}
