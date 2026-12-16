// Study only. Orthographic projected triangles, with larger z in front.
const det = ([x, y], [u, v], [a, b]) => (u - x) * (b - y) - (v - y) * (a - x)
function area(poly) {
  let sum = 0
  for (let i = 2; i < poly.length; i++) sum += det(poly[0], poly[i - 1], poly[i])
  return Math.abs(sum) / 2
}

export function triangle(vertices, tag, order) {
  const [a, b, c] = vertices
  const d = det(a, b, c)
  if (Math.abs(d) < 1e-12) return
  const z = (p) => a[2] + ((b[2] - a[2]) * det(a, p, c) + (c[2] - a[2]) * det(a, b, p)) / d
  const edges = vertices.map((u, i) => (p) => Math.sign(d) * det(u, vertices[(i + 1) % 3], p))
  return { vertices, tag, order, z, edges }
}

// Partition a convex polygon. Keep each outside piece as soon as it fails
// one half-plane. Discard only the final intersection with the occluder.
function subtract(poly, tests) {
  const rest = []
  for (const test of tests) {
    const inside = [],
      outside = []
    let a = poly.at(-1),
      u = test(a)
    for (const b of poly) {
      const v = test(b)
      if (u < 0 !== v < 0) {
        const t = u / (u - v)
        const cut = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        inside.push(cut)
        outside.push(cut)
      }
      if (v < 0) outside.push(b)
      else inside.push(b)
      a = b
      u = v
    }
    if (area(inside) < 1e-14) return [...rest, poly]
    if (area(outside) >= 1e-14) rest.push(outside)
    poly = inside
  }
  return rest
}

export function visible(triangles, tag) {
  return triangles
    .filter((f) => f.tag === tag)
    .flatMap((f) => {
      let parts = [f.vertices]
      for (const g of triangles) {
        if (!parts.length) break
        if (g === f) continue
        // Also compare faces of the target against one another. Draw order
        // resolves depth ties. This is not the production snapped z-buffer.
        const tie = g.order < f.order ? 1e-12 : -1e-12
        const front = (p) => g.z(p) - f.z(p) + tie
        if ([...g.edges, front].some((test) => f.vertices.every((p) => test(p) < 0))) continue
        parts = parts.flatMap((p) => subtract(p, [...g.edges, front]))
      }
      return parts
    })
}
export const total = (parts) => parts.reduce((s, p) => s + area(p), 0)
