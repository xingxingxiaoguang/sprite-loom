import { neighbor } from '../../timing.js'
import { annotateRegion } from './region.js'
import { innerPaint } from './inner.js'

// Exact two-state dynamic programming on a chain with an optional closing edge. c[t] is the fraction
// of this cell covered by visible geometry. No history can paint empty cells.
export function solveMask(c, penalty, loop = true) {
  const T = c.length,
    prev = new Uint8Array(2 * T),
    result = new Uint8Array(T)
  let best = Infinity
  for (const first of [1, 0]) {
    let a = first || c[0] >= 0.94 ? Infinity : c[0]
    let b = !first || c[0] <= 0.06 ? Infinity : 1 - c[0]
    for (let t = 1; t < T; t++) {
      const from0 = a > b + penalty,
        from1 = b <= a + penalty
      prev[2 * t] = +from0
      prev[2 * t + 1] = +from1
      const newA = c[t] >= 0.94 ? Infinity : c[t] + (from0 ? b + penalty : a)
      b = c[t] <= 0.06 ? Infinity : 1 - c[t] + (from1 ? b : a + penalty)
      a = newA
    }
    for (const last of [1, 0]) {
      const cost = (last ? b : a) + (!loop || first === last ? 0 : penalty)
      if (cost >= best) continue
      best = cost
      result[T - 1] = last
      for (let t = T - 1; t > 0; t--) result[t - 1] = prev[t * 2 + result[t]]
    }
  }
  return result
}
function temporal(samples, tracks, n, penalty, loop) {
  const masks = samples.map((s) => Uint8Array.from(s.cover, (v) => v >= 0.5))
  if (!penalty) return masks
  const seen = new Set(),
    T = samples.length,
    c = new Float32Array(T),
    pos = new Int32Array(T)
  for (let t = 0; t < T; t++) {
    const { cover, regions, owner } = samples[t]
    for (let k = 0; k < n * n; k++) {
      if (cover[k] <= 0.06 || cover[k] >= 0.94) continue
      const id = (regions ?? owner)[k] - 1
      const x = (k % n) - tracks[t][id].x,
        y = Math.floor(k / n) - tracks[t][id].y
      const key = id + ',' + x + ',' + y
      if (seen.has(key)) continue
      seen.add(key)
      for (let i = 0; i < T; i++) {
        const a = x + tracks[i][id].x,
          b = y + tracks[i][id].y,
          q = b * n + a
        const visible =
          a >= 0 && b >= 0 && a < n && b < n && (samples[i].regions ?? samples[i].owner)[q] === id + 1
        pos[i] = visible ? q : -1
        c[i] = visible ? samples[i].cover[q] : 0
      }
      const selected = solveMask(c, penalty, loop)
      for (let i = 0; i < T; i++) if (pos[i] !== -1) masks[i][pos[i]] = selected[i]
    }
  }
  return masks
}

export function paint(color, mask, n, outline) {
  const pixels = new Uint32Array(n * n)
  for (let k = 0; k < n * n; k++) {
    if (mask[k]) pixels[k] = color[k]
    else if (
      outline &&
      ((k % n && mask[k - 1]) || (k % n < n - 1 && mask[k + 1]) || mask[k - n] || mask[k + n])
    )
      pixels[k] = 0xff251827
  }
  return pixels
}

// Test each foreground cell in the moving coordinates of its owner, in both
// directions. Count entering and vacated screen locations, not surface swaps
// underneath an opaque silhouette. The highlight always uses current coordinates.
export function renderFrames(
  samples,
  { tracks, n, outline, edgeStrength = 0, diagnostic, inner, loop = true },
) {
  const masks = temporal(samples, tracks, n, edgeStrength * 0.004, loop)
  const ink = inner && innerPaint(samples, masks, tracks, n, inner, loop)
  const wrap = loop && samples.length > 1
  const pairs = samples.length - 1 + Number(wrap)
  let sum = 0,
    clipped = false
  const frames = samples.map(({ color, owner, regions, groupCount, unassigned }, i) => {
    const startSum = sum
    let edge = false
    // Refitting can renumber groups. Measure every frame in the original motion coordinates.
    const label = regions || owner
    const j = neighbor(i, -1, samples.length, wrap) ?? i
    const mask = masks[i],
      prev = masks[j],
      diff = new Uint8Array(n * n)
    const shifts = tracks[i].map(({ x, y }, id) => [x - tracks[j][id].x, y - tracks[j][id].y])
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const k = y * n + x
        if (mask[k]) {
          const [dx, dy] = shifts[label[k] - 1]
          const a = x - dx,
            b = y - dy
          if (a < 0 || a >= n || b < 0 || b >= n || !prev[b * n + a]) diff[k] = 1
          if (x === 0 || x === n - 1 || y === 0 || y === n - 1) edge = true
        }
        if (prev[k]) {
          const [dx, dy] = shifts[(samples[j].regions || samples[j].owner)[k] - 1]
          const a = x + dx,
            b = y + dy
          if (a < 0 || a >= n || b < 0 || b >= n) sum++
          else if (!mask[b * n + a]) diff[b * n + a] = 1
        }
      }
    for (const v of diff) sum += v
    const pixels = paint(color, mask, n, outline)
    if (outline && !edge) {
      for (let k = 0; k < n; k++)
        if (pixels[k] || pixels[n * (n - 1) + k] || pixels[n * k] || pixels[n * k + n - 1]) {
          edge = true
          break
        }
    }
    clipped ||= edge
    if (ink) ink(pixels, i)
    return {
      ...(samples[i].details && { details: samples[i].details }),
      labels: owner,
      groupCount,
      unassigned,
      pixels,
      diff,
      changed: sum - startSum,
      clipped: edge,
    }
  })
  const stream = { frames, pairs, mean: pairs ? sum / pairs : 0, clipped }
  if (diagnostic) annotateRegion(stream, diagnostic, n, wrap)
  return stream
}
