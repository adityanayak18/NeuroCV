import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ voiceStatus: vi.fn(), speech: vi.fn() }))
vi.mock('../lib/api', async (real) => ({ ...(await real<typeof import('../lib/api')>()), api }))

const pcm = btoa(String.fromCharCode(...new Uint8Array(4800))) // 0.1 s of silence
const clip = { sample_rate: 24000, seconds: 0.1, visemes: [[0, 0], [0.02, 10]] as [number, number][], audio: pcm }

class FakeSource {
  buffer: unknown
  onended: (() => void) | null = null
  connect() {}
  start() {}
  stop() {}
}
class FakeContext {
  static state = 'running'
  outputLatency = 0
  destination = {}
  t0 = performance.now()
  get state() { return FakeContext.state }
  get currentTime() { return (performance.now() - this.t0) / 1000 }
  resume() { return Promise.resolve() }
  createBuffer(_c: number, length: number, rate: number) { return { duration: length / rate, getChannelData: () => new Float32Array(length) } }
  createBufferSource() { return new FakeSource() }
}

async function fresh() {
  vi.resetModules()
  return import('./naturalVoice')
}

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeContext)
  FakeContext.state = 'running'
  api.voiceStatus.mockReset().mockResolvedValue({ available: true })
  api.speech.mockReset().mockResolvedValue(clip)
})

describe('sentences', () => {
  it('splits so speech can start early, without breaking terms or leaving scraps', async () => {
    const { sentences } = await fresh()
    expect(sentences('What is a hash map? Why is lookup fast?  Explain.')).toEqual(['What is a hash map?', 'Why is lookup fast? Explain.'])
    expect(sentences('How would you use Node.js at 99.9% uptime?')).toEqual(['How would you use Node.js at 99.9% uptime?'])
    expect(sentences('no punctuation at all')).toEqual(['no punctuation at all'])
    expect(sentences('')).toEqual([])
    const long = sentences('word '.repeat(300))
    expect(long.every((s) => s.length <= 400)).toBe(true)
    expect(long.join(' ').split(' ')).toHaveLength(300)
  })
})

describe('mouth timing', () => {
  it('finds the shape for the moment being heard', async () => {
    const { shapeAt } = await fresh()
    const v: [number, number][] = [[0, 0], [0.1, 10], [0.2, 1]]
    expect([-1, 0, 0.05, 0.1, 0.19, 0.2, 9].map((t) => shapeAt(v, t))).toEqual([0, 0, 0, 10, 10, 1, 1])
    expect(shapeAt([], 1)).toBe(0)
  })
})

describe('speaking', () => {
  it('plays, exposes the mouth while it does, and clears it afterwards', async () => {
    const { speakNaturally } = await fresh()
    const { sceneBus } = await import('../studio/sceneBus')
    const started = vi.fn()
    const p = speakNaturally('Hello there, how are you?', 'af_heart', started)
    await vi.waitFor(() => expect(started).toHaveBeenCalled())
    expect(sceneBus.mouth).not.toBeNull()
    expect(await p).toBe('done')
    expect(sceneBus.mouth).toBeNull()
  })

  it('reports when it is not installed, so the browser voice can take over', async () => {
    api.voiceStatus.mockResolvedValue({ available: false })
    const { speakNaturally } = await fresh()
    expect(await speakNaturally('Hello there', 'af_heart')).toBe('unavailable')
    expect(api.speech).not.toHaveBeenCalled()
  })

  it('reports when the browser wants a click first', async () => {
    FakeContext.state = 'suspended'
    const { speakNaturally } = await fresh()
    expect(await speakNaturally('Hello there', 'af_heart')).toBe('blocked')
  })

  it('a new line replaces the old one, and stopping is immediate', async () => {
    const { speakNaturally, stopNaturalVoice, naturalVoiceSpeaking } = await fresh()
    const first = speakNaturally('This is the first line.', 'af_heart')
    const second = speakNaturally('This is the second line.', 'af_heart')
    expect(await first).toBe('cancelled')
    stopNaturalVoice()
    expect(await second).toBe('cancelled')
    expect(naturalVoiceSpeaking()).toBe(false)
  })

  it('makes each sentence once, one at a time, with the current line before prepared ones', async () => {
    let busy = 0
    let most = 0
    api.speech.mockImplementation(async () => {
      busy++
      most = Math.max(most, busy)
      await new Promise((r) => setTimeout(r, 5))
      busy--
      return clip
    })
    const { prepareSpeech, speakNaturally } = await fresh()
    void prepareSpeech('This one is for much later.', 'af_heart')
    expect(await speakNaturally('This is the first sentence. This is the second sentence.', 'af_heart')).toBe('done')
    expect(await speakNaturally('This is the first sentence. This is the second sentence.', 'af_heart')).toBe('done')
    expect(most).toBe(1)
    expect(api.speech).toHaveBeenCalledTimes(3)
  })
})
