import { snap, toneBand } from './raster.js'

// Compare the exact projected point against all rendered triangles. Looking up
// a nearby depth-buffer texel would misclassify thin occluders and sloped faces.
export function barycentric(v, a, b, c, x, y) {
  const ux = v[b] - v[a],
    uy = v[b + 1] - v[a + 1]
  const vx = v[c] - v[a],
    vy = v[c + 1] - v[a + 1]
  const det = ux * vy - uy * vx
  if (Math.abs(det) < 1e-9) return null
  const rx = x - v[a],
    ry = y - v[a + 1]
  const u = (rx * vy - ry * vx) / det,
    w = (ry * ux - rx * uy) / det
  return [1 - u - w, u, w]
}

// Reconstruct the actual shaded point from an inspected raster pass. The
// returned functions borrow its projection buffers until the next pose.
export function surfaceSamples(cache, { data, delta }) {
  // Keep only one pose's projected vertices, on exactly the production grid.
  const projections = new Map()
  function verticesOn(density) {
    if (!projections.has(density)) {
      const positions = data.slice()
      for (let i = 0; i < data.length; i += 4) {
        positions[i] = snap(data[i] + (delta ? delta[i / 2] : 0), density)
        positions[i + 1] = snap(data[i + 1] + (delta ? delta[i / 2 + 1] : 0), density)
      }
      projections.set(density, positions)
    }
    return projections.get(density)
  }
  const { topology } = cache
  const materials = new Map()
  const vertices = (face) => {
    const i = (face - 1) * 3
    return [4 * topology[i], 4 * topology[i + 1], 4 * topology[i + 2]]
  }
  function materialAt(face) {
    if (materials.has(face)) return materials.get(face)
    const mesh = cache.layouts.findLast((l) => l.faceStart < face)
    const local = (face - 1 - mesh.faceStart) * 3
    const batch = mesh.batches.find((p) => local >= p.start && local < p.start + p.count)
    const uv = vertices(face).map((i) => i / 2 - 2 * mesh.start)
    const material = { batch, uv }
    materials.set(face, material)
    return material
  }
  function sampleAt(face, density, x, y) {
    const v = verticesOn(density)
    const [a, b, c] = vertices(face)
    const weights = barycentric(v, a, b, c, x + 0.5, y + 0.5)
    const [r, u, w] = weights
    const band = toneBand(v[a + 3] * r + v[b + 3] * u + v[c + 3] * w)
    return { band, weights }
  }
  return { verticesOn, vertices, materialAt, sampleAt }
}
