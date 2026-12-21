import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { BrainCircuit, Camera, CameraOff, Check, CircleStop, Lightbulb, Loader2, Mic, MicOff, Pause, Play, Repeat2, SendHorizontal, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { useInterview } from './useInterview'
import { Stage } from '../../studio/Stage'
import { interviewerFor, lineBefore } from '../../studio/characters'
import { acknowledge, sceneBus, setMicLevel, setSceneState } from '../../studio/sceneBus'
import { isSpeaking, speak, startDictation, stopSpeaking, type DictationHandle } from '../../adapters/speech'
import { prepareSpeech } from '../../adapters/naturalVoice'
import { disposeModel, loadModel, modelCached, startModelDictation } from '../../adapters/dictation/modelEngine'
import { chooseEngine, DictationNotice, useSpeechLocality } from './DictationNotice'
import { classifyMediaError, MEDIA_MESSAGES, startMicMeter, type MicMeter } from '../../adapters/audioLevel'
import { useVision } from '../../adapters/vision/useVision'
import { usePrefs } from '../../lib/prefs'
import { api } from '../../lib/api'
import { duration, words } from '../../lib/format'
import type { Evaluation, Turn } from '../../lib/types'
import { ONLINE } from '../../lib/edition'
import { Alert, Badge, Button } from '../../components/ui'
import { ConfirmDialog, useToast } from '../../components/overlays'

const DICTATION_ERRORS: Record<string, string> = {
  'not-allowed': MEDIA_MESSAGES.denied,
  'audio-capture': MEDIA_MESSAGES['not-found'],
  'no-speech': 'No speech detected. Try again or keep typing.',
  model: 'On-device speech couldn’t start. Reload the page and try again, or keep typing.',
  transcribe: 'Part of your dictation couldn’t be transcribed. Your text is kept.',
}

function SaveIndicator({ state }: { state: string }) {
  const map: Record<string, [text: string, colour: string]> = {
    idle: ['', ''], saving: ['Saving draft…', 'text-muted'], saved: [ONLINE ? 'Draft kept in this browser' : 'Draft saved', 'text-ok'],
    offline: ONLINE ? ['Draft kept in this browser', 'text-ok'] : ['Saved on this device — will sync', 'text-warn'],
  }
  const [label, cls] = map[state] ?? ['', '']
  return <span role="status" aria-live="polite" className={`text-xs ${cls}`}>{label}</span>
}

function LastFeedback({ turn, onClose }: { turn: Turn; onClose: () => void }) {
  const ev = turn.evaluation as Evaluation
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
      className="rounded-2xl border border-line bg-surface/80 p-4 text-sm backdrop-blur" aria-label="Feedback on your last answer">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">Q{turn.position + 1} feedback · {ev.status === 'assessed' ? `${ev.score}/100 practice estimate` : ev.status}</p>
        <button type="button" onClick={onClose} className="text-xs text-muted underline">Hide</button>
      </div>
      {ev.worked && <p className="mt-2"><span className="text-ok">Worked:</span> {ev.worked}</p>}
      {ev.gap && <p className="mt-1"><span className="text-warn">Gap:</span> {ev.gap}</p>}
      {ev.fix && <p className="mt-1"><span className="text-accent">Try:</span> {ev.fix}</p>}
    </motion.section>
  )
}

export default function InterviewPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const reduce = useReducedMotion()
  const { prefs, set: setPrefs } = usePrefs()
  const iv = useInterview(id)
  const { session, current } = iv
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [showFeedback, setShowFeedback] = useState(true)
  const [announce, setAnnounce] = useState('')
  const textRef = useRef<HTMLTextAreaElement>(null)
  const questionRef = useRef<HTMLHeadingElement>(null)
  const turnShownAt = useRef(performance.now())

  // ---------------------------------------------------------------- voice
  const speech = useSpeechLocality()
  const locality = speech.locality
  const [dictateHelp, setDictateHelp] = useState(false)
  const [dictating, setDictating] = useState(false)
  const [interim, setInterim] = useState('')
  const [micError, setMicError] = useState('')
  const dict = useRef<DictationHandle | null>(null)
  const meter = useRef<MicMeter | null>(null)
  const speechMs = useRef(0)
  const spokenWords = useRef(0)
  const typed = useRef(false)
  const [preparing, setPreparing] = useState<number | null>(null) // model download/load progress, 0–100
  const engine = chooseEngine(locality, speech.model, prefs)
  const dictationAllowed = engine !== null
  // Latest answer text, including dictated text not yet rendered (several utterances can land in one frame).
  const textNow = useRef(iv.text)
  textNow.current = iv.text
  const setAnswer = (v: string) => { textNow.current = v; iv.setText(v) }

  const stopMedia = useCallback(() => {
    dict.current?.abort()
    dict.current = null
    meter.current?.stop()
    meter.current = null
    setDictating(false)
    setInterim('')
    setMicLevel(0)
  }, [])

  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; disposeModel() } }, []) // free the model's memory on leave

  // If the model is already in this browser's cache, warm it up in the background so Dictate starts at once.
  // A first-time download only happens when the user asks for dictation.
  useEffect(() => {
    if (engine !== 'model') return
    let cancelled = false
    void modelCached().then((c) => { if (c && !cancelled) loadModel().catch(() => undefined) })
    return () => { cancelled = true }
  }, [engine])

  const toggleDictation = async () => {
    if (preparing !== null) return
    if (dictating) { dict.current?.stop(); meter.current?.stop(); meter.current = null; setDictating(false); setSceneState('idle'); return }
    setMicError('')
    if (!engine) { setDictateHelp((v) => !v); return }
    setDictateHelp(false)
    const events = {
      onText: (fin: string, int: string) => {
        setInterim(int)
        if (fin) {
          spokenWords.current += words(fin)
          const cur = textNow.current
          setAnswer((cur && !cur.endsWith(' ') ? cur + ' ' : cur) + fin.trim())
        }
      },
      onState: (st: 'listening' | 'stopped' | 'error', detail?: string) => {
        if (st === 'error') setMicError(DICTATION_ERRORS[detail ?? ''] ?? 'Dictation stopped. Your text is kept.')
        if (st !== 'listening') { meter.current?.stop(); meter.current = null; setDictating(false); setInterim(''); setSceneState('idle') }
      },
      onTiming: (ms: number) => { speechMs.current = ms },
    }
    let h: DictationHandle | null
    if (engine === 'model') {
      setPreparing(0)
      try {
        h = await startModelDictation({ ...events, onProgress: (p) => setPreparing(Math.round((p.loaded / p.total) * 100)) })
      } finally {
        setPreparing(null)
      }
      if (!h || !mounted.current) { h?.abort(); return }
    } else {
      stopSpeaking()
      h = startDictation(locality ?? 'unsupported', events)
      if (!h) return
    }
    dict.current = h
    setDictating(true)
    setSceneState('listening')
    try {
      // Level meter for the interviewer's listening animation only; dictation works without it.
      meter.current = await startMicMeter(setMicLevel, () => { stopMedia(); setMicError(MEDIA_MESSAGES['not-found']) })
    } catch (e) {
      if (engine !== 'model') { stopMedia(); setMicError(MEDIA_MESSAGES[classifyMediaError(e)]) }
    }
  }

  // ---------------------------------------------------------------- camera
  const [camOn, setCamOn] = useState(false)
  const [presenceConsent, setPresenceConsent] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const vision = useVision(video, canvas, { enabled: camOn, showMesh: false, micActive: () => (meter.current ? sceneBus.micLevel > 0.05 : null) })
  useEffect(() => { api.settings().then((s) => setPresenceConsent(s.presence_metrics_consent)).catch(() => undefined) }, [])

  const uploadTelemetry = useCallback(async (turnId: string) => {
    const buckets = vision.resetTurn()
    if (!presenceConsent || !buckets.length) return
    try { await api.telemetry(id, turnId, buckets) } catch { /* non-blocking: presence never affects answers */ }
  }, [vision, presenceConsent, id])

  // ---------------------------------------------------------------- the interviewer
  const interviewer = useMemo(() => interviewerFor(id, prefs.interviewer), [id, prefs.interviewer])
  const nothingAnswered = !!session && session.turns.every((t) => t.status === 'pending' || t.status === 'asked')
  /** What to say for a turn: a short human lead-in, then the question exactly as shown on screen. */
  const script = useCallback((t: Turn, opening: boolean) => {
    const lead = interviewer ? lineBefore(interviewer, t, opening) : ''
    return lead ? `${lead} ${t.prompt}` : t.prompt
  }, [interviewer])
  const [needsTap, setNeedsTap] = useState(false)
  const ask = useCallback(async (text: string) => {
    setNeedsTap(false)
    setSceneState('asking')
    const r = await speak(text, { strictLocal: prefs.strictLocal, voice: interviewer?.voice, gender: interviewer?.gender })
    // Cut off by a newer question: that one is in charge of the scene now.
    if (sceneBus.state === 'asking' && !(r === 'cancelled' && isSpeaking())) setSceneState('idle')
    if (r === 'blocked') setNeedsTap(true)
    return r
  }, [interviewer, prefs.strictLocal])

  useEffect(() => { if (prefs.voiceOutput && interviewer) void api.prepareVoice().catch(() => undefined) }, [prefs.voiceOutput, interviewer])

  // Get the next question's audio ready while this one is being answered, so it starts without a pause.
  const upcoming = session?.turns.find((t) => t.kind === 'primary' && t.status === 'pending' && t.id !== session.current_turn_id)
  useEffect(() => {
    if (!prefs.voiceOutput || !interviewer || !upcoming || session?.status !== 'active') return
    const t = window.setTimeout(() => void prepareSpeech(script(upcoming, false), interviewer.voice), 4000)
    return () => clearTimeout(t)
  }, [upcoming, interviewer, prefs.voiceOutput, script, session?.status])

  // ---------------------------------------------------------------- question lifecycle
  const askedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!current || askedFor.current === current.id) return
    askedFor.current = current.id
    turnShownAt.current = performance.now()
    speechMs.current = 0
    spokenWords.current = 0
    typed.current = false
    vision.resetTurn()
    setAnnounce(`${current.kind === 'followup' ? 'Follow-up' : `Question ${current.position + 1}`}: ${current.prompt}`)
    questionRef.current?.focus({ preventScroll: true })
    if (prefs.voiceOutput && session?.status === 'active') {
      void ask(script(current, nothingAnswered)).then((r) => {
        if (r === 'unavailable') toast('No on-device voice is available. Questions are shown as text.', 'info')
      })
    } else setSceneState('idle')
  }, [current, prefs.voiceOutput, session?.status, toast, vision, ask, script, nothingAnswered])

  useEffect(() => {
    if (session?.status === 'paused') { setSceneState('paused'); stopMedia(); stopSpeaking() }
  }, [session?.status, stopMedia])

  useEffect(() => () => { stopMedia(); stopSpeaking(); setSceneState('idle') }, [stopMedia])

  // ---------------------------------------------------------------- timer
  // Active time only: finished turns as recorded by the server, plus how long the current question has been
  // on screen in this tab. Paused spans are excluded, so a tab left open overnight never inflates the clock.
  const [now, setNow] = useState(() => performance.now())
  const pausedAt = useRef<number | null>(null)
  useEffect(() => {
    if (session?.status === 'paused') pausedAt.current ??= performance.now()
    else if (pausedAt.current !== null) { turnShownAt.current += performance.now() - pausedAt.current; pausedAt.current = null }
  }, [session?.status])
  useEffect(() => {
    if (!session?.config.show_timer || session.status !== 'active') return
    const t = window.setInterval(() => setNow(performance.now()), 1000)
    return () => clearInterval(t)
  }, [session?.config.show_timer, session?.status])
  const onScreen = session?.status === 'active' && current ? Math.max(0, now - turnShownAt.current) : 0
  const elapsed = (session?.elapsed_ms ?? 0) + onScreen

  // ---------------------------------------------------------------- actions
  const onSubmit = async () => {
    if (dict.current?.finish) {
      setAnnounce('Finishing transcription…')
      await dict.current.finish()
    } else dict.current?.stop()
    dict.current = null
    const finalText = textNow.current
    if (!current || !finalText.trim()) { textRef.current?.focus(); setAnnounce('Write an answer first, or use Skip.'); return }
    setSceneState('thinking')
    const turnId = current.id
    await uploadTelemetry(turnId)
    const source = spokenWords.current > 0 ? (typed.current ? 'mixed' : 'speech') : 'typed'
    const s = await iv.submit({ source, speech_ms: speechMs.current || null, spoken_words: spokenWords.current || null,
      elapsed_ms: Math.round(performance.now() - turnShownAt.current) }, finalText)
    if (s) {
      acknowledge()
      if (!isSpeaking()) setSceneState('feedback') // the next question may already be on its way
      setShowFeedback(true)
      setAnnounce('Answer saved.')
      window.setTimeout(() => { if (sceneBus.state === 'feedback') setSceneState('idle') }, 1600)
    } else setSceneState('idle')
  }

  const onSkip = async () => {
    if (!current) return
    await uploadTelemetry(current.id)
    await iv.skip()
    setAnnounce('Question skipped.')
  }

  const onFinish = async () => {
    stopMedia()
    stopSpeaking()
    if (current) await uploadTelemetry(current.id)
    if (await iv.finish()) nav(`/review/${id}`)
  }

  const repeat = () => {
    if (!current) return
    if (prefs.voiceOutput) {
      void ask(current.prompt)
    }
    setAnnounce(current.prompt)
    questionRef.current?.focus()
  }

  // ---------------------------------------------------------------- render
  if (iv.loadError) {
    return (
      <div className="studio min-h-dvh bg-bg p-6 text-text">
        <div className="mx-auto max-w-lg pt-20">
          <Alert tone="error" title={iv.loadError.message} action={<div className="flex gap-2"><Button onClick={iv.reload}>Retry</Button><Link to="/" className="inline-flex h-11 items-center px-3 text-accent underline">Home</Link></div>}>
            {iv.loadError.recovery}
          </Alert>
        </div>
      </div>
    )
  }
  if (!session) {
    return <div className="studio flex min-h-dvh items-center justify-center bg-bg text-muted" role="status"><Loader2 className="mr-2 size-5 animate-spin" aria-hidden /> Loading interview…</div>
  }
  if (session.status === 'completed') {
    return (
      <div className="studio min-h-dvh bg-bg p-6 text-text">
        <div className="mx-auto max-w-lg pt-20 text-center">
          <h1 className="font-display text-3xl">This interview is finished</h1>
          <Button variant="primary" className="mt-6" onClick={() => nav(`/review/${id}`)}>Open review</Button>
        </div>
      </div>
    )
  }

  const paused = session.status === 'paused'
  const primaries = session.turns.filter((t) => t.kind === 'primary')
  const lastAnswered = [...primaries].reverse().find((t) => t.evaluation && (t.status === 'answered' || t.status === 'skipped'))
  const guided = session.config.practice === 'guided'
  const qNumber = current ? current.position + 1 : session.planned
  const maxChars = 8000

  return (
    <div className="studio flex min-h-dvh flex-col bg-bg text-text">
      <a href="#answer" className="sr-only-focusable fixed left-3 top-3 z-50 rounded-lg bg-surface px-3 py-2">Skip to answer</a>
      <p className="sr-only" aria-live="assertive">{announce}</p>
      <header className="safe-top flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 md:px-6">
        <Link to="/" className="flex items-center gap-2" aria-label="NeuroCV home (your progress is saved)">
          <BrainCircuit className="size-5 text-accent" aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{session.title}</p>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-1.5 w-40 max-w-full overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Interview progress"
              aria-valuemin={0} aria-valuemax={session.planned} aria-valuenow={Math.min(session.current_index, session.planned)}>
              <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${(Math.min(session.current_index, session.planned) / session.planned) * 100}%` }} />
            </div>
            <span className="text-xs text-muted">{Math.min(qNumber, session.planned)}/{session.planned}</span>
            {session.config.show_timer && prefs.showElapsed && <span className="text-xs tabular-nums text-muted" aria-label="Elapsed time">{duration(elapsed)}</span>}
          </div>
        </div>
        <SaveIndicator state={iv.save} />
        <Button size="sm" variant="ghost" onClick={() => iv.pause(!paused)} busy={iv.busy === 'pause'} icon={paused ? <Play className="size-4" /> : <Pause className="size-4" />}>
          {paused ? 'Resume' : 'Pause'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirmEnd(true)} icon={<CircleStop className="size-4" />}>End</Button>
      </header>

      <div className="studio-glow flex min-h-0 flex-1 flex-col items-center px-4 pb-4 md:px-6">
        <div className="relative mt-2 flex w-full justify-center md:mt-5">
          <Stage size={typeof window !== 'undefined' && window.innerWidth < 640 ? 170 : 250} character={interviewer} />
          {needsTap && current && !paused && (
            <Button size="sm" variant="primary" className="absolute bottom-3" onClick={repeat} icon={<Volume2 className="size-4" />}>Tap to hear the question</Button>
          )}
        </div>

        <div className="w-full max-w-3xl">
          {paused ? (
            <div className="mt-4 rounded-2xl border border-line bg-surface p-6 text-center">
              <h1 className="font-display text-2xl">Paused</h1>
              <p className="mt-2 text-sm text-muted">The timer is stopped and your draft is saved. Microphone and camera are off.</p>
              <Button variant="primary" className="mt-4" onClick={() => iv.pause(false)} icon={<Play className="size-4" />}>Resume interview</Button>
            </div>
          ) : current ? (
            <AnimatePresence mode="wait">
              <motion.div key={current.id} initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.35 }}>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
                  {current.kind === 'followup' ? <Badge tone="violet">Follow-up</Badge> : <Badge tone="accent">Question {current.position + 1}</Badge>}
                  <Badge>{current.mode === 'behavioral' ? 'Behavioral' : current.mode === 'design' ? 'Design' : 'Technical'}</Badge>
                </div>
                <h1 ref={questionRef} tabIndex={-1} className="mx-auto mt-3 max-w-[42ch] text-center font-display text-2xl leading-snug outline-none md:text-[1.75rem]">
                  {current.prompt}
                </h1>
                {current.hints.length > 0 && (
                  <ul className="mx-auto mt-3 max-w-xl space-y-1 text-sm text-muted" aria-label="Hints">
                    {current.hints.map((h) => <li key={h} className="flex gap-2"><Lightbulb className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />{h}</li>)}
                  </ul>
                )}
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="mt-4 rounded-2xl border border-line bg-surface p-6 text-center">
              <Check className="mx-auto size-8 text-ok" aria-hidden />
              <h1 className="mt-2 font-display text-2xl">You reached the end</h1>
              <p className="mt-1 text-sm text-muted">Generate your review to see scores, evidence and your next step.</p>
              <Button variant="primary" size="lg" className="mt-4" autoFocus busy={iv.busy === 'finish'} onClick={onFinish}>Finish and see review</Button>
            </div>
          )}

          <div className="mt-4 space-y-3">
            <AnimatePresence>
              {guided && showFeedback && lastAnswered?.evaluation && current?.kind !== 'followup' && (
                <LastFeedback key={lastAnswered.id} turn={lastAnswered} onClose={() => setShowFeedback(false)} />
              )}
            </AnimatePresence>
            {iv.actionError && (
              <Alert tone="error" title={iv.actionError.message} action={<Button size="sm" onClick={() => iv.setActionError(null)}>Dismiss</Button>}>
                {iv.actionError.recovery}
              </Alert>
            )}
            {micError && <Alert tone="warn">{micError}</Alert>}
            {vision.error && camOn && <Alert tone="warn">{vision.error.message}</Alert>}
          </div>
        </div>
      </div>

      {current && !paused && (
        <section id="answer" aria-label="Your answer" className="safe-bottom sticky bottom-0 z-10 border-t border-line bg-bg/95 px-4 pt-3 backdrop-blur md:px-6">
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="ghost" onClick={repeat} icon={<Repeat2 className="size-4" />}>Repeat</Button>
              {guided && current.hints_available > current.hints_used && (
                <Button size="sm" variant="ghost" onClick={iv.hint} busy={iv.busy === 'hint'} icon={<Lightbulb className="size-4" />}>
                  Hint ({current.hints_available - current.hints_used})
                </Button>
              )}
              <Button size="sm" variant="ghost" aria-pressed={prefs.voiceOutput} onClick={() => { if (prefs.voiceOutput) stopSpeaking(); setPrefs({ voiceOutput: !prefs.voiceOutput }) }}
                icon={prefs.voiceOutput ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}>Voice</Button>
              <Button size="sm" variant="ghost" onClick={toggleDictation} busy={preparing !== null}
                {...(dictationAllowed ? { 'aria-pressed': dictating } : { 'aria-expanded': dictateHelp, 'aria-controls': 'dictation-help', className: 'opacity-70' })}
                icon={dictating ? <MicOff className="size-4" /> : <Mic className="size-4" />}>
                {preparing !== null ? `Preparing speech${preparing ? ` ${preparing}%` : '…'}` : dictating ? 'Stop dictation' : dictationAllowed || !speech.checked ? 'Dictate' : 'Dictate (off)'}
              </Button>
              <Button size="sm" variant="ghost" aria-pressed={camOn} onClick={() => setCamOn((c) => !c)}
                icon={camOn ? <CameraOff className="size-4" /> : <Camera className="size-4" />}>{camOn ? 'Camera off' : 'Camera'}</Button>
              {dictating && <Badge tone="violet"><span className="size-1.5 animate-pulse rounded-full bg-violet" aria-hidden />Listening</Badge>}
              {camOn && vision.status === 'calibrating' && <span className="text-xs text-muted">Calibrating camera…</span>}
              {camOn && !presenceConsent && vision.status === 'running' && <span className="text-xs text-muted">Preview only — summaries aren’t saved without consent.</span>}
            </div>
            {dictateHelp && !dictationAllowed && (
              <DictationNotice id="dictation-help" locality={locality} model={speech.model} prefs={prefs} installing={speech.installing} installError={speech.installError} onInstall={() => void speech.install()} />
            )}
            {camOn && (
              <div className="relative h-24 w-32 overflow-hidden rounded-lg bg-black" aria-label="Camera preview">
                <video ref={video} className="size-full -scale-x-100 object-cover" playsInline muted />
                <canvas ref={canvas} className="pointer-events-none absolute inset-0 size-full" aria-hidden />
              </div>
            )}
            <label htmlFor="answer-text" className="sr-only">Your answer (editable)</label>
            <textarea
              id="answer-text"
              ref={textRef}
              value={iv.text}
              onChange={(e) => { typed.current = true; setAnswer(e.target.value) }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void onSubmit() } }}
              maxLength={maxChars}
              rows={4}
              placeholder="Type your answer, or use Dictate. Ctrl+Enter submits."
              className="max-h-[38dvh] min-h-24 w-full resize-y rounded-xl border border-line bg-surface p-3 text-[15px] leading-relaxed"
              aria-describedby="answer-meta"
            />
            {interim && <p className="text-sm italic text-muted" aria-live="polite">{interim}</p>}
            <div className="flex flex-wrap items-center gap-2 pb-1">
              <span id="answer-meta" className="mr-auto text-xs text-muted">{words(iv.text)} words · {iv.text.length}/{maxChars}</span>
              <Button variant="ghost" onClick={onSkip} busy={iv.busy === 'skip'} icon={<SkipForward className="size-4" />}>Skip</Button>
              <Button variant="primary" onClick={onSubmit} busy={iv.busy === 'submit'} icon={<SendHorizontal className="size-4" />}>Submit</Button>
            </div>
          </div>
        </section>
      )}

      <ConfirmDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} title="End the interview now?" confirmLabel="End and review"
        busy={iv.busy === 'finish'} onConfirm={() => { setConfirmEnd(false); void onFinish() }}
        body={<>Answered questions are scored. Unanswered ones are shown as <strong>not reached</strong> and excluded from the estimate; you need at least half answered for a full estimate. Your current draft is not submitted.</>} />
    </div>
  )
}
