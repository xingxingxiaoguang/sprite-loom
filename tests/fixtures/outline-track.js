// A local address is valid only inside a clip with the same drawn topology.
// Depth increases towards the camera. Never quantize x or y before binding.
const eps = 1e-10
const lerp = (a, b, t) => a.map((v, i) => v + t * (b[i] - v))
const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

// Intersect the full line with a triangle using the three affine
// barycentric coordinates. Their zeroes are all possible entry/exit times.
function interval(face, a, b) {
  const {
    v: [p, q, r],
    d,
  } = face
  const weights = (x) => [cross(q, r, x) / d, cross(r, p, x) / d, cross(p, q, x) / d]
  const u = weights(a),
    v = weights(b)
  let lo = 0,
    hi = 1
  for (let k = 0; k < 3; k++) {
    if (u[k] < -eps && v[k] < -eps) return
    if (u[k] < -eps) lo = Math.max(lo, u[k] / (u[k] - v[k]))
    if (v[k] < -eps) hi = Math.min(hi, u[k] / (u[k] - v[k]))
  }
  if (hi - lo <= eps) return
  const z = (w) => w[0] * p[2] + w[1] * q[2] + w[2] * r[2]
  const offset = z(u),
    slope = z(v) - offset
  return { face, lo, hi, u, v, offset, slope }
}

export function projectedSurface(points, indices) {
  const faces = [],
    bins = new Map()
  function binsFor(minX, minY, maxX, maxY, visit) {
    for (let y = Math.floor(minY / 2); y <= Math.floor(maxY / 2); y++)
      for (let x = Math.floor(minX / 2); x <= Math.floor(maxX / 2); x++) visit(y * 65536 + x)
  }
  for (let i = 0; i < indices.length; i += 3) {
    const p = points[indices[i]],
      q = points[indices[i + 1]],
      r = points[indices[i + 2]]
    const d = cross(p, q, r),
      id = i / 3
    if (Math.abs(d) < eps) continue
    const face = { id, v: [p, q, r], d }
    faces[id] = face
    binsFor(
      Math.min(p[0], q[0], r[0]),
      Math.min(p[1], q[1], r[1]),
      Math.max(p[0], q[0], r[0]),
      Math.max(p[1], q[1], r[1]),
      (key) => {
        if (!bins.has(key)) bins.set(key, [])
        bins.get(key).push(face)
      },
    )
  }
  function along(a, b) {
    const seen = new Set(),
      spans = []
    binsFor(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), (key) => {
      for (const face of bins.get(key) ?? []) {
        if (seen.has(face)) continue
        seen.add(face)
        const hit = interval(face, a, b)
        if (hit) spans.push(hit)
      }
    })
    return spans
  }
  return { faces, along }
}

const project = (face, w) =>
  face.v[0].map((_, c) => w[0] * face.v[0][c] + w[1] * face.v[1][c] + w[2] * face.v[2][c])
const separates = (a, b) => a.some((x, k) => Math.abs(x - b[k]) > 1e-7)

// The upper depth envelope is piecewise linear. Split not just at
// triangle edges but also wherever overlapping depth functions cross.
export function bindStroke(surface, [x, y, r, s]) {
  const spans = surface.along([x, y], [r, s])
  const cuts = [0, 1]
  for (const [i, a] of spans.entries()) {
    cuts.push(a.lo, a.hi)
    for (let j = 0; j < i; j++) {
      const b = spans[j]
      const t = (b.offset - a.offset) / (a.slope - b.slope)
      if (t > Math.max(a.lo, b.lo) && t < Math.min(a.hi, b.hi)) cuts.push(t)
    }
  }
  cuts.sort((a, b) => a - b)
  const pieces = []
  let last
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i - 1],
      hi = cuts[i]
    if (hi - lo <= eps) continue
    const t = (lo + hi) / 2
    let best,
      z = -Infinity
    for (const g of spans) {
      if (g.lo > t || g.hi < t) continue
      const depth = g.offset + g.slope * t
      if (depth > z + eps || (Math.abs(depth - z) <= eps && g.face.id < best.face.id)) {
        best = g
        z = depth
      }
    }
    if (!best) return { reason: 'gap' }
    const { face, u, v } = best
    const a = lerp(u, v, lo),
      b = lerp(u, v, hi)
    if (last && separates(last, project(face, a))) return { reason: 'split' }
    last = project(face, b)
    if (pieces.at(-1)?.id === face.id) pieces.at(-1).b = b
    else pieces.push({ id: face.id, a, b })
  }
  return { pieces }
}

// On any shared interval depth difference is affine. Testing both ends
// catches arbitrarily short internal occlusions without a sample count.
export function followStroke(surface, track) {
  const points = []
  for (const part of track.pieces) {
    const face = surface.faces[part.id]
    if (!face) return { reason: 'collapsed' }
    const a = project(face, part.a),
      b = project(face, part.b)
    if (points.length && separates(points.at(-1), a)) return { reason: 'split' }
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < eps) return { reason: 'collapsed' }
    for (const g of surface.along(a, b)) {
      if (g.face === face) continue
      const diff = (t) => g.offset - a[2] + t * (g.slope - b[2] + a[2])
      const x = diff(g.lo),
        y = diff(g.hi)
      if (Math.max(x, y) > eps || (g.face.id < face.id && Math.min(x, y) >= -eps)) return { reason: 'hidden' }
    }
    if (!points.length) points.push(a)
    points.push(b)
  }
  return { points }
}
