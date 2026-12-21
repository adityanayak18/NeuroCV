/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const API = process.env.NEUROCV_API ?? 'http://127.0.0.1:8000'

/** What the Python server sends (backend/neurocv/main.py). A host for the browser-only version must send the same. */
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  'Content-Security-Policy': "connect-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; "
    + "worker-src 'self' blob:",
  // Cross-origin isolation, so the on-device speech model can use several threads.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// `--mode browser` builds the version that needs no server, so it has no API to forward to.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0') },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: mode === 'browser' ? undefined : { '/api': { target: API, changeOrigin: false } },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    ...(mode === 'browser' ? { headers: SECURITY_HEADERS } : { proxy: { '/api': { target: API } } }),
  },
  // Classic (IIFE) workers so MediaPipe's loader can use importScripts inside the worker.
  worker: { format: 'iife' },
  build: {
    outDir: mode === 'browser' ? 'dist-browser' : 'dist',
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
}))
