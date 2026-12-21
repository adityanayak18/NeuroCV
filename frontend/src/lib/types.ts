export type RoleKey = 'software_engineering' | 'ai_ml' | 'data_science' | 'product' | 'behavioral_hr' | 'custom'
export type Seniority = 'intern' | 'junior' | 'mid' | 'senior'
export type ModeKey = 'technical' | 'behavioral' | 'design' | 'mixed'
export type QuestionMode = 'technical' | 'behavioral' | 'design'
export type Difficulty = 'easy' | 'standard' | 'hard'
export type Practice = 'guided' | 'simulation'

export interface SessionConfig {
  role: RoleKey
  custom_role_title?: string | null
  seniority: Seniority
  mode: ModeKey
  difficulty: Difficulty
  length: 3 | 5 | 8
  practice: Practice
  use_context: boolean
  followups: boolean
  show_timer: boolean
}

export interface DimScore {
  key: string
  label: string
  weight: number
  score: number
  note: string
}

export interface Evaluation {
  question_id: string
  mode: QuestionMode
  rubric_version: string
  status: 'assessed' | 'skipped' | 'empty' | 'unassessable'
  score: number | null
  dims: DimScore[]
  concepts_hit: string[]
  concepts_missing: string[]
  misconceptions: string[]
  flags: string[]
  evidence: { excerpt: string; start: number; truncated: boolean } | null
  worked: string
  gap: string
  fix: string
  improved_example: string
  word_count: number
  combined_with_followup?: boolean
}

/** Speech from the local voice service. `visemes` is [start seconds, mouth-shape index] in time order. */
export interface SpeechClip {
  sample_rate: number
  seconds: number
  visemes: [number, number][]
  audio: string
}

export interface Turn {
  id: string
  position: number
  kind: 'primary' | 'followup'
  parent_turn_id: string | null
  question_id: string
  prompt: string
  mode: QuestionMode
  status: 'pending' | 'asked' | 'answered' | 'skipped'
  answer_text: string | null
  draft_text: string | null
  draft_revision: number
  hints_used: number
  hints: string[]
  hints_available: number
  competencies: string[]
  evaluation: Evaluation | null
  asked_at: string | null
  answered_at: string | null
}

export interface SessionView {
  id: string
  title: string
  status: 'active' | 'paused' | 'completed'
  config: SessionConfig
  planned: number
  current_index: number
  current_turn_id: string | null
  followups_used: number
  max_followups: number
  all_answered: boolean
  has_report: boolean
  rubric_version: string
  bank_version: string
  elapsed_ms: number
  created_at: string
  updated_at: string
  turns: Turn[]
}

export interface ReportQuestion {
  ref: string
  turn_id: string
  question_id: string
  prompt: string
  mode: QuestionMode
  competencies: string[]
  status: 'answered' | 'skipped' | 'not_reached'
  answer: string | null
  hints_used: number
  elapsed_ms: number | null
  evaluation: Evaluation | null
  anchors: Record<string, string>
  followup: { ref: string; turn_id: string; prompt: string; status: string; answer: string | null } | null
}

export interface DimensionSummary {
  key: string
  label: string
  average: number
  samples: number
}

export interface PresenceBucket {
  turn_id: string
  turn_label: string
  start_ms: number
  duration_ms: number
  metrics: Record<string, number | null>
}

export interface Report {
  schema_version: number
  rubric_version: string
  bank_version: string
  generated_at: string
  source: string
  session: {
    id: string
    title: string
    role: RoleKey
    role_label: string
    seniority: Seniority
    mode: ModeKey
    difficulty: Difficulty
    practice: Practice
    length: number
    created_at: string
    duration_ms: number
  }
  summary: {
    overall: number | null
    status: 'complete' | 'incomplete'
    planned: number
    reached: number
    assessed: number
    skipped: number
    /** Answered but too short or not in English (older reports lack it). */
    unassessed?: number
    not_reached: number
    coverage: number
    minimum_for_estimate: number
    dimensions: DimensionSummary[]
    rubric_version: string
    label: string
  }
  strengths: string[]
  improvements: { key: string; label: string; average: number; action: string; evidence_ref: string | null }[]
  next_action: { title: string; detail: string; setup: Partial<SessionConfig> }
  questions: ReportQuestion[]
  timeline: { t_ms: number | null; event: string; ref: string }[]
  presence: {
    available: boolean
    reason?: string
    coverage?: number
    samples?: number
    metrics?: Record<string, number | null>
    tips?: string[]
    disclaimer?: string
    pace: { words_per_minute: number; answers_measured: number; note: string } | null
    buckets: PresenceBucket[]
  }
  rubric: Record<string, { title: string; dimensions: { key: string; label: string; weight: number; anchors: string[] }[] }>
  limits: string
}

export interface Enrichment {
  items: { ref: string; quote: string; advice: string }[]
  source: string
}

export interface ReportResponse {
  report: Report
  enrichment: Enrichment | null
  status: string
}

export interface HistoryItem {
  id: string
  title: string
  status: string
  created_at: string
  role: RoleKey
  mode: ModeKey
  practice: Practice
  length: number
  rubric_version: string
  report_status: 'complete' | 'incomplete' | null
  overall: number | null
}

export interface ProgressPoint {
  session_id: string
  title: string
  date: string
  mode: ModeKey
  overall: number | null
  status: string
  rubric_version: string
  dimensions: Record<string, number>
}

export interface CompareResult {
  a: { id: string; title: string; date: string; overall: number | null; status: string; rubric_version: string; mode: string }
  b: { id: string; title: string; date: string; overall: number | null; status: string; rubric_version: string; mode: string }
  overall_delta: number | null
  dimensions: { key: string; label: string; a: number | null; b: number | null; delta: number | null }[]
  warnings: string[]
}

export interface ProfileContext {
  target_role: string
  skills: string[]
  projects: { name: string; summary: string }[]
  jd_requirements: string[]
  confirmed: boolean
}

export interface Extraction {
  kind: 'resume' | 'jd'
  skills: string[]
  projects: { name: string; summary: string }[]
  requirements: string[]
  warnings: string[]
  characters: number
  meta: Record<string, unknown>
}

export interface ServerSettings {
  processing_mode: 'local' | 'local_llm' | 'cloud'
  cloud_consent: { granted: boolean; categories: string[]; granted_at: string | null }
  personalised_cache: boolean
  presence_metrics_consent: boolean
}

export interface Capabilities {
  policy: { tier: string; build_scope: string; enabled: string[]; future_boundaries: string[] }
  processing_mode: ServerSettings['processing_mode']
  active_feedback_source: string
  providers: { name: string; model: string; local: boolean; available: boolean; detail: string }[]
  ollama_enabled: boolean
  gemini_configured: boolean
  rubric_version: string
  bank_version: string
  roles: Record<RoleKey, string>
  limits: { max_upload_bytes: number; max_pdf_pages: number; max_answer_chars: number }
}

export interface Citation {
  ref: string
  label: string
  session_id: string | null
  turn_id: string | null
}

export interface CoachAction {
  type: string
  label: string
  turn_ref?: string
  setup?: Partial<SessionConfig>
}

export interface CoachMessage {
  id: string
  role: 'user' | 'coach'
  content: string
  source: string
  created_at: string
  citations: Citation[]
  actions: CoachAction[]
}

export interface CoachThread {
  id: string
  title: string
  session_ids: string[]
  updated_at?: string
  messages?: CoachMessage[]
}

export interface TelemetryMetrics {
  samples: number
  valid_samples: number
  face_present_ratio: number | null
  centered_ratio: number | null
  lighting_ok_ratio: number | null
  facing_camera_ratio: number | null
  movement_level: number | null
  mic_active_ratio: number | null
}
