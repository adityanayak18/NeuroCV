import type {
  Capabilities,
  CoachMessage,
  CoachThread,
  CompareResult,
  Enrichment,
  Extraction,
  HistoryItem,
  ProfileContext,
  ProgressPoint,
  ReportResponse,
  ServerSettings,
  SessionConfig,
  SessionView,
  SpeechClip,
  TelemetryMetrics,
} from './types'
import { ApiError } from './errors'
import { readStore, writeStore } from './storage'

export { ApiError }
export type Api = typeof server

const BASE = '/api/v1'

export function activeProfile(): string {
  return readStore<string>('neurocv.profile', 'prof_default')
}
export function setActiveProfile(id: string): void {
  writeStore('neurocv.profile', id)
}

async function request<T>(method: string, path: string, body?: unknown, init?: { form?: FormData; signal?: AbortSignal }): Promise<T> {
  const headers: Record<string, string> = { 'X-Profile-Id': activeProfile() }
  let payload: BodyInit | undefined
  if (init?.form) payload = init.form
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let res: Response
  try {
    res = await fetch(BASE + path, { method, headers, body: payload, signal: init?.signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, 'NETWORK', 'The local NeuroCV service is not reachable.',
      'Make sure the backend is running (scripts\\start.ps1), then retry. Your typed text is kept.')
  }
  if (res.ok) {
    const type = res.headers.get('content-type') ?? ''
    return (type.includes('json') ? await res.json() : await res.text()) as T
  }
  let err: { code?: string; message?: string; recovery?: string; details?: { field: string; message: string }[] } = {}
  try {
    err = ((await res.json()) as { error?: typeof err }).error ?? {}
  } catch {
    /* non-JSON error */
  }
  if (res.status === 404 && err.code === 'PROFILE_NOT_FOUND') setActiveProfile('prof_default')
  throw new ApiError(res.status, err.code ?? `HTTP_${res.status}`, err.message ?? 'Something went wrong.',
    err.recovery ?? 'Try again.', err.details ?? [])
}

const server = {
  health: () => request<{ status: string; version: string; schema_version: number; schema_head: number }>('GET', '/health'),
  capabilities: () => request<Capabilities>('GET', '/capabilities'),
  rubrics: () => request<{ version: string; rubrics: Record<string, unknown>; scoring: string }>('GET', '/rubrics'),
  usage: () => request<Record<string, unknown>>('GET', '/usage'),
  settings: () => request<ServerSettings>('GET', '/settings'),
  saveSettings: (s: ServerSettings) => request<ServerSettings>('PUT', '/settings', s),
  profiles: () => request<{ profiles: { id: string; display_name: string; is_default: boolean }[] }>('GET', '/profiles'),
  createProfile: (display_name: string) => request<{ id: string; display_name: string }>('POST', '/profiles', { display_name }),
  context: () => request<ProfileContext>('GET', '/profile/context'),
  saveContext: (c: ProfileContext) => request<ProfileContext>('PUT', '/profile/context', c),
  clearContext: () => request<{ cleared: boolean }>('DELETE', '/profile/context'),
  extract: (kind: 'resume' | 'jd', file: File | null, text: string | null) => {
    const f = new FormData()
    f.set('kind', kind)
    if (file) f.set('file', file)
    if (text) f.set('text_body', text)
    return request<Extraction>('POST', '/documents/extract', undefined, { form: f })
  },
  createSession: (config: SessionConfig, idempotency_key: string) =>
    request<SessionView>('POST', '/sessions', { config, idempotency_key }),
  resumable: () => request<{ session: SessionView | null }>('GET', '/sessions/resumable'),
  session: (id: string) => request<SessionView>('GET', `/sessions/${id}`),
  answer: (id: string, turn: string, body: { text: string; idempotency_key: string; elapsed_ms?: number;
    speech?: { source: 'typed' | 'speech' | 'mixed'; speech_ms?: number | null; spoken_words?: number | null } }) =>
    request<SessionView>('POST', `/sessions/${id}/turns/${turn}/answer`, body),
  skip: (id: string, turn: string, idempotency_key: string) =>
    request<SessionView>('POST', `/sessions/${id}/turns/${turn}/skip`, { idempotency_key }),
  hint: (id: string, turn: string) => request<{ hints: string[] }>('POST', `/sessions/${id}/turns/${turn}/hint`),
  draft: (id: string, turn: string, text: string, revision: number) =>
    request<{ saved: boolean; revision: number }>('PUT', `/sessions/${id}/turns/${turn}/draft`, { text, revision }),
  pause: (id: string) => request<SessionView>('POST', `/sessions/${id}/pause`),
  resume: (id: string) => request<SessionView>('POST', `/sessions/${id}/resume`),
  telemetry: (id: string, turn_id: string, buckets: { start_ms: number; duration_ms: number; metrics: TelemetryMetrics }[]) =>
    request<{ saved: number }>('POST', `/sessions/${id}/telemetry`, { turn_id, buckets }),
  finish: (id: string, idempotency_key: string) => request<ReportResponse>('POST', `/sessions/${id}/finish`, { idempotency_key }),
  report: (id: string) => request<ReportResponse>('GET', `/sessions/${id}/report`),
  enrich: (id: string) =>
    request<{ enrichment: Enrichment | null; source: string; message?: string }>('POST', `/sessions/${id}/report/enrich`),
  exportFile: (id: string, fmt: 'md' | 'json') => request<unknown>('GET', `/sessions/${id}/export.${fmt}`),
  deleteSession: (id: string) => request<{ deleted: Record<string, number> }>('DELETE', `/sessions/${id}`),
  history: (params: Record<string, string | number | undefined>) => {
    const q = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && q.set(k, String(v)))
    return request<{ items: HistoryItem[]; total: number }>('GET', `/history?${q}`)
  },
  progress: () => request<{ points: ProgressPoint[]; rubric_versions: string[]; note: string | null }>('GET', '/progress'),
  compare: (a: string, b: string) => request<CompareResult>('GET', `/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  clearAll: () => request<{ deleted: Record<string, number>; note: string }>('DELETE', '/data'),
  voiceStatus: () => request<{ available: boolean; voices: string[]; shapes: string[]; max_chars: number }>('GET', '/voice'),
  prepareVoice: () => request<{ ready: boolean }>('POST', '/voice/prepare'),
  speech: (text: string, voice: string) => request<SpeechClip>('POST', '/voice/speech', { text, voice }),
  threads: () => request<{ threads: CoachThread[]; capability: string }>('GET', '/coach/threads'),
  createThread: (session_ids: string[], title = 'Coaching') => request<CoachThread>('POST', '/coach/threads', { session_ids, title }),
  thread: (id: string) => request<CoachThread>('GET', `/coach/threads/${id}`),
  deleteThread: (id: string) => request<{ deleted: boolean }>('DELETE', `/coach/threads/${id}`),
  sendCoach: (id: string, body: { text: string; action: string; session_ids?: string[]; turn_ref?: string | null; idempotency_key: string }) =>
    request<{ user: CoachMessage; coach: CoachMessage | null }>('POST', `/coach/threads/${id}/messages`, body),
}

/** Answers every call inside this browser instead of asking the Python server. */
function inBrowser(): Api {
  return new Proxy({}, {
    get: (_, name: keyof Api) => async (...args: unknown[]) => {
      const { browserApi } = await (import.meta.env.MODE === 'online' ? import('../online/account') : import('../engine'))
      return (browserApi[name] as (...a: unknown[]) => unknown)(...args)
    },
  }) as Api
}

export const api: Api = import.meta.env.MODE === 'online' || import.meta.env.MODE === 'browser' ? inBrowser() : server
