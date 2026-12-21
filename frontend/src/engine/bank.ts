/** The question bank, and questions built from facts the person confirmed. Port of services/bank/__init__.py. */
import type { QuestionMode, RoleKey } from '../lib/types'
import data from './bank.json'
import { collapse, head, rx, sha1 } from './py'
import { RULES } from './rules'

export interface Question {
  id: string
  pool: string
  mode: QuestionMode
  difficulty: number
  prompt: string
  competencies: string[]
  concepts: { id: string; label: string; keywords: string[]; alternatives: string[] }[]
  misconceptions: { phrases: string[]; note: string }[]
  /** `target` is a concept id, or a dimension such as "tradeoffs" or "result". */
  probes: { target: string; text: string }[]
  hints: string[]
  outline: string
  alternatives: string[]
  skip_dims: string[]
}
/** One place in an interview. Questions built from a resume aren't in the bank, so they travel with the interview. */
export interface OrderEntry {
  qid: string
  mode: QuestionMode
  snapshot: Question | null
}

export const BANK_VERSION = data.version
export const QUESTIONS = new Map((data.questions as Question[]).map((q) => [q.id, q]))

export function candidates(role: RoleKey, mode: QuestionMode): Question[] {
  const all = [...QUESTIONS.values()]
  if (mode === 'behavioral') return all.filter((q) => q.pool === 'shared')
  return RULES.role_pools[role][mode].flatMap((pool) => all.filter((q) => q.pool === pool && q.mode === mode))
}

export function questionFor(entry: OrderEntry): Question {
  const q = QUESTIONS.get(entry.qid) ?? entry.snapshot
  if (!q) throw new Error(`Unknown question ${entry.qid}`)
  return q
}

/** What each grade from 0 to 4 means for this question. */
export function anchors(q: Question): Record<string, string> {
  const labels = q.concepts.map((c) => c.label)
  const joined = labels.join(', ')
  if (q.mode === 'technical') {
    return {
      0: 'No relevant answer, or only restates the question.',
      1: `Touches the topic but misses core ideas such as ${labels[0]}.`,
      2: `Covers some of: ${joined}; reasoning or trade-offs are thin.`,
      3: 'Covers most expected concepts with clear reasoning; limited trade-offs.',
      4: `Correctly explains ${joined} with reasoning, trade-offs and edge cases.`,
    }
  }
  if (q.mode === 'behavioral') {
    return {
      0: 'No relevant example.',
      1: 'Generic statement without a specific situation or personal action.',
      2: 'A real situation but vague personal actions or no result.',
      3: 'Clear situation, task and personal actions with an outcome.',
      4: 'Specific STAR story with personal actions, a measurable or observable result and reflection.',
    }
  }
  return {
    0: 'No relevant design.',
    1: 'Lists components without requirements or reasoning.',
    2: `Some structure; touches ${labels[0]} but few alternatives or failure modes.`,
    3: 'Clarifies requirements, proposes a coherent structure and discusses some trade-offs.',
    4: `Clarifies requirements, covers ${joined}, compares alternatives and handles failures.`,
  }
}

// ------------------------------------------------- questions from confirmed facts

const UNSAFE = rx("[^<w><s>.,+#/&()'\\-]", 'g')

/** Strips unusual characters so a confirmed fact can be quoted inside a question as plain data. */
export const cleanFact = (text: string, limit = 80): string =>
  head(collapse(text).replace(UNSAFE, ''), limit).replace(/^[ .,-]+|[ .,-]+$/g, '')

export type FactKind = 'skill' | 'project' | 'requirement'

const slug = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)

function build(q: Pick<Question, 'id' | 'pool' | 'mode' | 'prompt' | 'hints' | 'outline' | 'competencies'>,
  concepts: [label: string, keywords: string][], probe: [target: string, text: string]): Question {
  const cs = concepts.map(([label, keywords]) => ({ id: slug(label), label, keywords: keywords.split('|'), alternatives: [] }))
  const target = cs.some((c) => c.id === slug(probe[0])) ? slug(probe[0]) : probe[0]
  return { ...q, difficulty: 2, concepts: cs, misconceptions: [], probes: [{ target, text: probe[1] }], alternatives: [], skip_dims: [] }
}

/** Builds a question from one fact the person confirmed. The fact is only quoted, never expanded into claims about them. */
export function personalisedQuestion(kind: FactKind, value: string): Question {
  const v = cleanFact(value)
  const hash = sha1(v.toLowerCase()).slice(0, 10)
  if (kind === 'skill') {
    return build({
      id: `ctx-skill-${hash}`, pool: 'general', mode: 'technical',
      prompt: `You listed ${v} in your background. Describe a specific problem you worked on with ${v}, how you approached it, and what you would do differently now.`,
      hints: ['Choose one concrete example, not a summary of the skill.', 'Explain why you chose that approach.'],
      outline: `Name the problem you used ${v} for, the approach and why, an alternative you considered, how you verified it worked, and what you would change now.`,
      competencies: [v, 'Applied reasoning'],
    }, [['Specific problem', 'problem|bug|task|requirement|needed to'],
      ['Approach and reasoning', 'approach|because|decided|chose|so that|steps'],
      ['Alternatives considered', 'alternative|instead|option|trade-off|tradeoff|compared'],
      ['Outcome or verification', 'result|tested|measured|verified|worked|outcome']],
    ['Alternatives considered', `What alternative to your approach with ${v} did you consider, and why did you reject it?`])
  }
  if (kind === 'project') {
    return build({
      id: `ctx-project-${hash}`, pool: 'shared', mode: 'behavioral',
      prompt: `Walk me through your project "${v}". What was your specific contribution and the hardest decision you made?`,
      hints: ["Separate your work from the team's.", 'Describe one decision and its alternatives.'],
      outline: 'Context of the project, your role, the hardest decision with the options you weighed, the outcome, and reflection.',
      competencies: ['Ownership', 'Decision making'],
    }, [['Personal contribution', 'i built|i designed|i wrote|i led|my part|i implemented|i was responsible'],
      ['Key decision', 'decided|chose|trade-off|tradeoff|instead'],
      ['Outcome', 'result|outcome|impact|users|learned']],
    ['result', 'What was the outcome of that project, and how did you measure it?'])
  }
  return build({
    id: `ctx-req-${hash}`, pool: 'shared', mode: 'behavioral',
    prompt: `This role asks for ${v}. Tell me about a time you applied it. If you have not yet, explain how you would build that capability in your first months.`,
    hints: ['Be honest about your level of experience.', 'Give concrete actions, not general enthusiasm.'],
    outline: 'Either a specific STAR example of applying the requirement, or an honest, concrete learning plan with milestones and how you would show progress.',
    competencies: [v, 'Role fit'],
  }, [['Relevant example or plan', 'when i|i used|i applied|i would|plan|first'],
    ['Concrete actions', 'i built|i learned|i practiced|i practised|i set up|i would start'],
    ['Evidence of outcome', 'result|outcome|measure|feedback|deliver']],
  ['action', 'What exactly did you do, step by step?'])
}
