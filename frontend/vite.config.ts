/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { accountOrigins, dropUnusedEngine, hosting, type Online } from './hosting.ts'

const API = process.env.NEUROCV_API ?? 'http://127.0.0.1:8000'

/**
 * Settings of the online edition (docs/GO_LIVE.md): from frontend/.env.online.local on your PC, or from the
 * variables of the Cloudflare Pages project when Cloudflare builds from GitHub. The build stops when one is missing.
 */
function onlineSettings(): Online {
  const env = loadEnv('online', import.meta.dirname, 'VITE_')
  const missing = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID', 'VITE_CONTACT_EMAIL'].filter((k) => !env[k])
  if (missing.length) {
    throw new Error(`Missing settings: ${missing.join(', ')}. Add them to frontend/.env.online.local, or as variables of the Cloudflare Pages project (see docs/GO_LIVE.md).`)
  }
  return { authDomain: env.VITE_FIREBASE_AUTH_DOMAIN!, emulators: env.VITE_FIREBASE_EMULATORS === '1', listed: env.VITE_LISTED === '1' }
}

// Editions: see src/lib/edition.ts. `browser` and `online` need no server, so they have no API to forward to.
export default defineConfig(({ mode, command, isPreview }) => {
  const serverless = mode === 'browser' || mode === 'online'
  const online = mode === 'online' && !isPreview ? onlineSettings() : null
  const outDir = process.env.NEUROCV_OUT ?? (serverless ? `dist-${mode}` : 'dist')
  return {
    plugins: [react(), tailwindcss(), dropUnusedEngine(), serverless && command === 'build' && hosting(online, outDir, 'recordings')],
    define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0'), __ACCOUNT_ORIGINS__: JSON.stringify(accountOrigins(online)) },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: serverless ? undefined : { '/api': { target: API, changeOrigin: false } },
    },
    preview: { host: '127.0.0.1', port: 4173, proxy: { '/api': { target: API } } },
    // Classic (IIFE) workers so MediaPipe's loader can use importScripts inside the worker.
    worker: { format: 'iife' },
    build: {
      outDir,
      license: serverless ? { fileName: 'licenses.md' } : false,
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three') || id.includes('@react-three')) return 'three'
            if (id.includes('@mediapipe')) return 'vision'
            return undefined
          },
        },
      },
    },
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: 'ui', environment: 'jsdom', globals: true, setupFiles: ['./src/test/setup.ts'], include: ['src/**/*.test.{ts,tsx}'], css: false,
          },
        },
        // The browser engine against recorded results of the Python one.
        { extends: true, test: { name: 'parity', environment: 'node', include: ['parity/**/*.test.ts'], testTimeout: 60_000 } },
      ],
    },
  }
})
