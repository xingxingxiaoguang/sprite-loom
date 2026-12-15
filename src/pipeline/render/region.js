import { neighbor } from '../../timing.js'

// A diagnostic is serializable. Only completed output frames see these bounds.
export function annotateRegion(stream, { hits, offsets, bounds }, n, loop = true) {
  const [x0, y0, x1, y1] = bounds
  const { frames } = stream
  const T = frames.length
  const changes = frames.map((frame, t) => {
    const prior = neighbor(t, -1, T, loop)
    const mask = new Uint8Array(n * n)
    frame.regionDiff = mask
    if (prior === null) return 0
    let count = 0
    const at = (t, x, y) => {
      const a = x + offsets[t].x,
        b = y + offsets[t].y
      return a >= 0 && a < n && b >= 0 && b < n ? b * n + a : -1
    }
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const k = at(t, x, y)
        const p = at(prior, x, y)
        if ((frame.pixels[k] ?? 0) !== (frames[prior].pixels[p] ?? 0)) {
          if (k >= 0) mask[k] = 1
          count++
        }
      }
    return count
  })
  const first = loop && T > 1 ? 0 : 1
  const clean = changes.filter(
    (_, i) => i >= first && !hits.includes(i) && !hits.includes(neighbor(i, -1, T, loop)),
  )
  const mean = (values) => values.reduce((s, x) => s + x, 0) / values.length
  stream.region = {
    mean: T > first ? mean(changes.slice(first)) : 0,
    normal: clean.length ? mean(clean) : null,
    pairs: clean.length,
    changes,
  }
}
