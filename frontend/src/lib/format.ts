import type { ModeKey, RoleKey, Seniority } from './types'

export const ROLE_LABELS: Record<RoleKey, string> = {
  software_engineering: 'Software Engineering',
  ai_ml: 'AI / ML',
  data_science: 'Data Science',
  product: 'Product',
  behavioral_hr: 'Behavioral / HR',
  custom: 'Custom role',
}

export const MODE_LABELS: Record<ModeKey, string> = {
  technical: 'Technical',
  behavioral: 'Behavioral / STAR',
  design: 'System design / Design thinking',
  mixed: 'Mixed',
}

export const SENIORITY_LABELS: Record<Seniority, string> = { intern: 'Intern', junior: 'Junior', mid: 'Mid', senior: 'Senior' }

export function duration(ms: number | null | undefined): string {
  if (ms == null || ms < 0) return '—'
  const s = Math.round(ms / 1000)
  const m = Math.floor(s / 60)
  return m ? `${m}:${String(s % 60).padStart(2, '0')}` : `0:${String(s).padStart(2, '0')}`
}

export function date(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function dateTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function scoreBand(score: number | null | undefined): { label: string; tone: 'ok' | 'accent' | 'warn' | 'muted' } {
  if (score == null) return { label: 'Not enough evidence', tone: 'muted' }
  if (score >= 80) return { label: 'Strong', tone: 'ok' }
  if (score >= 60) return { label: 'Solid', tone: 'accent' }
  if (score >= 40) return { label: 'Developing', tone: 'warn' }
  return { label: 'Early', tone: 'warn' }
}

export function words(text: string): number {
  return (text.trim().match(/\S+/g) ?? []).length
}
