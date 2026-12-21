/**
 * Same-origin network guard. NeuroCV's browser code only ever talks to its own server, so any request to another
 * origin is a leak by definition. The online edition names its two exceptions, Google sign-in and the database, in main.tsx. The known case: @mediapipe/tasks-vision 1.3.0 has a built-in
 * usage logger that POSTs task statistics to Google every minute. This guard blocks such requests in
 * the page and in workers. The backend's `Content-Security-Policy: connect-src 'self'` header enforces the
 * same rule at the browser level; this covers the Vite dev server, which doesn't send that header.
 */
export const blocked: string[] = []

/** Record a blocked off-device request (from this scope or reported by a worker) for Diagnostics. */
export function recordBlocked(url: string): void {
  if (blocked.length < 50) blocked.push(url)
  console.info(`[NeuroCV] Blocked an off-device request: ${url}`)
}

type Scope = {
  location: { origin: string; href: string }
  fetch?: typeof fetch
  XMLHttpRequest?: typeof XMLHttpRequest
  navigator?: { sendBeacon?: (url: string | URL, data?: BodyInit | null) => boolean }
  __neurocvGuard?: boolean
}

export function isSameOrigin(url: string | URL, scope: Scope, allowed: readonly string[] = []): boolean {
  try {
    const u = new URL(String(url), scope.location.href)
    return u.origin === scope.location.origin || allowed.includes(u.origin) || u.protocol === 'blob:' || u.protocol === 'data:'
  } catch {
    return false
  }
}

export function installNetworkGuard(scope: Scope = globalThis as unknown as Scope, onBlock: (url: string) => void = recordBlocked,
  allowed: readonly string[] = []): void {
  if (scope.__neurocvGuard) return
  scope.__neurocvGuard = true
  const deny = (url: string) => onBlock(url)

  const realFetch = scope.fetch?.bind(scope)
  if (realFetch) {
    scope.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      if (!isSameOrigin(url, scope, allowed)) {
        deny(url)
        return Promise.reject(new TypeError('NeuroCV blocked a request to another origin (privacy guard).'))
      }
      return realFetch(input, init)
    }) as typeof fetch
  }

  const XHR = scope.XMLHttpRequest
  if (XHR) {
    const open = XHR.prototype.open
    XHR.prototype.open = function guardedOpen(this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      if (!isSameOrigin(url, scope, allowed)) {
        deny(String(url))
        throw new TypeError('NeuroCV blocked a request to another origin (privacy guard).')
      }
      return (open as (...a: unknown[]) => void).call(this, method, url, ...rest)
    } as typeof XHR.prototype.open
  }

  const nav = scope.navigator
  if (nav?.sendBeacon) {
    const beacon = nav.sendBeacon.bind(nav)
    nav.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      if (!isSameOrigin(url, scope, allowed)) { deny(String(url)); return false }
      return beacon(url, data)
    }
  }
}
