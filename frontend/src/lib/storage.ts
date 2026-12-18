/** Browser storage adapter. Wrapped so private windows / blocked storage never break the app. */
export function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeStore(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable: non-critical */
  }
}

export function removeStore(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

/** Remove every NeuroCV key except UI preferences (used by "clear all data"). */
export function clearPrivateStore(): void {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('neurocv.') && k !== 'neurocv.prefs')
      .forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore */
  }
}

export function newKey(prefix: string): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`
  return `${prefix}-${rnd.replace(/[^A-Za-z0-9]/g, '').slice(0, 32)}`
}
