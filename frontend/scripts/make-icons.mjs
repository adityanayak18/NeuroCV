// Rasterises the app icon (same geometry as public/icons/icon.svg) to PNG without extra dependencies.
// Usage: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const over = (dst, src, a) => dst.map((v, i) => v * (1 - a) + src[i] * a)

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}

function render(size, { maskable = false } = {}) {
  const S = size / 512
  const raw = Buffer.alloc(size * (size * 4 + 1))
  const bg = hex('#0b0f14'), ring = hex('#a197ff'), c0 = hex('#7ddccf'), c1 = hex('#4fc9b9'), c2 = hex('#0d766c')
  const rx = maskable ? 0 : 112, scale = maskable ? 0.8 : 1 // maskable keeps the motif in the safe zone
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      let alpha = 0, col = [0, 0, 0]
      const ss = 4
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const px = (x + (sx + 0.5) / ss) / S, py = (y + (sy + 0.5) / ss) / S
        // rounded square
        const qx = Math.max(Math.abs(px - 256) - (256 - rx), 0), qy = Math.max(Math.abs(py - 256) - (256 - rx), 0)
        if (Math.hypot(qx, qy) > rx && rx > 0) continue
        let c = bg
        const d = Math.hypot(px - 256, py - 256) / scale
        if (Math.abs(d - 150) < 7) c = over(c, ring, 0.55)
        if (d < 104) {
          const g = Math.hypot(px - 256, py - 256 + 0.05 * 104 * scale) / (104 * scale)
          c = g < 0.55 ? mix(c0, c1, g / 0.55) : mix(c1, c2, Math.min(1, (g - 0.55) / 0.45))
          if (Math.hypot(px - (256 - 30 * scale), py - (256 - 34 * scale)) < 26 * scale) c = over(c, [255, 255, 255], 0.35)
        }
        col = col.map((v, i) => v + c[i]); alpha++
      }
      const o = y * (size * 4 + 1) + 1 + x * 4
      const n = ss * ss
      if (alpha) { raw[o] = col[0] / alpha; raw[o + 1] = col[1] / alpha; raw[o + 2] = col[2] / alpha }
      raw[o + 3] = Math.round((alpha / n) * 255)
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

writeFileSync(join(out, 'icon-192.png'), render(192))
writeFileSync(join(out, 'icon-512.png'), render(512))
writeFileSync(join(out, 'icon-maskable-512.png'), render(512, { maskable: true }))
console.log('✓ Icons written to public/icons')
