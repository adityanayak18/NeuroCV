/**
 * The people who can interview you. Each is a face, a body and a voice.
 *
 * To swap one for a filmed or scanned real person later, add a `kind` here and a matching presence component in
 * Stage.tsx; the interview itself only knows the character's id, name and voice.
 */
export type CharacterId = 'maya' | 'claire' | 'martin' | 'daniel'
export type InterviewerChoice = 'random' | CharacterId | 'orb'

export interface Character {
  id: CharacterId
  name: string
  gender: 'female' | 'male'
  /** Voice id understood by the local voice service. */
  voice: 'af_heart' | 'af_bella' | 'am_michael' | 'am_fenrir'
  voiceStyle: string
  model: string
  portrait: string
}

const person = (id: CharacterId, name: string, gender: Character['gender'], voice: Character['voice'], voiceStyle: string): Character =>
  ({ id, name, gender, voice, voiceStyle, model: `/characters/${id}.glb`, portrait: `/characters/${id}.webp` })

export const CHARACTERS: readonly Character[] = [
  person('maya', 'Maya', 'female', 'af_heart', 'Warm and calm'),
  person('claire', 'Claire', 'female', 'af_bella', 'Bright and clear'),
  person('daniel', 'Daniel', 'male', 'am_fenrir', 'Lively and friendly'),
  person('martin', 'Martin', 'male', 'am_michael', 'Steady and relaxed'),
]

export const characterById = (id: string): Character | undefined => CHARACTERS.find((c) => c.id === id)

/** FNV-1a: spreads similar ids evenly. */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
  return (h ^ (h >>> 15)) >>> 0 // stay positive: `^` alone can give a negative number
}

/**
 * Who runs this interview. "random" draws from the (random) interview id, so the same person is still there after a
 * refresh or when you resume later. Returns null for the abstract orb.
 */
export function interviewerFor(sessionId: string, choice: InterviewerChoice): Character | null {
  if (choice === 'orb') return null
  return characterById(choice) ?? CHARACTERS[hash(sessionId) % CHARACTERS.length]!
}

/** What the interviewer says around a question. Never comments on how good an answer was. */
const BRIDGES = ['Thank you.', 'Okay, thanks.', 'Alright, thank you.', 'Got it, thanks.']
export function lineBefore(c: Character, turn: { position: number; kind: 'primary' | 'followup' }, firstOfSession: boolean): string {
  if (firstOfSession) return `Hi, I'm ${c.name}, and I'll be your practice interviewer today. Let's begin.`
  if (turn.kind === 'followup') return ''
  return BRIDGES[turn.position % BRIDGES.length]!
}
