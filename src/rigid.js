import { Matrix3, Matrix4, Vector3 } from 'three'

// All distances below are measured in world units, relative to the final
// pixel size. No mesh partitions, transforms or skinning data enter the fit.
const a = new Vector3(),
  x = new Vector3(),
  y = new Vector3(),
  z = new Vector3()
function basis(p, i, j, k) {
  a.fromArray(p, i * 3)
  x.fromArray(p, j * 3).sub(a)
  y.fromArray(p, k * 3).sub(a)
  z.crossVectors(x, y)
  if (!z.lengthSq()) return null
  z.normalize()
  x.normalize()
  y.crossVectors(z, x)
  return new Matrix4().makeBasis(x, y, z).setPosition(a)
}

function error2(p, q, i, m) {
  const u = p[i],
    v = p[i + 1],
    w = p[i + 2]
  const dx = m[0] * u + m[4] * v + m[8] * w + m[12] - q[i]
  const dy = m[1] * u + m[5] * v + m[9] * w + m[13] - q[i + 1]
  const dz = m[2] * u + m[6] * v + m[10] * w + m[14] - q[i + 2]
  return dx * dx + dy * dy + dz * dz
}
function seedMotion(positions, i, j, k, limit) {
  const inverse = basis(positions[0], i, j, k)?.invert()
  if (!inverse) return
  const transforms = [new Matrix4()]
  for (let t = 1; t < positions.length; t++) {
    const q = positions[t],
      m = basis(q, i, j, k)?.multiply(inverse)
    if (
      !m ||
      error2(positions[0], q, 3 * j, m.elements) > limit ||
      error2(positions[0], q, 3 * k, m.elements) > limit
    )
      return
    transforms.push(m)
  }
  return transforms
}

// Large, non-collinear triangles give the most reliable hypotheses. Verify
// every assigned vertex against ALL poses; do not just compare adjacent frames.
function segment(positions, topology, epsilon) {
  const p = positions[0],
    ids = new Int16Array(p.length / 3).fill(-1)
  const quality = new Float64Array(topology.length / 3)
  for (let f = 0; f < quality.length; f++) {
    a.fromArray(p, 3 * topology[3 * f])
    x.fromArray(p, 3 * topology[3 * f + 1]).sub(a)
    y.fromArray(p, 3 * topology[3 * f + 2]).sub(a)
    quality[f] = z.crossVectors(x, y).lengthSq() / (x.lengthSq() + y.lengthSq() || 1)
  }
  const order = Uint32Array.from(quality, (_, i) => i).sort((a, b) => quality[b] - quality[a])
  const parts = [],
    limit = epsilon ** 2,
    matched = new Uint32Array(ids.length)
  const check = Array.from(
    { length: positions.length - 1 },
    (_, i) => 1 + ((i + Math.floor(positions.length * 0.31)) % (positions.length - 1)),
  )
  // Bound worst-case work on cloth, noise or many independently moving objects.
  let attempts = 0
  for (const face of order) {
    if (quality[face] < limit * 0.01 || parts.length >= 64 || attempts >= 160) break
    const f = face * 3,
      i = topology[f],
      j = topology[f + 1],
      k = topology[f + 2]
    if (ids[i] !== -1 || ids[j] !== -1 || ids[k] !== -1) continue
    const matrices = seedMotion(positions, i, j, k, limit)
    if (!matrices) continue
    attempts++
    let count = 0
    const center = new Vector3()
    vertices: for (let v = 0; v < ids.length; v++) {
      if (ids[v] !== -1) continue
      for (const t of check) {
        if (error2(p, positions[t], 3 * v, matrices[t].elements) > limit) continue vertices
      }
      center.add(a.fromArray(p, 3 * v))
      matched[count++] = v
    }
    // Do not turn individual triangles in a deforming surface into snapped islands.
    if (count < Math.min(6, ids.length)) continue
    center.divideScalar(count)
    for (let v = 0; v < count; v++) ids[matched[v]] = parts.length
    parts.push({ matrices, center, count })
  }
  return { parts, ids }
}

// For a rotating group a centroid would move even under a pure spin. Fit a
// pivot in least squares against a static or translating parent trajectory.
// Only accept a very close match. Otherwise use the measured center motion.
function pivotError(part, target) {
  const A = new Float64Array(9),
    b = new Vector3()
  A[0] = A[4] = A[8] = 1e-6
  for (let t = 1; t < part.matrices.length; t++) {
    const m = part.matrices[t],
      e = m.elements
    a.copy(part.center).applyMatrix4(m).sub(part.center)
    if (target) a.sub(target[t])
    for (let row = 0; row < 3; row++) {
      x.set(e[row], e[row + 4], e[row + 8])
      x.setComponent(row, x.getComponent(row) - 1)
      b.addScaledVector(x, -a.getComponent(row))
      for (let c = 0; c < 3; c++)
        for (let r = 0; r < 3; r++) A[c * 3 + r] += x.getComponent(r) * x.getComponent(c)
    }
  }
  const pivot = b.applyMatrix3(new Matrix3().fromArray(A).invert()).add(part.center)
  let error = 0
  for (let t = 0; t < part.matrices.length; t++) {
    a.copy(pivot).applyMatrix4(part.matrices[t]).sub(pivot)
    if (target) a.sub(target[t])
    error = Math.max(error, a.length())
  }
  return { error, pivot }
}

function translations(parts, epsilon) {
  let dominant
  for (const part of parts) {
    part.pure = part.matrices.every((m) => {
      const e = m.elements
      return (
        Math.max(
          Math.abs(e[0] - 1),
          Math.abs(e[5] - 1),
          Math.abs(e[10] - 1),
          Math.abs(e[1]),
          Math.abs(e[2]),
          Math.abs(e[4]),
          Math.abs(e[6]),
          Math.abs(e[8]),
          Math.abs(e[9]),
        ) < 1e-5
      )
    })
    part.motion = part.matrices.map((m) => part.center.clone().applyMatrix4(m).sub(part.center))
    if (part.pure && (!dominant || part.count > dominant.count)) dominant = part
  }
  for (const part of parts) {
    if (part.pure) continue
    const fixed = pivotError(part, null)
    const parent = dominant && pivotError(part, dominant.motion)
    if (parent && parent.error < epsilon && parent.error < fixed.error) {
      part.motion = dominant.motion
      part.inherited = true
    } else if (fixed.error < epsilon) {
      part.motion = part.motion.map(() => new Vector3())
      part.fixed = true
    }
  }
}

// Restore the sampling grid of the original first pose when that pose
// was excluded from the fit. A pure translation uses a robust median.
// A free pivot tracks the centroid, a fixed pivot stays still, and parts
// following the dominant translation already share its motion array.
function restorePhase(parts, ids, firstClean, reference) {
  const axes = parts.map((p) => (p.fixed || p.inherited ? null : [[], [], []]))
  for (let i = 0; i < ids.length; i++) {
    const xyz = axes[ids[i]]
    if (!xyz) continue
    for (let k = 0; k < 3; k++) xyz[k].push(firstClean[i * 3 + k] - reference[i * 3 + k])
  }
  for (const [id, part] of parts.entries()) {
    if (!axes[id]) continue
    const shift = new Vector3().fromArray(
      axes[id].map((values) =>
        part.pure
          ? values.sort((a, b) => a - b)[values.length >> 1]
          : values.reduce((s, v) => s + v, 0) / values.length,
      ),
    )
    for (const d of part.motion) d.add(shift)
  }
}

// Mixed triangles are transition zones. Leave their common edge unsnapped,
// and taper one ring of adjacent vertices. Match split seam duplicates by
// rest position AND assigned motion so UV splits do not open new seams.
function boundaries(topology, ids, p, epsilon, fallback) {
  const weights = new Float32Array(ids.length).fill(1),
    faces = new Uint16Array(topology.length / 3)
  for (let v = 0; v < ids.length; v++)
    if (ids[v] < 0) {
      ids[v] = fallback
      weights[v] = 0
    }
  let mixed = false
  for (let i = 0; i < topology.length; i += 3) {
    const u = topology[i],
      v = topology[i + 1],
      w = topology[i + 2]
    const a = ids[u],
      b = ids[v],
      c = ids[w]
    faces[i / 3] = a === b || a === c ? a : b === c ? b : fallback
    if (a !== b || a !== c) {
      mixed = true
      weights[u] = weights[v] = weights[w] = 0
    }
  }
  if (mixed) {
    const key = (i) =>
      ids[i] +
      ':' +
      Math.round(p[3 * i] / epsilon) +
      ',' +
      Math.round(p[3 * i + 1] / epsilon) +
      ',' +
      Math.round(p[3 * i + 2] / epsilon)
    const edges = new Set()
    function weld(weight) {
      edges.clear()
      for (let i = 0; i < ids.length; i++) if (weights[i] === weight) edges.add(key(i))
      for (let i = 0; i < ids.length; i++) if (weights[i] > weight && edges.has(key(i))) weights[i] = weight
    }
    weld(0)
    for (let i = 0; i < topology.length; i += 3) {
      const u = topology[i],
        v = topology[i + 1],
        w = topology[i + 2]
      if (!weights[u] || !weights[v] || !weights[w]) {
        for (const j of [u, v, w]) weights[j] = Math.min(0.5, weights[j])
      }
    }
    weld(0.5)
  }
  return { weights, faces }
}

export function fitRegions({ positions, topology }, camera, size, reference = positions[0]) {
  const perPixel = (camera.right - camera.left) / (size * camera.zoom)
  const epsilon = 0.025 * perPixel
  const { parts, ids } = segment(positions, topology, epsilon)
  translations(parts, epsilon)
  if (reference !== positions[0]) restorePhase(parts, ids, positions[0], reference)
  const { weights, faces } = boundaries(topology, ids, positions[0], epsilon * 0.05, parts.length)
  const axes = new Matrix3().setFromMatrix4(camera.matrixWorldInverse)
  const tracks = positions.map((_, t) => {
    const shifts = parts.map(({ motion }) => {
      a.copy(motion[t]).applyMatrix3(axes)
      const u = a.x / perPixel,
        v = -a.y / perPixel,
        x = Math.round(u),
        y = Math.round(v)
      return { x, y, dx: x - u, dy: y - v }
    })
    shifts.push({ x: 0, y: 0, dx: 0, dy: 0 })
    return shifts
  })
  return {
    ids,
    weights,
    faces,
    tracks,
    groups: parts.length,
    translationOnly: parts.map((part) => part.pure),
    // Reuse the exact parent chosen by the pivot fit, not a spatial guess.
    follows: parts.map((part) =>
      part.inherited ? parts.findIndex((other) => other.pure && part.motion === other.motion) : -1,
    ),
    coverage: weights.reduce((s, w) => s + Number(w > 0), 0) / weights.length,
  }
}
