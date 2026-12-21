import type { Capabilities, Difficulty, QuestionMode, RoleKey, Seniority } from '../lib/types'
import { SERVERLESS } from '../lib/edition'
import data from './rules.json'

export interface Rubric {
  title: string
  dimensions: { key: string; label: string; weight: number; anchors: string[] }[]
}

interface Typed {
  rubrics: Record<QuestionMode, Rubric>
  fixes: Record<string, string>
  worked: Record<string, string>
  generic_probes: Record<string, string>
  seniority_target: Record<Seniority, number>
  diff_shift: Record<Difficulty, number>
  role_labels: Record<RoleKey, string>
  role_pools: Record<RoleKey, Record<'technical' | 'design', string[]>>
  policy: Capabilities['policy']
}

/** Every word list, weight and message, exported from Python by backend/tools/export_engine.py. Don't edit the JSON. */
export const RULES = data as unknown as Omit<typeof data, keyof Typed> & Typed

export const MODES = Object.keys(RULES.rubrics) as QuestionMode[]
/** What the coach can do. Without a server there is no optional model to mention. */
export const COACH_CAPABILITY = SERVERLESS ? RULES.coach_capability.replace(/ Free-form conversation needs[\s\S]*$/, '').replace('Local coach', 'Coach') : RULES.coach_capability
/** The interview mode that a scoring dimension belongs to. */
export const modeOf = (key: string): QuestionMode | undefined =>
  MODES.find((m) => RULES.rubrics[m].dimensions.some((d) => d.key === key))
