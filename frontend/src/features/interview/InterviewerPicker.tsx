import { useEffect, useId, useState, type ReactNode } from 'react'
import { Shuffle, Sparkles, Square, Volume2 } from 'lucide-react'
import { naturalVoiceAvailable } from '../../adapters/naturalVoice'
import { speak, stopSpeaking } from '../../adapters/speech'
import { usePrefs } from '../../lib/prefs'
import { CHARACTERS, type Character, type CharacterId, type InterviewerChoice } from '../../studio/characters'
import { SERVERLESS } from '../../lib/edition'

/** Choose who interviews you, and hear each voice first. */
export function InterviewerPicker() {
  const { prefs, set } = usePrefs()
  const name = useId()
  const [speaking, setSpeaking] = useState<CharacterId | null>(null)
  const [natural, setNatural] = useState<boolean | null>(null)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let alive = true
    void naturalVoiceAvailable().then((v) => alive && setNatural(v))
    return () => { alive = false; stopSpeaking() }
  }, [])

  const hear = async (c: Character) => {
    if (speaking === c.id) { stopSpeaking(); setSpeaking(null); return }
    setSpeaking(c.id)
    setMessage('')
    const r = await speak(`Hi, I'm ${c.name}. I'll ask you questions just like in a real interview.`, { strictLocal: prefs.strictLocal, voice: c.voice, gender: c.gender })
    if (r === 'cancelled') return
    setSpeaking((s) => (s === c.id ? null : s))
    if (r === 'unavailable') setMessage('No voice is available on this device. Questions are always shown as text.')
  }

  const option = (value: InterviewerChoice, title: string, detail: string, picture: ReactNode, extra?: ReactNode) => {
    const on = prefs.interviewer === value
    return (
      <div key={value} className={`flex flex-col overflow-hidden rounded-2xl border transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${on ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-surface-2'}`}>
        <label className="block flex-1 cursor-pointer">
          <input type="radio" name={name} className="sr-only" checked={on} onChange={() => set({ interviewer: value })} />
          <span className="relative block aspect-[4/3] overflow-hidden" aria-hidden>{picture}</span>
          <span className="block px-3 pt-2 text-sm font-medium">{title}</span>
          <span className="block px-3 pb-2 text-xs text-muted">{detail}</span>
        </label>
        {extra}
      </div>
    )
  }
  const plain = (icon: ReactNode) => <span className="flex size-full items-center justify-center bg-surface-2 text-accent">{icon}</span>

  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Who interviews you</legend>
      <div role="radiogroup" aria-label="Who interviews you" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {option('random', 'Surprise me', 'A different person can turn up each time', plain(<Shuffle className="size-8" />))}
        {CHARACTERS.map((c) => option(c.id, c.name, c.voiceStyle,
          <><span className="call-room absolute inset-0" /><img src={c.portrait} alt="" loading="lazy" className="relative size-full object-cover" /></>,
          <button type="button" onClick={() => void hear(c)} aria-label={speaking === c.id ? `Stop ${c.name}’s voice` : `Hear ${c.name}’s voice`}
            className="flex min-h-11 items-center gap-1.5 border-t border-line px-3 text-xs font-medium text-accent hover:underline">
            {speaking === c.id ? <Square className="size-3.5" aria-hidden /> : <Volume2 className="size-3.5" aria-hidden />}{speaking === c.id ? 'Stop' : 'Hear voice'}
          </button>))}
        {option('orb', 'No person', 'An abstract animation instead', plain(<Sparkles className="size-8" />))}
      </div>
      <p className="mt-3 text-xs text-muted">
        These are 3D characters made by artists, not real people. {SERVERLESS ? 'Their voices are computer-made recordings. Questions that quote your resume are asked without reading out the details.'
          : natural === false ? 'The natural voices aren’t installed, so your browser’s own voice is used. Run scripts\\setup.ps1 to add them.'
          : 'Their voices are produced on the computer running NeuroCV; nothing is sent to an outside service.'}
      </p>
      <p role="status" className="text-xs text-warn">{message}</p>
    </fieldset>
  )
}
