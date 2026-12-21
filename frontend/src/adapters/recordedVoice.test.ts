import { describe, expect, it } from 'vitest'
import { personalisedQuestion } from '../engine/bank'
import { toLines } from './recordedVoice'

const HI = "Hi, I'm Maya, and I'll be your practice interviewer today. Let's begin."
const Q = 'What is an index? Give an example, e.g. from SQL. When is it a bad idea?'
const lines = new Set([HI, Q, 'Thank you.', 'Tell me about the skill shown on your screen. Describe a specific problem you worked on with it, '
  + 'how you approached it, and what you would do differently now.', 'What alternative to your approach did you consider, and why did you reject it?'])
const has = (l: string) => lines.has(l)

describe('recorded lines', () => {
  it('splits a greeting from the question and keeps each in one piece', () => {
    expect(toLines(`${HI} ${Q}`, has)).toEqual([HI, Q])
    expect(toLines(`Thank you.  ${Q}`, has)).toEqual(['Thank you.', Q])
    expect(toLines(Q, has)).toEqual([Q])
  })
  it('keeps the name on the screen for questions about a resume', () => {
    const q = personalisedQuestion('skill', 'Node.js. Really?')
    expect(toLines(`Thank you. ${q.prompt}`, has)?.[1]).toContain('the skill shown on your screen')
    expect(toLines(q.probes[0]!.text, has)).toHaveLength(1)
  })
  it('says nothing rather than half of a line that was never recorded', () => {
    expect(toLines('Thank you. A brand new question?', has)).toBeNull()
  })
})
