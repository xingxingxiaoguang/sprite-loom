import { topology } from './outline-metrics.js'

// For each occupied cell take the midpoint of its widest interior span
// on the horizontal midline. No sample grid is involved in this test.
function anchors(mask, segments, n) {
  const hits = Array.from({ length: n }, () => [])
  for (const [ax, ay, bx, by] of segments) {
    const end = Math.min(n, Math.ceil(Math.max(ay, by) - 0.5))
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5)); y < end; y++) {
      hits[y].push(ax + ((bx - ax) * (y + 0.5 - ay)) / (by - ay))
    }
  }
  const points = new Map()
  for (const [y, xs] of hits.entries()) {
    xs.sort((a, b) => a - b)
    if (xs.length % 2) continue
    for (let i = 0; i < xs.length; i += 2)
      for (let x = Math.max(0, Math.floor(xs[i])); x < Math.min(n, xs[i + 1]); x++) {
        const q = y * n + x
        if (!mask[q]) continue
        const lo = Math.max(xs[i], x),
          hi = Math.min(xs[i + 1], x + 1)
        if (hi - lo > (points.get(q)?.width ?? 1e-9))
          points.set(q, { x: (lo + hi) / 2, y: y + 0.5, width: hi - lo })
      }
  }
  return points
}

// The start is interior. Reject every crossing, touch or collinear
// overlap with an exposed segment, even one shorter than a sample step.
export function staysInside(a, b, segments) {
  const x0 = Math.min(a.x, b.x),
    x1 = Math.max(a.x, b.x),
    y0 = Math.min(a.y, b.y),
    y1 = Math.max(a.y, b.y)
  const side = (x, y) => (x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)
  const same = (u, v) => (u > 1e-10 && v > 1e-10) || (u < -1e-10 && v < -1e-10)
  for (const [x, y, r, s] of segments) {
    if (Math.max(x, r) < x0 || Math.min(x, r) > x1 || Math.max(y, s) < y0 || Math.min(y, s) > y1) continue
    if (same(side(x, y), side(r, s))) continue
    const cross = (p) => (p.x - x) * (s - y) - (p.y - y) * (r - x)
    if (!same(cross(a), cross(b))) return false
  }
  return true
}

function candidate(a, b, n, mask, areas, cover) {
  const horizontal = Math.abs(Math.floor(b.x) - Math.floor(a.x)) >= Math.abs(b.y - a.y)
  const start = horizontal ? a.x : a.y,
    end = horizontal ? b.x : b.y
  const steps = Math.abs(Math.floor(end) - Math.floor(start))
  const cells = []
  let cost = 0
  for (let i = 1; i < steps; i++) {
    const t = (Math.floor(start) + i * Math.sign(end - start) + 0.5 - start) / (end - start)
    const x = Math.floor(a.x + t * (b.x - a.x)),
      y = Math.floor(a.y + t * (b.y - a.y))
    const q = y * n + x
    if (mask[q] || !cover[q] || areas[q] <= 0) return
    cells.push(q)
    cost += 1 - 2 * areas[q]
  }
  return { cells, cost, line: [a.x, a.y, b.x, b.y] }
}

export function sameBackground(before, after) {
  const map = new Map([[-1, -1]])
  const oldHoles = new Set()
  for (let i = 0; i < before.length; i++) {
    if (before[i] >= 0) continue
    if (before[i] < -1) oldHoles.add(before[i])
    if (after[i] >= 0) continue
    if (map.has(before[i]) && map.get(before[i]) !== after[i]) return false
    map.set(before[i], after[i])
  }
  return map.size === oldHoles.size + 1
}

export function preservePaths(original, areas, cover, segments, n) {
  const mask = original.slice(),
    links = []
  let labels = new Int32Array(mask.length)
  let shape = topology(mask, n, labels)
  if (shape.parts <= 1) return { mask, links }
  const points = anchors(mask, segments, n),
    options = []
  for (const [p, a] of points) {
    const x = p % n,
      y = Math.floor(p / n)
    for (let dy = 0; dy <= 4; dy++)
      for (let dx = dy ? -4 : 2; dx <= 4; dx++) {
        if (x + dx < 0 || x + dx >= n || y + dy >= n) continue
        const q = p + dy * n + dx,
          b = points.get(q)
        if (!b || labels[p] === labels[q]) continue
        const link = candidate(a, b, n, mask, areas, cover)
        if (link && staysInside(a, b, segments)) options.push({ ...link, p, q })
      }
  }
  options.sort((a, b) => a.cost - b.cost || a.p - b.p || a.q - b.q)
  for (const option of options) {
    const { p, q, cells } = option
    if (labels[p] === labels[q] || cells.some((k) => mask[k])) continue
    for (const k of cells) mask[k] = 1
    const next = new Int32Array(mask.length)
    const result = topology(mask, n, next)
    if (
      next[p] === next[q] &&
      cells.every((k) => next[k] === next[q]) &&
      result.parts === shape.parts - 1 &&
      result.holes === shape.holes &&
      sameBackground(labels, next)
    ) {
      labels = next
      shape = result
      links.push(option)
    } else for (const k of cells) mask[k] = 0
  }
  return { mask, links }
}
