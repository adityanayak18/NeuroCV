import type { SessionConfig } from './types'
import { readStore, writeStore } from './storage'

export const DEFAULT_CONFIG: SessionConfig = {
  role: 'software_engineering',
  custom_role_title: null,
  seniority: 'junior',
  mode: 'technical',
  difficulty: 'standard',
  length: 3,
  practice: 'guided',
  use_context: false,
  followups: true,
  show_timer: true,
}

const LAST = 'neurocv.lastConfig'

export function lastConfig(): SessionConfig {
  return { ...DEFAULT_CONFIG, ...readStore<Partial<SessionConfig>>(LAST, {}) }
}

export function rememberConfig(c: SessionConfig): void {
  writeStore(LAST, c)
}

/** Merge a partial setup (e.g. a report's next action) onto valid defaults. */
export function mergeConfig(base: SessionConfig, partial: Partial<SessionConfig> | undefined): SessionConfig {
  const c = { ...base, ...(partial ?? {}) } as SessionConfig
  if (![3, 5, 8].includes(c.length)) c.length = 3
  if (c.role !== 'custom') c.custom_role_title = null
  return c
}
