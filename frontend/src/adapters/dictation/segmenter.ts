/**
 * Energy-based voice activity segmenter. Pure and synchronous so it can be unit-tested.
 *
 * Feed it microphone samples; it emits one segment per utterance (speech followed by a pause), with a
 * short pre-roll so the first syllable isn't clipped. Long monologues are split at `maxSegmentMs` so text
 * keeps appearing while the user talks. The noise floor adapts during silence, so a quiet fan or hum
 * doesn't count as speech.
 */
export interface SegmenterOptions {
  sampleRate: number
  frameMs?: number
  /** Continuous speech needed before a segment opens. */
  startMs?: number
  /** Silence that closes a segment. */
  endSilenceMs?: number
  /** Long speech is split into segments of at most this length. */
  maxSegmentMs?: number
  preRollMs?: number
  /** Segments with less speech than this are dropped as clicks or coughs. */
  minSpeechMs?: number
  /** Absolute RMS floor below which nothing counts as speech. */
  minLevel?: number
}

export type SegmentHandler = (pcm: Float32Array, speechMs: number) => void

export class Segmenter {
  private readonly frameLen: number
  private readonly frameMs: number
  private readonly startFrames: number
  private readonly endFrames: number
  private readonly maxFrames: number
  private readonly preRollFrames: number
  private readonly minSpeechFrames: number
  private readonly minLevel: number
  private pending = new Float32Array(0)
  private preRoll: Float32Array[] = []
  private seg: Float32Array[] = []
  private inSpeech = false
  private loudRun = 0
  private quietRun = 0
  private speechFrames = 0
  private floor: number
  /** Total speech time seen, for pace metrics. */
  totalSpeechMs = 0

  constructor(opts: SegmenterOptions, private readonly onSegment: SegmentHandler) {
    this.frameMs = opts.frameMs ?? 30
    this.frameLen = Math.max(1, Math.round((opts.sampleRate * this.frameMs) / 1000))
    const f = (ms: number) => Math.max(1, Math.round(ms / this.frameMs))
    this.startFrames = f(opts.startMs ?? 120)
    this.endFrames = f(opts.endSilenceMs ?? 700)
    this.maxFrames = f(opts.maxSegmentMs ?? 12_000)
    this.preRollFrames = f(opts.preRollMs ?? 300)
    this.minSpeechFrames = f(opts.minSpeechMs ?? 250)
    this.minLevel = opts.minLevel ?? 0.008
    this.floor = this.minLevel / 2
  }

  get speaking(): boolean { return this.inSpeech }

  push(chunk: Float32Array): void {
    let buf = chunk
    if (this.pending.length) {
      buf = new Float32Array(this.pending.length + chunk.length)
      buf.set(this.pending)
      buf.set(chunk, this.pending.length)
    }
    let o = 0
    for (; o + this.frameLen <= buf.length; o += this.frameLen) this.frame(buf.slice(o, o + this.frameLen))
    this.pending = buf.slice(o)
  }

  /** Emit whatever speech is in progress (used when the user stops dictation). */
  flush(): void {
    if (this.inSpeech) this.close()
    this.preRoll = []
  }

  private frame(fr: Float32Array): void {
    let sum = 0
    for (let i = 0; i < fr.length; i++) sum += fr[i]! * fr[i]!
    const rms = Math.sqrt(sum / fr.length)
    const on = Math.max(this.minLevel, this.floor * 3)
    const off = Math.max(this.minLevel * 0.75, this.floor * 2)

    if (!this.inSpeech) {
      this.preRoll.push(fr)
      if (this.preRoll.length > this.preRollFrames + this.startFrames) this.preRoll.shift()
      if (rms > on) {
        this.loudRun++
        if (this.loudRun >= this.startFrames) {
          this.inSpeech = true
          this.seg = this.preRoll
          this.preRoll = []
          this.speechFrames = this.loudRun
          this.quietRun = 0
        }
      } else {
        this.loudRun = 0
        // Adapt the noise floor only during silence; rise slowly, fall quickly.
        this.floor = rms > this.floor ? this.floor * 0.98 + rms * 0.02 : this.floor * 0.8 + rms * 0.2
      }
      return
    }

    this.seg.push(fr)
    if (rms > off) { this.speechFrames++; this.quietRun = 0 } else this.quietRun++
    if (this.quietRun >= this.endFrames || this.seg.length >= this.maxFrames) this.close()
  }

  private close(): void {
    const frames = this.seg
    const speech = this.speechFrames
    this.inSpeech = false
    this.seg = []
    this.loudRun = 0
    this.quietRun = 0
    this.speechFrames = 0
    if (speech < this.minSpeechFrames) return
    const ms = speech * this.frameMs
    this.totalSpeechMs += ms
    const out = new Float32Array(frames.reduce((n, f) => n + f.length, 0))
    let o = 0
    for (const f of frames) { out.set(f, o); o += f.length }
    this.onSegment(out, ms)
  }
}
