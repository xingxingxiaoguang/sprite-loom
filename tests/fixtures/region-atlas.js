// Build a map of source texels to representative texels *before* camera
// projection. Mesh components remain separate even when UVs overlap.
import { colorDistance } from '../../src/pipeline/render/resolve.js'

// Exact extent of a triangle clipped to each horizontal texel strip.
// A sliver counts even when it misses every texel center.
export function spans(points, visit) {
  const [[ax, ay], [bx, by], [cx, cy]] = points
  if (Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) < 1e-10) return
  const end = Math.ceil(Math.max(ay, by, cy))
  for (let y = Math.floor(Math.min(ay, by, cy)); y < end; y++) {
    let lo = Infinity,
      hi = -Infinity
    for (let i = 0; i < 3; i++) {
      let [x0, y0] = points[i],
        [x1, y1] = points[(i + 1) % 3]
      if (y0 > y1) {
        ;[x0, y0, x1, y1] = [x1, y1, x0, y0]
      }
      if (y1 < y || y0 > y + 1) continue
      const slope = y0 === y1 ? 0 : (x1 - x0) / (y1 - y0)
      const a = y0 < y ? x0 + (y - y0) * slope : x0
      const b = y1 > y + 1 ? x1 + (y + 1 - y1) * slope : x1
      lo = Math.min(lo, a, b)
      hi = Math.max(hi, a, b)
    }
    if (hi > lo) visit(y, Math.floor(lo), Math.ceil(hi))
  }
}

// A component uses only covered texels, in its own bounding rectangle.
// 0 = outside, -1 = unclaimed, otherwise (absolute source index + 1).
function paint(component, sample, stats, refine) {
  const [width] = sample.size
  let x = Infinity,
    y = Infinity,
    right = 0,
    bottom = 0
  for (const { points } of component)
    for (const [a, b] of points) {
      x = Math.min(x, Math.floor(a))
      y = Math.min(y, Math.floor(b))
      right = Math.max(right, Math.ceil(a))
      bottom = Math.max(bottom, Math.ceil(b))
    }
  const stride = right - x
  const size = stride * (bottom - y)
  const owner = new Int32Array(size)
  for (const { points } of component)
    spans(points, (row, a, b) => {
      const start = (row - y) * stride - x
      owner.fill(-1, start + a, start + b)
    })
  const absolute = (q) => (Math.floor(q / stride) + y) * width + x + (q % stride)
  const raw = new Uint32Array(size),
    next = new Int32Array(size)
  const colors = new Map()
  // Linked lists in scan order avoid allocating an object for every texel.
  for (let q = size - 1; q >= 0; q--) {
    if (!owner[q]) continue
    stats.texels++
    const rgb = (raw[q] = sample.pigmentAt(absolute(q)))
    let bucket = colors.get(rgb)
    if (!bucket) {
      bucket = { rgb, count: 0, first: -1 }
      colors.set(rgb, bucket)
    }
    next[q] = bucket.first
    bucket.first = q
    bucket.count++
  }
  const queue = new Int32Array(size)
  const split = refine?.({ sample, raw, stride, absolute, stats })
  for (const { rgb, first } of [...colors.values()].sort((a, b) => b.count - a.count || a.rgb - b.rgb)) {
    for (let seed = first; seed >= 0; seed = next[seed]) {
      if (owner[seed] !== -1) continue
      stats.regions++
      const label = absolute(seed) + 1
      owner[seed] = label
      let count = 1
      queue[0] = seed
      function grow(q, prior) {
        if (owner[q] !== -1 || colorDistance(raw[q], prior) > 10 || colorDistance(raw[q], rgb) > 20) return
        owner[q] = label
        queue[count++] = q
        if (raw[q] !== rgb) stats.mapped++
      }
      for (let j = 0; j < count; j++) {
        const q = queue[j],
          col = q % stride
        if (col > 0) grow(q - 1, raw[q])
        if (col + 1 < stride) grow(q + 1, raw[q])
        if (q >= stride) grow(q - stride, raw[q])
        if (q + stride < size) grow(q + stride, raw[q])
      }
      split?.partition(queue, count)
    }
  }
  const chart = stats.charts
  const center = split?.center,
    small = split?.small
  return (index, variant) => {
    const dx = (index % width) - x,
      dy = Math.floor(index / width) - y
    if (dx < 0 || dx >= stride || dy < 0 || dy >= bottom - y) return variant === 'zone' ? 0 : index
    if (variant === 'zone') {
      const hit = small[dy * stride + dx]
      // Each chart owns a distinct range, even if two UV islands overlap.
      return hit ? chart * 0x1000000 + hit - 1 : 0
    }
    const map = variant === 'center' ? center : variant === 'small' ? small : owner
    const hit = map[dy * stride + dx]
    return hit > 0 ? hit - 1 : index
  }
}

export function regionAtlas(cache, refine) {
  const charts = new Map()
  const stats = { charts: 0, faces: 0, skipped: 0, texels: 0, regions: 0, mapped: 0 }
  if (refine) Object.assign(stats, { leaves: 0, centerError: 0, leafError: 0 })
  for (const mesh of cache.layouts)
    for (const { sample, start, count } of mesh.batches) {
      if (!sample) continue
      const [width, height] = sample.size
      const edges = new Map(),
        faces = []
      const root = (f) => {
        while (f.parent !== f) {
          f.parent = f.parent.parent
          f = f.parent
        }
        return f
      }
      for (let i = start; i < start + count; i += 3) {
        const indices = [0, 1, 2].map((k) => (mesh.index ? mesh.index[i + k] : i + k))
        const points = indices.map(sample.uvAt)
        const [[ax, ay], [bx, by], [cx, cy]] = points
        // Do not bridge repeated UV tiles, or use a collapsed UV triangle to
        // connect islands. Both retain their original texture samples.
        if (
          points.some(([x, y]) => !(x >= 0 && x <= width && y >= 0 && y <= height)) ||
          Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) < 1e-10
        ) {
          stats.skipped++
          continue
        }
        const face = { id: mesh.faceStart + 1 + i / 3, points }
        stats.faces++
        face.parent = face
        faces.push(face)
        for (let k = 0; k < 3; k++) {
          const a = indices[k],
            b = indices[(k + 1) % 3]
          const key = Math.min(a, b) * mesh.count + Math.max(a, b)
          if (edges.has(key)) root(face).parent = root(edges.get(key))
          else edges.set(key, face)
        }
      }
      const components = new Map()
      for (const face of faces) {
        const group = root(face)
        if (!components.has(group)) components.set(group, [])
        components.get(group).push(face)
      }
      for (const component of components.values()) {
        stats.charts++
        const representative = paint(component, sample, stats, refine)
        for (const face of component) charts.set(face.id, representative)
      }
    }
  return {
    stats,
    representative: (face, index, variant) =>
      charts.get(face)?.(index, variant) ?? (variant === 'zone' ? 0 : index),
  }
}
