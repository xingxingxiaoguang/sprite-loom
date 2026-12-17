// Orthographic, larger z in front. Clip polygons before evaluating any shade.
// A plane is ax + by + c >= 0. All returned polygons wind counterclockwise.
const eps = 1e-11
const evalAt = (l, p) => l[0] * p[0] + l[1] * p[1] + l[2]
const left = (a, b) => [a[1] - b[1], b[0] - a[0], a[0] * b[1] - b[0] * a[1]]
const boundary = (p) => p.map((a, i) => left(a, p[(i + 1) % p.length]))
const scaled = (v, k) => v.map((x) => x * k)

export function polygonArea(p) {
  let area = 0
  for (let j = 2; j < p.length; j++) {
    const a = p[0],
      b = p[j - 1],
      c = p[j]
    area += (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
  }
  return area / 2
}

function clip(poly, plane, outside) {
  let a = poly.at(-1),
    u = evalAt(plane, a)
  const inside = []
  for (const b of poly) {
    const v = evalAt(plane, b)
    if (u < 0 !== v < 0) {
      const t = u / (u - v)
      const pt = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
      inside.push(pt)
      outside?.push(pt)
    }
    if (v >= 0) inside.push(b)
    else outside?.push(b)
    a = b
    u = v
  }
  return inside
}

export function projectedFace(id, points) {
  const [a, b, c] = points
  const det = 2 * polygonArea(points)
  if (Math.abs(det) < eps) return null
  const u = scaled(left(c, a), 1 / det),
    v = scaled(left(a, b), 1 / det)
  const z = u.map((k, i) => k * (b[2] - a[2]) + v[i] * (c[2] - a[2]) + (i === 2 ? a[2] : 0))
  const vertices = det > 0 ? points : [a, c, b]
  return { id, det, u, v, z, points, vertices, edges: boundary(vertices) }
}

function remove(poly, planes, result) {
  // If there is no intersection, do not fragment a surviving polygon.
  for (const l of planes)
    if (poly.every((p) => evalAt(l, p) < 0)) {
      result.push(poly)
      return
    }
  const start = result.length
  let inner = poly
  for (const l of planes) {
    const out = []
    inner = clip(inner, l, out)
    if (polygonArea(inner) <= eps) {
      result.length = start
      result.push(poly)
      return
    }
    if (polygonArea(out) > eps) result.push(out)
  }
}

function put(view, f, poly, q, n) {
  const area = polygonArea(poly)
  if (area <= eps) return
  const uv = poly.map((p) => [evalAt(f.u, p), evalAt(f.v, p)])
  if (f.det < 0) uv.reverse()
  let layer = view.get(f.id)
  if (!layer) {
    layer = { ...f, n, parts: [] }
    view.set(f.id, layer)
  }
  layer.parts.push({ poly, q, area, uv })
}

export function visibleCells(faces, n) {
  const cells = new Array(n * n)
  for (const f of faces) {
    if (!f) continue
    const [a, b, c] = f.vertices
    const xmin = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
    const xmax = Math.min(n, Math.ceil(Math.max(a[0], b[0], c[0])))
    const ymin = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
    const ymax = Math.min(n, Math.ceil(Math.max(a[1], b[1], c[1])))
    for (let y = ymin; y < ymax; y++) {
      let strip = clip(f.vertices, [0, 1, -y])
      if (!strip.length) continue
      strip = clip(strip, [0, -1, y + 1])
      if (polygonArea(strip) <= eps) continue
      for (let x = xmin; x < xmax; x++) {
        let poly = clip(strip, [1, 0, -x])
        if (!poly.length) continue
        poly = clip(poly, [-1, 0, x + 1])
        if (polygonArea(poly) > eps) (cells[y * n + x] ??= []).push({ f, poly })
      }
    }
  }
  const view = new Map()
  for (let q = 0; q < cells.length; q++) {
    const candidates = cells[q]
    if (!candidates) continue
    for (const { f, poly } of candidates) {
      let parts = [poly]
      for (const { f: g } of candidates) {
        if (g === f) continue
        const front = [g.z[0] - f.z[0], g.z[1] - f.z[1], g.z[2] - f.z[2] + (g.id < f.id ? eps : -eps)]
        if (poly.every((p) => evalAt(front, p) < 0)) continue
        const next = [],
          planes = [...g.edges, front]
        for (const p of parts) remove(p, planes, next)
        parts = next
        if (!parts.length) break
      }
      for (const p of parts) put(view, f, p, q, n)
    }
  }
  return view
}

// Broad planes can cover thousands of cells. Reproject the fragment's
// bounds once instead of comparing every pair of cells of that face.
function nearby(layer) {
  const index = new Map()
  for (const r of layer.parts) {
    if (!index.has(r.q)) index.set(r.q, [])
    index.get(r.q).push(r)
  }
  const {
    points: [a, b, c],
    n,
  } = layer
  return (poly) => {
    let x0 = n,
      x1 = 0,
      y0 = n,
      y1 = 0
    for (const [u, v] of poly) {
      const x = a[0] * (1 - u - v) + b[0] * u + c[0] * v
      const y = a[1] * (1 - u - v) + b[1] * u + c[1] * v
      x0 = Math.min(x0, Math.floor(x))
      x1 = Math.max(x1, Math.ceil(x))
      y0 = Math.min(y0, Math.floor(y))
      y1 = Math.max(y1, Math.ceil(y))
    }
    const result = []
    for (let y = Math.max(y0, 0); y < Math.min(y1, n); y++)
      for (let x = Math.max(x0, 0); x < Math.min(x1, n); x++) {
        const bucket = index.get(y * n + x)
        if (bucket) for (const r of bucket) result.push(r)
      }
    return result
  }
}

// Match only the intersection of both visible fragments in the original
// face's barycentric domain. Use the smaller projected area to avoid
// overweighting a surface seen nearly edge-on in either pose.
export function linkSurfaces(before, after, visit) {
  for (const [id, a] of before) {
    const b = after.get(id)
    if (!b || Math.sign(a.det) !== Math.sign(b.det)) continue
    const scale = Math.min(Math.abs(a.det), Math.abs(b.det))
    const lookup = b.parts.length > 12 ? nearby(b) : null
    for (const p of a.parts) {
      const edges = boundary(p.uv)
      for (const r of lookup ? lookup(p.uv) : b.parts) {
        let overlap = r.uv
        for (const l of edges) {
          overlap = clip(overlap, l)
          if (!overlap.length) break
        }
        const w = polygonArea(overlap) * scale
        if (w > eps) visit(p.q, r.q, w)
      }
    }
  }
}
