/**
 * The few places where JavaScript and Python disagree about text and numbers. The engine is a port of the Python
 * one and must give identical results (see frontend/parity), so it uses these instead of the built-ins.
 */

/** Python's `\s`, `\w` and `\d` for Unicode text, for use inside a character class with the `u` flag. */
export const S = '\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
export const W = '\\p{L}\\p{N}_'
export const D = '\\p{Nd}'
/** Python's `\b`: JavaScript's only knows ASCII letters. */
export const B = `(?:(?<=[${W}])(?![${W}])|(?<![${W}])(?=[${W}]))`

/** A regular expression written with `<s>`, `<w>`, `<d>` (class contents) and `<b>` (word boundary). */
export function rx(source: string, flags = ''): RegExp {
  return new RegExp(source.replaceAll('<b>', B).replaceAll('<s>', S).replaceAll('<w>', W).replaceAll('<d>', D), `u${flags}`)
}

const STRIP = rx('^[<s>]+|[<s>]+$', 'g')
const STRIP_START = rx('^[<s>]+')
const SPACES = rx('[<s>]+')

export const strip = (s: string): string => s.replace(STRIP, '')
export const stripStart = (s: string): string => s.replace(STRIP_START, '')
export const splitWords = (s: string): string[] => s.split(SPACES).filter(Boolean)
/** `" ".join(s.split())` */
export const collapse = (s: string): string => splitWords(s).join(' ')

/** Length and slicing by character, not by UTF-16 unit (they differ for emoji). */
export const len = (s: string): number => {
  let n = 0
  for (const _ of s) n++
  return n
}
export const head = (s: string, n: number): string => (s.length <= n ? s : [...s].slice(0, n).join(''))

/** `str.splitlines()` */
export function splitLines(s: string): string[] {
  // eslint-disable-next-line no-control-regex
  const lines = s.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/)
  if (lines.at(-1) === '') lines.pop()
  return lines
}

/** Correctly rounded, ties to even, like Python's `round(x, n)` and `f"{x:.nf}"` (toFixed sends ties upwards). */
export function fixed(x: number, n: number): string {
  const a = Math.abs(x)
  const exact = a.toFixed(n + 60)
  const cut = exact.length - 60
  let out = a.toFixed(n)
  if (/^50*$/.test(exact.slice(cut))) {
    const down = exact.slice(0, cut).replace(/\.$/, '')
    if (Number(down.at(-1)) % 2 === 0) out = down
  }
  return x < 0 || Object.is(x, -0) ? `-${out}` : out
}
export const round = (x: number, n = 0): number => Number(fixed(x, n)) + 0

/** `str()` of a float: whole numbers keep their ".0". */
export const float = (x: number): string => (Number.isInteger(x) ? `${x}.0` : String(x))

/** `sum()` of floats, which Python 3.12+ computes with Neumaier compensation. */
export function sum(xs: number[]): number {
  let total = 0
  let c = 0
  for (const x of xs) {
    const t = total + x
    c += Math.abs(total) >= Math.abs(x) ? total - t + x : x - t + total
    total = t
  }
  return total + c
}

/** `text.format(name=value)` for one placeholder. */
export const fill = (template: string, name: string, value: string): string => template.replaceAll(`{${name}}`, () => value)

export const compare = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0)

/** SHA-1 as hex. Only used for stable ids, never for security. */
export function sha1(text: string): string {
  const msg = new TextEncoder().encode(text)
  const words = new Uint32Array((((msg.length + 8) >> 6) + 1) * 16)
  msg.forEach((b, i) => { words[i >> 2]! |= b << (24 - (i % 4) * 8) })
  words[msg.length >> 2]! |= 0x80 << (24 - (msg.length % 4) * 8)
  words[words.length - 1] = msg.length * 8
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]
  const w = new Uint32Array(80)
  const rol = (x: number, n: number) => (x << n) | (x >>> (32 - n))
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d, e] = h as [number, number, number, number, number]
    for (let i = 0; i < 80; i++) {
      w[i] = i < 16 ? words[block + i]! : rol(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1)
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] as const
        : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] as const
          : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] as const : [b ^ c ^ d, 0xca62c1d6] as const
      const t = (rol(a, 5) + f + e + k + w[i]!) | 0
      e = d
      d = c
      c = rol(b, 30)
      b = a
      a = t
    }
    ;[a, b, c, d, e].forEach((v, i) => { h[i] = (h[i]! + v) >>> 0 })
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('')
}
