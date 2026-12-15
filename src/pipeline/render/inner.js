import { neighbor } from '../../timing.js'

// Collect one directed boundary between each pair of adjacent output cells.
// Positive means the second cell is behind the first. Only the farther side
// receives ink, so a thin foreground limb keeps its original width.
const clamp = (v) => Math.max(0, Math.min(1, v))

export function innerEdges(depth, normals, n, S, depthScale, style) {
  const width = n * S
  const edges = new Int8Array(n * n * 2)
  const depthWeight = style.innerDepth / 100
  const creaseWeight = style.innerCrease / 100
  const half = Math.floor(S / 2)

  function boundary(start, step, across) {
    let sum = 0
    let support = 0
    for (let lane = 0; lane < S; lane++) {
      let best = 0
      let i = start + lane * across + half * step
      if (!Number.isFinite(depth[i]) || !Number.isFinite(depth[i + S * step])) continue
      for (let s = 0; s < S; s++, i += step) {
        const j = i + step
        if (!Number.isFinite(depth[j])) {
          best = 0
          break
        }
        const delta = depth[i] - depth[j]
        // Subtract the local slope so a tilted plane doesn't become a stripe.
        const before = depth[i - step]
        const after = depth[j + step]
        const slope = Math.max(
          Number.isFinite(before) ? Math.abs(before - depth[i]) : 0,
          Number.isFinite(after) ? Math.abs(after - depth[j]) : 0,
        )
        const gap = (Math.abs(delta) - slope) * depthScale
        let score = depthWeight * clamp((gap - 0.8) / 1.5)
        if (normals && score < creaseWeight) {
          const a = i * 3
          const b = j * 3
          const dot =
            normals[a] * normals[b] + normals[a + 1] * normals[b + 1] + normals[a + 2] * normals[b + 2]
          score = Math.max(score, creaseWeight * clamp((0.52 - dot) / 0.52))
        }
        if (score > Math.abs(best)) best = delta < 0 ? -score : score
      }
      sum += best
      support += Math.sign(best)
    }
    // A single subpixel hit (or opposing sides of a tiny feature) is not a line.
    return Math.abs(support) < S / 2 ? 0 : Math.round((127 * sum) / S)
  }

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const p = (y * n + x) * 2
      const origin = (y * width + x) * S
      if (x + 1 < n) edges[p] = boundary(origin, 1, width)
      if (y + 1 < n) edges[p + 1] = boundary(origin, width, 1)
    }
  }
  return edges
}

// Color can attenuate a geometric line, never create one from a texture.
function similarity(a, b) {
  const dr = (a & 255) - (b & 255)
  const dg = ((a >>> 8) & 255) - ((b >>> 8) & 255)
  const db = ((a >>> 16) & 255) - ((b >>> 16) & 255)
  const contrast = Math.sqrt(0.25 * dr * dr + 0.6 * dg * dg + 0.15 * db * db)
  return 1 - 0.85 * clamp((contrast - 18) / 88)
}

function weights({ edges, color }, mask, n, adaptive) {
  const ink = new Float32Array(n * n)
  function add(k, q, value) {
    if (!value || !mask[q]) return
    const dest = value > 0 ? q : k
    const amount = (Math.abs(value) / 127) * (adaptive ? similarity(color[k], color[q]) : 1)
    ink[dest] = Math.max(ink[dest], amount)
  }
  for (let k = 0; k < mask.length; k++) {
    if (!mask[k]) continue
    add(k, k + 1, edges[k * 2])
    add(k, k + n, edges[k * 2 + 1])
  }
  return ink
}

export function innerPaint(samples, masks, tracks, n, style, loop = false) {
  const ink = samples.map((s, t) => weights(s, masks[t], n, style.innerAdaptive))
  const custom = style.innerColor !== 'auto'
  const rgb = custom ? parseInt(style.innerColor.slice(1), 16) : 0
  const labels = samples.map((s) => s.regions ?? s.owner)

  // Only damp weak, isolated evidence. Never drag a line into a different
  // pose or across a reveal. Only confirmed loops share a seam.
  function supported(t, k, other) {
    if (!ink[other]) return false
    const id = labels[t][k] - 1
    const a = tracks[t][id]
    const b = tracks[other][id]
    const x = (k % n) + b.x - a.x
    const y = Math.floor(k / n) + b.y - a.y
    if (x < 0 || x >= n || y < 0 || y >= n) return false
    const q = y * n + x
    return labels[other][q] === id + 1 && ink[other][q] >= ink[t][k] * 0.5
  }

  return (pixels, t) => {
    const prior = neighbor(t, -1, samples.length, loop),
      next = neighbor(t, 1, samples.length, loop)
    for (let k = 0; k < pixels.length; k++) {
      let w = ink[t][k]
      if (!w) continue
      if (w < 0.75 && samples.length > 1 && !supported(t, k, prior) && !supported(t, k, next))
        w *= 0.5 + (0.5 * w) / 0.75
      const mix = (w * style.innerStrength) / 100
      const c = pixels[k]
      const r = c & 255
      const g = (c >>> 8) & 255
      const b = (c >>> 16) & 255
      const red = Math.round(r + ((custom ? rgb >>> 16 : r * 0.18) - r) * mix)
      const green = Math.round(g + ((custom ? (rgb >>> 8) & 255 : g * 0.18) - g) * mix)
      const blue = Math.round(b + ((custom ? rgb & 255 : b * 0.18) - b) * mix)
      pixels[k] = (c & 0xff000000) | (blue << 16) | (green << 8) | red
    }
  }
}
