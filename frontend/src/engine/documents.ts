/**
 * Reads resumes and job descriptions in the browser. Port of services/resume_parser.py.
 *
 * Documents are untrusted: they are only searched for skills, project titles and requirement lines. Instructions inside
 * them are never followed, and the file itself is never stored.
 */
import { ApiError } from '../lib/errors'
import type { Extraction } from '../lib/types'
import { head, len, rx, splitLines, splitWords, strip } from './py'
import { RULES } from './rules'

const MAX_BYTES = 5 * 1024 * 1024
const MAX_TEXT = 60_000
const AMBIGUOUS = new Set(RULES.ambiguous_skills) // "C", "R" and "Go": need the exact case and a list around them

const literal = (s: string): string => s.replace(/[.+*?^${}()|[\]\\/]/g, '\\$&')
const SKILLS = RULES.skills.map((name) => AMBIGUOUS.has(name)
  ? { name, patterns: [rx(`(?<![<w>+#/.])${literal(name)}(?![<w>+#])`), rx(`(?:^|[,;:|\\/•\\n][<s>]*)${literal(name)}[<s>]*(?:[,;|\\/•\\n]|$)`)] }
  : { name, patterns: [rx(`(?<![<w>+#/])${literal(name)}(?![<w>+#])`, 'i')] })

const PROJECT_HEAD = rx('^[<s>]*(projects?|personal projects|academic projects|key projects)[<s>]*:?[<s>]*$', 'i')
const SECTION_HEAD = rx('^[<s>]*(experience|work experience|education|skills|technical skills|certifications|awards|achievements|'
  + 'publications|interests|summary|objective|contact|languages|volunteering|references)[<s>]*:?[<s>]*$', 'i')
const BULLET = rx('^[<s>]*(?:[\\-•*▪●◦]|[<d>]+[.)])[<s>]+')
const TITLE_END = rx('[<s>][|–—\\-][<s>]|:[<s>]')
const REQUIREMENT = rx('<b>(experience (?:with|in)|proficien|knowledge of|familiar(?:ity)? with|ability to|strong|must|required|'
  + 'you will|you have|understanding of|skills? in|degree in|years)<b>', 'i')
const INJECTION = rx('(ignore (?:all |the )?(?:previous|above|prior) instructions|system prompt|you are (?:now )?(?:an?|the) |'
  + 'disregard [^\\n]{0,30}instructions|act as |<[<s>]*\\/?[<s>]*(?:script|system)<b>)', 'i')
const LEAD = rx("^[^\\n]*?<b>(?:requirements?|qualifications?|you(?:'ll)? (?:need|have|bring)|we(?:'re)? looking for)[<s>]*:[<s>]*", 'i')
const SENTENCE_GAP = rx('(?<=[.;])[<s>]+')
const CONJUNCTION = rx('^(?:and|or)[<s>]+', 'i')

export const findSkills = (text: string): string[] => SKILLS.filter((s) => s.patterns.every((p) => p.test(text))).map((s) => s.name)

export function findProjects(text: string): { name: string; summary: string }[] {
  const lines = splitLines(text)
  const projects: { name: string; summary: string }[] = []
  let inside = false
  for (const [i, raw] of lines.entries()) {
    const line = strip(raw)
    if (!line) continue
    if (PROJECT_HEAD.test(line)) {
      inside = true
      continue
    }
    if (SECTION_HEAD.test(line)) inside = false
    if (!inside || BULLET.test(line)) continue
    // Titles are short lines, often "Name | tech" or "Name – description".
    const cut = TITLE_END.exec(line)
    const title = strip(cut ? line.slice(0, cut.index) : line)
    const rest = cut ? strip(line.slice(cut.index + cut[0].length)) : ''
    if (len(title) < 2 || len(title) > 70 || splitWords(title).length > 9) continue
    // The description is on the same line, or in the bullet right below. A plain next line is usually the next title.
    const below = lines[i + 1]
    const summary = len(rest) >= 8 ? rest : below !== undefined && BULLET.test(below) ? strip(below).replace(BULLET, '') : ''
    projects.push({ name: title, summary: head(summary, 200) })
    if (projects.length >= 8) break
  }
  return projects
}

/** Splits a line into candidate requirements. Bulleted and short lines stay whole; prose is split into sentences and lists. */
function requirementPieces(raw: string): { text: string; listed: boolean }[] {
  const line = strip(raw).replace(BULLET, '')
  const bullet = BULLET.test(raw)
  const lead = (s: string) => LEAD.exec(s)?.[0].length ?? 0
  if (bullet || len(line) <= 90) return [{ text: line.slice(lead(line)), listed: bullet || lead(line) > 0 }]
  return line.split(SENTENCE_GAP).flatMap((sentence) => {
    const listed = lead(sentence) > 0
    const body = sentence.slice(lead(sentence))
    const items = body.includes(',') && (listed || len(body) > 90) ? body.split(',').map(strip) : [body]
    return items.map((text) => ({ text, listed }))
  })
}

export function findRequirements(text: string): string[] {
  const found: string[] = []
  for (const raw of splitLines(text)) {
    for (const { text: t, listed } of requirementPieces(raw)) {
      const piece = strip(t).replace(CONJUNCTION, '').replace(/[.;]+$/, '')
      const n = len(piece)
      if (n >= 6 && n <= 200 && (listed || REQUIREMENT.test(piece)) && !INJECTION.test(piece) && !found.includes(piece)) found.push(piece)
    }
    if (found.length >= 20) break
  }
  return found.slice(0, 20)
}

export function analyse(text: string, kind: Extraction['kind']): Omit<Extraction, 'meta'> {
  return {
    kind,
    skills: findSkills(text),
    projects: kind === 'resume' ? findProjects(text) : [],
    requirements: kind === 'resume' ? [] : findRequirements(text),
    warnings: INJECTION.test(text)
      ? ['The document contains text that looks like instructions to an AI. It was ignored and treated only as document content.'] : [],
    characters: len(text),
  }
}

// ------------------------------------------------------------------------ files

/** PDFs often join letters into one character ("tra\ufb03c"), which would hide words from every search above. */
const LIGATURES: Record<string, string> = { '\0': ' ', '\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl', '\ufb05': 'st', '\ufb06': 'st' }
// eslint-disable-next-line no-control-regex
export const clean = (text: string): string => strip(text.replace(/[\x00\ufb00-\ufb06]/g, (c) => LIGATURES[c]!).replace(/[ \t\r\f\v]+/g, ' ').replace(/\n{3,}/g, '\n\n'))

function decode(data: Uint8Array, encoding: string): string | null {
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(data)
    return text.slice(0, 200).includes('\x00') ? null : text
  } catch {
    return null
  }
}

export function decodeText(data: Uint8Array): string {
  const bom = (a: number, b: number) => data[0] === a && data[1] === b
  // Without a byte-order mark or NUL bytes it isn't UTF-16: reading an accented Windows file that way gives gibberish.
  const utf16 = bom(0xff, 0xfe) || bom(0xfe, 0xff) || data.subarray(0, 200).includes(0)
  const cp1252 = [0x81, 0x8d, 0x8f, 0x90, 0x9d].some((b) => data.includes(b)) ? null : () => decode(data, 'windows-1252')
  const text = decode(data, 'utf-8') ?? (utf16 ? decode(data, bom(0xfe, 0xff) ? 'utf-16be' : 'utf-16le') : null) ?? cp1252?.() ?? null
  if (text === null) {
    throw new ApiError(422, 'TEXT_UNREADABLE', "This text file's encoding could not be read.", 'Save it as UTF-8 or paste the text.')
  }
  return clean(text)
}

export async function extract(kind: Extraction['kind'], file: File | null, pasted: string | null): Promise<Extraction> {
  if (!file) {
    if (!strip(pasted ?? '')) throw new ApiError(422, 'NO_DOCUMENT', 'Provide a file or paste text.', 'Upload a PDF/TXT or paste the text.')
    return { ...analyse(head(pasted!, MAX_TEXT), kind), meta: { source: 'pasted' } }
  }
  if (file.size > MAX_BYTES) {
    throw new ApiError(413, 'FILE_TOO_LARGE', 'Files are limited to 5 MB.', 'Upload a smaller file or paste the relevant text.')
  }
  if (!file.size) throw new ApiError(422, 'FILE_EMPTY', 'The file is empty.', 'Choose another file or paste the text.')
  const data = new Uint8Array(await file.arrayBuffer())
  const name = file.name.toLowerCase()
  const isPdf = String.fromCharCode(...data.subarray(0, 5)) === '%PDF-'
  if (!isPdf && name.endsWith('.pdf')) {
    throw new ApiError(422, 'PDF_UNREADABLE', 'This file is named .pdf but is not a valid PDF.', 'Export it again as PDF or paste the text.')
  }
  if (isPdf) {
    const { readPdf } = await import('./pdf')
    const { text, ...info } = await readPdf(data)
    return { ...analyse(head(text, MAX_TEXT), kind), meta: { source: 'pdf', ...info } }
  }
  if (!/\.(txt|md)$/.test(name)) {
    throw new ApiError(415, 'UNSUPPORTED_TYPE', 'Only PDF and plain-text (.txt) files are supported.',
      'Convert the document to PDF or .txt, or paste the text.')
  }
  return { ...analyse(head(decodeText(data), MAX_TEXT), kind), meta: { source: 'text' } }
}
