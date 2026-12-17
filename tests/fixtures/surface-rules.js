import { neighbor } from '../../src/timing.js'
import { followStroke } from './outline-track.js'

// Partition a single visible face interval by its own pixel crossings.
// Parameters are barycentric along the piece, so the lists can be
// intersected even if the piece changes length or direction.
function spans([x, y], [u, v], n) {
  const cuts = [0, 1]
  for (const [a, b] of [
    [x, u],
    [y, v],
  ]) {
    for (let k = Math.floor(Math.min(a, b)) + 1; k < Math.max(a, b); k++) cuts.push((k - a) / (b - a))
  }
  cuts.sort((a, b) => a - b)
  const result = []
  for (let j = 1; j < cuts.length; j++) {
    const lo = cuts[j - 1],
      hi = cuts[j]
    if (hi === lo) continue
    const t = (lo + hi) / 2
    const q = n * Math.floor(y + t * (v - y)) + Math.floor(x + t * (u - x))
    result.push({ lo, hi, q })
  }
  return result
}

function intersect(left, middle, right, visit) {
  let a = 0,
    c = 0
  for (const b of middle) {
    while (left[a].hi <= b.lo) a++
    while (right[c].hi <= b.lo) c++
    let lo = b.lo
    while (lo < b.hi) {
      const l = left[a],
        r = right[c]
      const hi = Math.min(l.hi, b.hi, r.hi)
      visit(l.q, b.q, r.q, lo, hi)
      if (hi === l.hi) a++
      if (hi === r.hi) c++
      lo = hi
    }
  }
}

// A rule is indexed by the middle frame in the original timeline.
// Duplicate triples have exactly the same effect on every assignment.
// Retain a material witness to show *where* a forbidden turn occurred.
export function surfaceRules(frames, tracks, n, loop, dx = 0, dy = 0) {
  const buckets = frames.map(() => new Map())
  for (const [id, { track }] of tracks.entries()) {
    const views = frames.map((f) => {
      const result = followStroke(f.surface(), track)
      if (!result.points) return
      const points = result.points.map(([x, y]) => [x + dx, y + dy])
      return points.slice(1).map((b, i) => ({ spans: spans(points[i], b, n), a: points[i], b }))
    })
    for (const [t, bucket] of buckets.entries()) {
      const prev = neighbor(t, -1, frames.length, loop),
        next = neighbor(t, 1, frames.length, loop)
      if (!views[prev] || !views[t] || !views[next]) continue
      for (const [j, mid] of views[t].entries()) {
        const l = views[prev][j],
          r = views[next][j]
        const length = Math.hypot(mid.a[0] - mid.b[0], mid.a[1] - mid.b[1])
        intersect(l.spans, mid.spans, r.spans, (x, y, z, lo, hi) => {
          if ((hi - lo) * length < 1e-10 || (x === y && y === z)) return
          const first = frames[prev].base[x]
          if (first === frames[next].base[z] && first !== frames[t].base[y]) return
          const key = (x * n * n + y) * n * n + z
          if (!bucket.has(key)) {
            const u = (lo + hi) / 2
            const points = [l, mid, r].map(({ a, b }) => a.map((v, k) => v + u * (b[k] - v)))
            bucket.set(key, { cells: [x, y, z], points, id })
          }
        })
      }
    }
  }
  return buckets.map((bucket) => [...bucket.values()])
}

export function turnsOnSurface(a, b, c, { cells: [x, y, z] }) {
  return a[x] === c[z] && b[y] !== a[x]
}
