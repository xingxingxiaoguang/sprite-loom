// On two fully covered cells, the difference between mean depths is the
// integral of the depth derivative weighted by a tent at their shared edge.
// Subtract the continuous part, including the slopes of all visible pieces.
// The residual measures only projected jumps, even across a folded plane.
export function addDepth(node, face, { poly, area, q }, scale) {
  const x = q % face.n,
    y = Math.floor(q / face.n)
  // First moments of the clipped polygon relative to its cell.
  let mx = 0,
    my = 0
  const [a] = poly
  for (let i = 2; i < poly.length; i++) {
    const b = poly[i - 1],
      c = poly[i]
    const w = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 6
    mx += w * (a[0] + b[0] + c[0] - 3 * x)
    my += w * (a[1] + b[1] + c[1] - 3 * y)
  }
  if (!node.probe || area > node.probe.area) {
    const at = (l) => l[0] * (x + mx / area) + l[1] * (y + my / area) + l[2]
    node.probe = { id: face.id, area, u: at(face.u), v: at(face.v) }
  }
  const [dx, dy, z] = face.z
  const f = (node.depth ??= { mean: 0, left: 0, right: 0, top: 0, bottom: 0 })
  f.mean += scale * ((z + x * dx + y * dy) * area + dx * mx + dy * my)
  f.right += scale * dx * mx
  f.left += scale * dx * (area - mx)
  f.bottom += scale * dy * my
  f.top += scale * dy * (area - my)
}

export function depthEdges(nodes, spatial, slots, n, minSpan = 3) {
  const residual = new Float64Array(2 * nodes.length)
  for (const [i, j] of spatial) {
    const a = nodes[i],
      b = nodes[j]
    if (a.area < 0.99999 || b.area < 0.99999) continue
    const vertical = a.q - b.q === n
    const slope = vertical ? a.depth.top + b.depth.bottom : a.depth.left + b.depth.right
    residual[2 * i + Number(vertical)] = a.depth.mean - b.depth.mean - slope
  }
  const edges = []
  const incident = new Map()
  const cutoff = (1.05 * n) / 64
  for (const [i, j] of spatial) {
    const { q, t } = nodes[i],
      offset = q - nodes[j].q
    const axis = Number(offset === n),
      delta = residual[2 * i + axis]
    if (Math.abs(delta) < cutoff) continue
    // A jump between centers contributes to the tent on either side.
    // Thin it to a single directed edge, keeping the left/top in a tie.
    const s = Math.sign(delta),
      prev = residual[2 * j + axis]
    const next = axis || q % n < n - 1 ? slots[t][q + offset] : -1
    if (s * prev >= Math.abs(delta) || (next >= 0 && s * residual[2 * next + axis] > Math.abs(delta)))
      continue
    const edge = s > 0 ? [i, j] : [j, i]
    edges.push(edge)
    const back = edge[1]
    if (!incident.has(back)) incident.set(back, [])
    incident.get(back).push(edge)
  }
  // Only retain extended boundaries. A one-cell protrusion has four
  // sides but their endpoints still occupy a span of just two cells.
  const keep = new Set()
  for (const start of incident.keys()) {
    if (!incident.has(start)) continue
    const group = [start],
      lines = []
    const grid = slots[nodes[start].t]
    let x0 = n,
      x1 = 0,
      y0 = n,
      y1 = 0
    for (let h = 0; h < group.length; h++) {
      const i = group[h]
      if (!incident.has(i)) continue
      lines.push(...incident.get(i))
      incident.delete(i)
      const q = nodes[i].q,
        x = q % n,
        y = Math.floor(q / n)
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          if (x + dx < 0 || x + dx >= n) continue
          const k = grid[q + dy * n + dx]
          if (incident.has(k)) group.push(k)
        }
    }
    if (Math.max(x1 - x0, y1 - y0) >= minSpan) for (const e of lines) keep.add(e)
  }
  return edges.filter((e) => keep.has(e))
}

// Audit the centroid of the largest visible fragment in each cell. Require
// that same point to remain visible on the same face on both sides.
export function pairProbes(from, to, nodes, side) {
  for (const i of from.indices) {
    if (i < 0) continue
    const { id, u, v } = nodes[i].probe
    const target = to.view.get(id)
    if (!target || target.det * from.view.get(id).det <= 0) continue
    const [a, b, c] = target.points
    const at = (k) => Math.floor(a[k] * (1 - u - v) + b[k] * u + c[k] * v)
    const q = at(1) * target.n + at(0)
    for (const part of target.parts) {
      if (part.q !== q) continue
      let left = part.uv.at(-1),
        inside = true
      for (const right of part.uv) {
        if ((right[0] - left[0]) * (v - left[1]) - (right[1] - left[1]) * (u - left[0]) < -1e-12) {
          inside = false
          break
        }
        left = right
      }
      if (inside) {
        nodes[i][side] = to.indices[q]
        break
      }
    }
  }
}
export function returns(nodes, frames) {
  let probes = 0,
    turns = 0
  for (const p of nodes) {
    const a = nodes[p.prev],
      b = nodes[p.next]
    if (!a || !b) continue
    probes++
    const first = frames[a.t].fill[a.q]
    if (first !== frames[p.t].fill[p.q] && first === frames[b.t].fill[b.q]) turns++
  }
  return { probes, turns }
}
