// Union of opaque projected triangles. All directed segments have the
// interior on their positive-cross-product side, including around holes.
const cross = (a, b, x, y) => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
const eps = 1e-11

// Clip a directed edge against the half-planes of another triangle.
// With collinear edges inspect the exterior side. Opposite directions
// close a seam. Equal directions contribute once, by triangle order.
function covered(a, b, f, g) {
  let lo = 0,
    hi = 1
  for (let i = 0; i < 3; i++) {
    const p = g.v[i],
      q = g.v[(i + 1) % 3]
    const u = cross(p, q, a.x, a.y),
      v = cross(p, q, b.x, b.y)
    if (Math.abs(u) <= eps && Math.abs(v) <= eps) {
      const same = (b.x - a.x) * (q.x - p.x) + (b.y - a.y) * (q.y - p.y) > 0
      if (same && f.order < g.order) return
      continue
    }
    if (u < 0 && v < 0) return
    if (u < 0) lo = Math.max(lo, u / (u - v))
    if (v < 0) hi = Math.min(hi, u / (u - v))
    if (hi <= lo) return
  }
  return [lo, hi]
}

export function silhouette(points, topology) {
  const count = points.length,
    edges = new Map(),
    bins = new Map()
  const xy = points.map(([x, y], i) => ({ x, y, i }))
  // Broad phase only. An edge crossing a bin boundary queries both bins.
  function eachBin(x0, y0, x1, y1, visit) {
    for (let y = Math.floor(y0 / 2); y <= Math.floor(y1 / 2); y++)
      for (let x = Math.floor(x0 / 2); x <= Math.floor(x1 / 2); x++) visit(x + 65536 * y)
  }
  for (let k = 0; k < topology.length; k += 3) {
    const a = xy[topology[k]],
      b = xy[topology[k + 1]],
      c = xy[topology[k + 2]]
    const d = cross(a, b, c.x, c.y)
    if (Math.abs(d) <= eps) continue
    const v = d > 0 ? [a, b, c] : [a, c, b]
    const f = {
      v,
      order: k,
      last: -1,
      x0: Math.min(a.x, b.x, c.x),
      x1: Math.max(a.x, b.x, c.x),
      y0: Math.min(a.y, b.y, c.y),
      y1: Math.max(a.y, b.y, c.y),
    }
    eachBin(f.x0, f.y0, f.x1, f.y1, (bin) => {
      if (!bins.has(bin)) bins.set(bin, [])
      bins.get(bin).push(f)
    })
    for (let i = 0; i < 3; i++) {
      const p = v[i],
        q = v[(i + 1) % 3]
      const key = Math.min(p.i, q.i) * count + Math.max(p.i, q.i)
      const prev = edges.get(key)
      if (!prev) edges.set(key, { a: p, b: q, f })
      else if (prev.a !== p) prev.interior = true
    }
  }
  const segments = []
  let serial = 0
  for (const { a, b, f, interior } of edges.values()) {
    if (interior) continue
    const x0 = Math.min(a.x, b.x),
      x1 = Math.max(a.x, b.x),
      y0 = Math.min(a.y, b.y),
      y1 = Math.max(a.y, b.y)
    const intervals = []
    serial++
    eachBin(x0, y0, x1, y1, (bin) => {
      for (const g of bins.get(bin) ?? []) {
        if (g === f || g.last === serial) continue
        g.last = serial
        if (g.x1 < x0 || g.x0 > x1 || g.y1 < y0 || g.y0 > y1) continue
        const hit = covered(a, b, f, g)
        if (hit) intervals.push(hit)
      }
    })
    function emit(lo, hi) {
      if (hi - lo <= eps) return
      const dx = b.x - a.x,
        dy = b.y - a.y
      segments.push([a.x + lo * dx, a.y + lo * dy, a.x + hi * dx, a.y + hi * dy])
    }
    let t = 0
    for (const [lo, hi] of intervals.sort((p, q) => p[0] - q[0])) {
      emit(t, lo)
      t = Math.max(t, hi)
      if (t >= 1) break
    }
    emit(t, 1)
  }
  return segments
}

// Green's theorem, per pixel. Integrate clamp(x-column,0,1) dy in the
// pixel's y strip. This primitive is linear between grid crossings.
export function integrate(segments, n, dx = 0, dy = 0) {
  const areas = new Float64Array(n * n)
  let total = 0
  for (const [ax, ay, bx, by] of segments) {
    const x = ax + dx,
      y = ay + dy,
      u = bx - ax,
      v = by - ay
    if (!v) continue
    total += (x + u / 2) * v
    const ts = [0, 1]
    function cuts(start, step) {
      for (let i = Math.floor(Math.min(start, start + step)) + 1; i < Math.max(start, start + step); i++) {
        ts.push((i - start) / step)
      }
    }
    cuts(x, u)
    cuts(y, v)
    ts.sort((a, b) => a - b)
    for (let i = 1; i < ts.length; i++) {
      const mid = (ts[i - 1] + ts[i]) / 2,
        j = Math.floor(y + v * mid)
      if (j < 0 || j >= n) continue
      const center = x + u * mid,
        k = Math.floor(center),
        height = v * (ts[i] - ts[i - 1])
      for (let col = 0; col < k && col < n; col++) areas[j * n + col] += height
      if (k >= 0 && k < n) areas[j * n + k] += (center - k) * height
    }
  }
  for (let q = 0; q < areas.length; q++) {
    const c = areas[q]
    if (!Number.isFinite(c) || c < -1e-7 || c > 1 + 1e-7) throw Error('剪影边界不闭合 ' + [q, c].join(' '))
    areas[q] = Math.min(1, Math.max(0, c))
  }
  return { areas, total }
}

// Mirror the raster pass's actual draw ranges. Material groups may omit
// faces from the index buffer. Collect the active indices once per clip.
export function drawnIndices(cache) {
  const drawn = []
  for (const { faceStart, batches } of cache.layouts) {
    for (const { start, count } of batches) {
      const first = 3 * faceStart + start
      for (let k = first; k < first + count; k++) drawn.push(cache.topology[k])
    }
  }
  return drawn
}

export function projectedPoints({ data, delta }) {
  return Array.from({ length: data.length / 4 }, (_, i) => [
    data[4 * i] + (delta?.[2 * i] ?? 0),
    data[4 * i + 1] + (delta?.[2 * i + 1] ?? 0),
    data[4 * i + 2],
  ])
}

export function outlineProjector(cache) {
  const drawn = drawnIndices(cache)
  return (views) => silhouette(projectedPoints(views), drawn)
}
