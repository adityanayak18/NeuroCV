/** Builds the report of a finished interview, and its Markdown export. Port of services/reports.py. */
import type { Report, ReportQuestion, SessionConfig } from '../lib/types'
import { anchors } from './bank'
import { elapsedMs, iso, questionOf, turnActiveMs, turnsInOrder, type StoredSession, type StoredTurn, type TelemetryBucket } from './interview'
import { compare, fill, float, round, sum } from './py'
import { modeOf, RULES } from './rules'
import { sessionScore } from './scoring'

const PRESENCE_MIN_COVERAGE = 0.4
const PACE_MIN_SPEECH_MS = 10_000

function speakingPace(turns: StoredTurn[]): Report['presence']['pace'] {
  const samples = turns.flatMap(({ speech }) =>
    speech?.speech_ms && speech.spoken_words && speech.speech_ms >= PACE_MIN_SPEECH_MS ? [speech.spoken_words / (speech.speech_ms / 60000)] : [])
  return samples.length ? {
    words_per_minute: round(sum(samples) / samples.length), answers_measured: samples.length,
    note: 'Measured from speech-recognition timing for spoken answers only.',
  } : null
}

/** Summarises the camera and microphone figures the person agreed to save. Never feeds the score. */
function presence(snaps: TelemetryBucket[], labels: Map<string, string>, turns: StoredTurn[]): Report['presence'] {
  const pace = speakingPace(turns)
  if (!snaps.length) {
    return { available: false, reason: 'No camera or microphone summaries were recorded for this session.', pace, buckets: [] }
  }
  const total = snaps.reduce((n, s) => n + s.metrics.samples, 0)
  const valid = snaps.reduce((n, s) => n + s.metrics.valid_samples, 0)
  const coverage = total ? valid / total : 0
  const average = (key: 'face_present_ratio' | 'centered_ratio' | 'lighting_ok_ratio' | 'facing_camera_ratio' | 'movement_level') => {
    let num = 0
    let den = 0
    for (const { metrics } of snaps) {
      const v = metrics[key]
      if (v !== null && v !== undefined && metrics.valid_samples) {
        num += v * metrics.valid_samples
        den += metrics.valid_samples
      }
    }
    return den ? round(num / den, 2) : null
  }
  const buckets = snaps.map((s) => ({
    turn_id: s.turn_id, turn_label: labels.get(s.turn_id) ?? '?', start_ms: s.start_ms, duration_ms: s.duration_ms, metrics: { ...s.metrics },
  }))
  if (coverage < PRESENCE_MIN_COVERAGE) {
    return { available: false, coverage: round(coverage, 2), pace, buckets,
      reason: `Only ${round(coverage * 100)}% of camera samples were usable — too few for reliable observations.` }
  }
  const metrics = {
    face_visible: average('face_present_ratio'),
    centered_in_frame: average('centered_ratio'),
    lighting_ok: average('lighting_ok_ratio'),
    facing_camera_proxy: average('facing_camera_ratio'),
    movement_level: average('movement_level'),
  }
  const tips: string[] = []
  if (metrics.centered_in_frame !== null && metrics.centered_in_frame < 0.6) {
    tips.push('Your face was off-centre for much of the session. Adjust the camera so your head sits near the middle.')
  }
  if (metrics.lighting_ok !== null && metrics.lighting_ok < 0.6) {
    tips.push('Lighting was often too dark or uneven. Face a window or lamp rather than sitting with light behind you.')
  }
  if (metrics.facing_camera_proxy !== null && metrics.facing_camera_proxy < 0.5) {
    tips.push('Your head was often turned away from the camera (a rough proxy, not eye tracking). '
      + 'Place notes near the camera to keep orientation natural.')
  }
  if (metrics.movement_level !== null && metrics.movement_level > 0.6) {
    tips.push('There was frequent head movement. A stable seated position makes video calls easier to follow.')
  }
  return {
    available: true, coverage: round(coverage, 2), samples: total, metrics, tips, pace, buckets,
    disclaimer: 'Presence observations are rough visual proxies kept separate from answer quality. They never affect the score and do not '
      + 'infer confidence, emotion or suitability.',
  }
}

/** The three dimensions with the most to gain, each with the answer that shows it. */
function improvementsFrom(summary: Report['summary'], questions: ReportQuestion[]): Report['improvements'] {
  const weights = new Map(Object.values(RULES.rubrics).flatMap((r) => r.dimensions.map((d) => [d.key, d.weight] as const)))
  const gain = (d: { key: string; average: number }) => (4 - d.average) * (weights.get(d.key) ?? 10)
  const assessed = questions.filter((q) => q.evaluation?.status === 'assessed')
  return [...summary.dimensions].sort((a, b) => gain(b) - gain(a)).filter((d) => d.average < 3.5).slice(0, 3).map((d) => {
    let worst: { ref: string; score: number } | null = null
    for (const q of assessed) {
      const score = q.evaluation!.dims.find((x) => x.key === d.key)?.score
      if (score !== undefined && (worst === null || score < worst.score)) worst = { ref: q.ref, score }
    }
    // Only answered questions can have "missing" concepts; list the cited question's first so the advice matches its link.
    const cited = assessed.filter((q) => q.ref === worst?.ref)
    const missing = [...new Set([...cited, ...assessed].flatMap((q) => q.evaluation!.concepts_missing))].slice(0, 3).join(', ')
    return { key: d.key, label: d.label, average: d.average, evidence_ref: worst?.ref ?? null,
      action: fill(RULES.fixes[d.key]!, 'missing', missing || 'the expected concepts') }
  })
}

function nextAction(cfg: SessionConfig, summary: Report['summary'], improvements: Report['improvements']): Report['next_action'] {
  const n = summary.unassessed ?? 0
  if (summary.status === 'incomplete' && n) {
    return { title: 'Give fuller answers in English', setup: { ...cfg },
      detail: `${n} answer${n !== 1 ? 's were' : ' was'} too short or not in English, so the local rules couldn't assess ${n !== 1 ? 'them' : 'it'}. `
        + 'A few clear sentences per question are enough for an estimate.' }
  }
  if (summary.status === 'incomplete') {
    return { title: 'Complete more questions for a full estimate', setup: { ...cfg },
      detail: `Answer at least ${summary.minimum_for_estimate} of ${summary.planned} questions to get a practice estimate.` }
  }
  const top = improvements[0]
  if (top) {
    return { title: `Drill: ${top.label}`, detail: top.action, setup: { ...cfg, mode: modeOf(top.key) ?? cfg.mode, length: 3, practice: 'guided' } }
  }
  return { title: 'Raise the difficulty', detail: 'You met the rubric well. Try a harder or longer simulation.',
    setup: { ...cfg, difficulty: cfg.difficulty === 'easy' ? 'standard' : 'hard', practice: 'simulation' } }
}

export function buildReport(s: StoredSession, telemetry: TelemetryBucket[], now: number): Report {
  const turns = turnsInOrder(s)
  const labels = new Map<string, string>()
  const questions = turns.filter((t) => t.kind === 'primary').map((t): ReportQuestion => {
    const q = questionOf(s, t)
    const ref = `Q${t.position + 1}`
    const done = t.status === 'answered' || t.status === 'skipped' ? t.status : null
    const fu = turns.find((x) => x.parent_turn_id === t.id)
    labels.set(t.id, ref)
    if (fu) labels.set(fu.id, `${ref}-F`)
    return {
      ref, turn_id: t.id, question_id: t.question_id, prompt: t.prompt, mode: t.mode, competencies: q.competencies,
      status: done ?? 'not_reached', answer: t.answer_text, hints_used: t.hints_used, elapsed_ms: t.elapsed_ms,
      evaluation: done ? t.evaluation : null, anchors: anchors(q),
      followup: fu ? { ref: `${ref}-F`, turn_id: fu.id, prompt: fu.prompt, status: fu.status, answer: fu.answer_text } : null,
    }
  })
  const summary = sessionScore(questions.flatMap((q) => q.evaluation ?? []), s.order.length)
  const improvements = improvementsFrom(summary, questions)

  // Timeline in active time (as in duration_ms): each finished question takes up its measured span.
  const timeline: Report['timeline'] = []
  let cursor = 0
  for (const t of turns.filter((x) => x.asked_at !== null).sort((a, b) => a.asked_at! - b.asked_at!)) {
    const ref = labels.get(t.id) ?? '?'
    timeline.push({ t_ms: cursor, event: 'asked', ref })
    const spent = turnActiveMs(t)
    if (spent !== null) {
      cursor += spent
      timeline.push({ t_ms: cursor, event: t.status, ref })
    }
  }
  const cfg = s.config
  return {
    schema_version: 1,
    rubric_version: s.rubric_version,
    bank_version: s.bank_version,
    generated_at: iso(now),
    source: 'local-rules',
    session: {
      id: s.id, title: s.title, role: cfg.role, role_label: cfg.custom_role_title || RULES.role_labels[cfg.role], seniority: cfg.seniority,
      mode: cfg.mode, difficulty: cfg.difficulty, practice: cfg.practice, length: s.order.length, created_at: iso(s.created_at),
      duration_ms: elapsedMs(s),
    },
    summary,
    strengths: [...summary.dimensions].sort((a, b) => b.average - a.average).filter((d) => d.average >= 3).slice(0, 3)
      .map((d) => `${d.label} (avg ${float(d.average)}/4 across ${d.samples} answer(s))`),
    improvements,
    next_action: nextAction(cfg, summary, improvements),
    questions,
    timeline,
    presence: presence([...telemetry].sort((a, b) => a.start_ms - b.start_ms), labels, turns),
    rubric: Object.fromEntries([...new Set(questions.map((q) => q.mode))].sort(compare).map((m) => [m, RULES.rubrics[m]])),
    limits: 'Local rules check structure, expected-concept coverage and stated misconceptions. They cannot fully verify open-ended '
      + 'technical correctness. Treat the number as a practice estimate.',
  }
}

// --------------------------------------------------------------------- Markdown

/** Escapes a person's text so it can't add formatting, links or HTML to the exported file. */
const esc = (text: string | null | undefined): string =>
  // eslint-disable-next-line no-control-regex
  (text ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/[\\`*_{}[\]<>#|]/g, '\\$&')
const blockquote = (text: string): string => `> ${esc(text).replaceAll('\n', '\n> ')}`

export function toMarkdown(report: Report): string {
  const { session: s, summary: sm, presence: pr } = report
  const out = [`# NeuroCV interview report — ${esc(s.title)}`, '']
  out.push(`- Date: ${s.created_at.slice(0, 10)}`)
  out.push(`- Role: ${esc(s.role_label)} · ${s.seniority} · ${s.mode} · ${s.difficulty} · ${s.practice}`)
  out.push(`- Practice estimate: **${sm.overall === null ? 'Not enough evidence' : `${float(sm.overall)}/100`}** (${sm.status}) — ${sm.label}`)
  out.push(`- Coverage: ${sm.assessed} assessed, ${sm.skipped} skipped${sm.unassessed ? `, ${sm.unassessed} could not be assessed` : ''}, `
    + `${sm.not_reached} not reached of ${sm.planned}`)
  out.push(`- Rubric ${report.rubric_version} · question bank ${report.bank_version} · report schema ${report.schema_version}`)
  out.push('', '## Next action', `**${esc(report.next_action.title)}** — ${esc(report.next_action.detail)}`, '')
  if (report.strengths.length) out.push('## Strengths', ...report.strengths.map((x) => `- ${esc(x)}`), '')
  if (report.improvements.length) {
    out.push('## Prioritised improvements', ...report.improvements.map((x, i) =>
      `${i + 1}. **${esc(x.label)}** — avg ${float(x.average)}/4${x.evidence_ref ? ` (see ${x.evidence_ref})` : ''}. ${esc(x.action)}`), '')
  }
  if (sm.dimensions.length) {
    out.push('## Skill dimensions', '', '| Dimension | Average (0–4) | Answers |', '|---|---|---|',
      ...sm.dimensions.map((d) => `| ${esc(d.label)} | ${float(d.average)} | ${d.samples} |`), '')
  }
  out.push('## Questions')
  for (const q of report.questions) {
    const ev = q.evaluation
    out.push('', `### ${q.ref}. ${esc(q.prompt)}`, `*${q.mode} · ${ev && ev.score !== null ? `${float(ev.score)}/100` : q.status.replaceAll('_', ' ')}*`, '')
    if (q.answer) out.push('**Your answer**', '', blockquote(q.answer), '')
    if (q.followup?.answer) out.push(`**Follow-up:** ${esc(q.followup.prompt)}`, '', blockquote(q.followup.answer), '')
    if (!ev) continue
    if (ev.evidence) out.push(`- Evidence: “${esc(ev.evidence.excerpt)}”`)
    if (ev.worked) out.push(`- What worked: ${esc(ev.worked)}`)
    if (ev.gap) out.push(`- Gap: ${esc(ev.gap)}`)
    if (ev.fix) out.push(`- Fix: ${esc(ev.fix)}`)
    if (ev.dims.length) out.push(`- Scores: ${ev.dims.map((d) => `${esc(d.label)} ${d.score}/4`).join(', ')}`)
    if (ev.improved_example) out.push('', '**Improved example**', '', esc(ev.improved_example).replaceAll('\\*\\*', '**'))
  }
  out.push('', '## Presence observations (separate from score)')
  if (pr.available) {
    out.push(`Sample coverage ${round(pr.coverage! * 100)}%. ${pr.disclaimer}`)
    for (const [k, v] of Object.entries(pr.metrics ?? {})) if (v !== null) out.push(`- ${k.replaceAll('_', ' ')}: ${round(v * 100)}%`)
    out.push(...(pr.tips ?? []).map((t) => `- Tip: ${esc(t)}`))
  } else {
    out.push(esc(pr.reason ?? 'Not recorded.'))
  }
  if (pr.pace) out.push(`- Speaking pace: ${pr.pace.words_per_minute} words/min (${pr.pace.answers_measured} spoken answer(s))`)
  out.push('', '---', esc(report.limits), '')
  return out.join('\n')
}
