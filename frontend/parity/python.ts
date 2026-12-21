/** Python's `random.Random(seed)` for text seeds, so tests can make the same choices as the recorded run. */
import { createHash } from 'node:crypto'
import type { Rng } from '../src/engine/selection'

export function pythonRandom(seed: string): Rng {
  const bytes = Buffer.from(seed, 'utf8')
  // The seed text and its hash as one big integer, split into 32-bit words from the low end.
  const all = Buffer.concat([bytes, createHash('sha512').update(bytes).digest()])
  const key: number[] = []
  for (let end = all.length; end > 0; end -= 4) {
    let word = 0
    for (let i = Math.max(0, end - 4); i < end; i++) word = word * 256 + all[i]!
    key.push(word)
  }
  while (key.length > 1 && key.at(-1) === 0) key.pop()

  const mt = new Uint32Array(624)
  mt[0] = 19650218
  for (let i = 1; i < 624; i++) mt[i] = Math.imul(1812433253, mt[i - 1]! ^ (mt[i - 1]! >>> 30)) + i
  let i = 1
  let j = 0
  const step = () => {
    if (++i >= 624) {
      mt[0] = mt[623]!
      i = 1
    }
  }
  for (let k = Math.max(624, key.length); k > 0; k--) {
    mt[i] = (mt[i]! ^ Math.imul(mt[i - 1]! ^ (mt[i - 1]! >>> 30), 1664525)) + key[j]! + j
    step()
    if (++j >= key.length) j = 0
  }
  for (let k = 623; k > 0; k--) {
    mt[i] = (mt[i]! ^ Math.imul(mt[i - 1]! ^ (mt[i - 1]! >>> 30), 1566083941)) - i
    step()
  }
  mt[0] = 0x80000000

  let at = 624
  const next = (): number => {
    if (at >= 624) {
      for (let k = 0; k < 624; k++) {
        const y = (mt[k]! & 0x80000000) | (mt[(k + 1) % 624]! & 0x7fffffff)
        mt[k] = mt[(k + 397) % 624]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0)
      }
      at = 0
    }
    let y = mt[at++]!
    y ^= y >>> 11
    y ^= (y << 7) & 0x9d2c5680
    y ^= (y << 15) & 0xefc60000
    return (y ^ (y >>> 18)) >>> 0
  }
  return {
    random: () => ((next() >>> 5) * 67108864 + (next() >>> 6)) / 9007199254740992,
    below: (n) => {
      const bits = 32 - Math.clz32(n)
      let r = next() >>> (32 - bits)
      while (r >= n) r = next() >>> (32 - bits)
      return r
    },
  }
}
