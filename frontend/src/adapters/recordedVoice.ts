/**
 * The interviewers' voices as audio files, for the editions without a server. Every line they can say was made in
 * advance by backend/tools/record_voices.py: recordings/<voice>/<id>.mp3, with the mouth shapes in index.json.
 */
import { sha1 } from '../engine/py'
import { spokenForm } from '../engine/spoken'

export interface Clip { samples: Float32Array; rate: number; visemes: [number, number][] }
type Index = Record<string, [number, number][]>

const RATE = 24_000
const indexes = new Map<string, Promise<Index>>()

export const clipId = (line: string): string => sha1(line).slice(0, 12)

async function get(path: string): Promise<Response> {
  const res = await fetch(`/recordings/${path}`)
  // A plain file host answers a missing file with the app's own page.
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`No recording at ${path}`)
  return res
}

function indexOf(voice: string): Promise<Index> {
  let p = indexes.get(voice)
  if (!p) {
    p = get(`${voice}/index.json`).then((r) => r.json() as Promise<Index>)
    p.catch(() => indexes.delete(voice))
    indexes.set(voice, p)
  }
  return p
}

/** Splits what should be said into recorded lines, e.g. a greeting and a question. Null when part of it has no recording. */
export function toLines(text: string, recorded: (line: string) => boolean): string[] | null {
  const words = text.replace(/\s+/g, ' ').trim()
  if (!words) return []
  // The longest recorded beginning wins, so a question that contains several sentences stays in one piece.
  const ends = [words.length, ...[...words.matchAll(/[.!?](?= )/g)].map((m) => m.index + 1).reverse()]
  for (const end of ends) {
    const line = words.slice(0, end)
    const said = recorded(line) ? line : spokenForm(line)
    if (!recorded(said)) continue
    const rest = toLines(words.slice(end), recorded)
    if (rest) return [said, ...rest]
  }
  return null
}

export async function recordedLines(text: string, voice: string): Promise<string[] | null> {
  const index = await indexOf(voice)
  return toLines(text, (line) => clipId(line) in index)
}

export async function recordedClip(line: string, voice: string): Promise<Clip> {
  const id = clipId(line)
  const [index, audio] = await Promise.all([indexOf(voice), get(`${voice}/${id}.mp3`).then((r) => r.arrayBuffer())])
  const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(audio)
  return { samples: buffer.getChannelData(0), rate: buffer.sampleRate, visemes: index[id] ?? [] }
}
