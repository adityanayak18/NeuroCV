/**
 * What a recorded voice says for a question about someone's own resume. Those can't be recorded in advance, so the
 * name stays on the screen. backend/tools/record_voices.py records these exact lines.
 */
export function spokenForm(prompt: string): string {
  const swaps: [RegExp, string][] = [
    [/^You listed .+ in your background\. Describe a specific problem you worked on with .+, how you approached it, and/,
      'Tell me about the skill shown on your screen. Describe a specific problem you worked on with it, how you approached it, and'],
    [/^Walk me through your project ".+"\. /, 'Walk me through the project shown on your screen. '],
    [/^This role asks for .+\. Tell me about a time you applied it\./, 'This role asks for the requirement shown on your screen. Tell me about a time you applied it.'],
    [/^What alternative to your approach with .+ did you consider,/, 'What alternative to your approach did you consider,'],
  ]
  const swap = swaps.find(([pattern]) => pattern.test(prompt))
  return swap ? prompt.replace(swap[0], swap[1]) : prompt
}
