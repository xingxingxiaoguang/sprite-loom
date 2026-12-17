// Directional light in camera coordinates. Oblique projection along the
// light ray turns visibility at each integration point into a depth query.
// Bin faces, not depths: the shadow lookup has no discrete texel centers.
export const key = [-0.72, 1.03, 1]
export function shadowQuery(faces, depthScale) {
  const bins = new Map(),
    broad = []
  const xy = (p) => [p[0] - key[0] * p[2] * depthScale, p[1] + key[1] * p[2] * depthScale]
  for (const f of faces) {
    const [a, b, c] = f.vertices
    const [x, y] = xy(a),
      [u, v] = xy(b),
      [s, t] = xy(c)
    const det = (u - x) * (t - y) - (v - y) * (s - x)
    if (Math.abs(det) < 1e-10) continue
    const record = {
      id: f.id,
      x,
      y,
      ux: (t - y) / det,
      uy: (x - s) / det,
      vx: (y - v) / det,
      vy: (u - x) / det,
      z: a[2],
      dz1: b[2] - a[2],
      dz2: c[2] - a[2],
    }
    // A very long edge-on caster can be arbitrarily large in light
    // coordinates. Test those few faces directly instead of filling bins.
    const width = Math.max(x, u, s) - Math.min(x, u, s)
    const height = Math.max(y, v, t) - Math.min(y, v, t)
    if ((width + 2) * (height + 2) > 4096) {
      broad.push(record)
      continue
    }
    for (let j = Math.floor(Math.min(y, v, t)); j <= Math.max(y, v, t); j++)
      for (let i = Math.floor(Math.min(x, u, s)); i <= Math.max(x, u, s); i++) {
        const k = j * 65536 + i
        const list = bins.get(k)
        if (list) list.push(record)
        else bins.set(k, [record])
      }
  }
  return (id, x, y, z) => {
    const sx = x - key[0] * z * depthScale,
      sy = y + key[1] * z * depthScale
    const bin = bins.get(Math.floor(sy) * 65536 + Math.floor(sx))
    const count = bin?.length ?? 0
    for (let i = 0; i < count + broad.length; i++) {
      const f = i < count ? bin[i] : broad[i - count]
      if (f.id === id) continue
      const a = sx - f.x,
        b = sy - f.y
      const u = f.ux * a + f.uy * b
      if (u < 0 || u > 1) continue
      const v = f.vx * a + f.vy * b
      if (v >= 0 && u + v <= 1 && (f.z + u * f.dz1 + v * f.dz2 - z) * depthScale > 0.015) return true
    }
    return false
  }
}
