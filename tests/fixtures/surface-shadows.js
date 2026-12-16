// Study only. Use the ordinary fitted pass to decide which visible surface
// and which material color can receive a shadow. Cast in the unwarped pose.
import { Vector3 } from 'three'
import { light } from '../../src/pipeline/render/raster.js'
import { barycentric, surfaceSamples } from '../../src/pipeline/render/surface-samples.js'
import { centerFirst, primitiveMap } from '../../src/pipeline/render/resolve.js'
import { shadowCut } from './shadow-cut.js'

const right = new Vector3(0, 1, 0).cross(light).normalize()
const up = light.clone().cross(right)

// Project blockers once. Bins only cull triangles, never snap the ray or
// store a nearest sampled depth. Include faces invisible from the camera.
export function lightRays(positions, topology, primitive, scale) {
  const v = new Float64Array((positions.length / 3) * 4)
  const p = new Vector3()
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (let i = 0; i < v.length; i += 4) {
    p.fromArray(positions, (i / 4) * 3).multiplyScalar(scale)
    const x = (v[i] = p.dot(right)),
      y = (v[i + 1] = p.dot(up))
    v[i + 2] = p.dot(light)
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  const step = Math.max(1, (maxX - minX) / 64, (maxY - minY) / 64)
  const col = (x) => Math.floor((x - minX) / step),
    row = (y) => Math.floor((y - minY) / step)
  const width = col(maxX) + 1
  const bins = Array.from({ length: width * (row(maxY) + 1) }, () => [])
  for (let i = 0; i < topology.length; i += 3) {
    const face = i / 3 + 1
    if (!primitive[face]) continue
    const a = 4 * topology[i],
      b = 4 * topology[i + 1],
      c = 4 * topology[i + 2]
    const x0 = col(Math.min(v[a], v[b], v[c])),
      x1 = col(Math.max(v[a], v[b], v[c]))
    const y0 = row(Math.min(v[a + 1], v[b + 1], v[c + 1])),
      y1 = row(Math.max(v[a + 1], v[b + 1], v[c + 1]))
    const tri = { a, b, c, face, front: Math.max(v[a + 2], v[b + 2], v[c + 2]) }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) bins[y * width + x].push(tri)
  }
  return (receiver, weights) => {
    const x = mix(v, topology, receiver, weights, 0),
      y = mix(v, topology, receiver, weights, 1)
    const limit = mix(v, topology, receiver, weights, 2) + 0.5
    for (const { a, b, c, face, front } of bins[row(y) * width + col(x)] ?? []) {
      if (face === receiver || front <= limit) continue
      const w = barycentric(v, a, b, c, x, y)
      if (!w || w[0] < -1e-9 || w[1] < -1e-9 || w[2] < -1e-9) continue
      if (v[a + 2] * w[0] + v[b + 2] * w[1] + v[c + 2] * w[2] > limit) return true
    }
    return false
  }
}
function mix(v, indices, face, w, k) {
  const i = 3 * (face - 1)
  return v[4 * indices[i] + k] * w[0] + v[4 * indices[i + 1] + k] * w[1] + v[4 * indices[i + 2] + k] * w[2]
}

export function shadowEvidence(cache, camera, n) {
  const { primitive } = primitiveMap(cache)
  const scale = (n * camera.zoom) / (camera.right - camera.left)
  const orders = new Map([4, 8, 16].map((s) => [s, centerFirst(n, s)]))
  return (t, views) => {
    const { automatic, grid, details, refined } = views
    const { sampleAt, materialAt, verticesOn } = surfaceSamples(cache, views)
    const blocked = lightRays(cache.positions[t], cache.topology, primitive, scale)
    const cells = new Map()
    function measure(q, s) {
      const id = primitive[automatic.face[q]],
        color = automatic.color[q]
      const buffer = s === 4 ? grid : details[s],
        width = n * s
      const start = (Math.floor(q / n) * width + (q % n)) * s
      let anchor,
        dark,
        shadows = 0,
        hits = 0
      for (const offset of orders.get(s)) {
        const k = start + offset,
          face = buffer.faces[k]
        if (primitive[face] !== id || buffer.rgba[k] !== color) continue
        const { band, weights } = sampleAt(face, s, k % width, Math.floor(k / width))
        if (band < 2) return null
        const { batch, uv } = materialAt(face)
        const shade = (j) => (batch.sample ? batch.sample(...uv, ...weights, j) : batch.ramp[j]) >>> 0
        if (shade(band) !== color) throw Error('采样重放与原色不符')
        const next = shade(band - 1)
        if (next === color || (anchor && dark !== next)) return null
        dark = next
        anchor ??= { face, weights }
        shadows += Number(blocked(face, weights))
        hits++
      }
      if (!hits) return undefined
      return { q, id, color, dark, hits, shadows, ...anchor }
    }
    for (let q = 0; q < n * n; q++) {
      if (automatic.cover[q] < 0.5) continue
      let cell = measure(q, refined?.[q] || 4)
      // If the fine grid lost this primitive the resolver used its coarse vote.
      if (cell === undefined && refined?.[q]) cell = measure(q, 4)
      if (cell === undefined) throw Error('找不到胜出色的贡献样本')
      if (cell) cells.set(q, cell)
    }
    // Keep a fitted projection snapshot, never a borrowed view of the next pose.
    const v = verticesOn(4)
    function project({ face, weights }) {
      const x = Math.floor(mix(v, cache.topology, face, weights, 0) / 4)
      const y = Math.floor(mix(v, cache.topology, face, weights, 1) / 4)
      return x < 0 || x >= n || y < 0 || y >= n ? -1 : y * n + x
    }
    return { cells, project }
  }
}

// Only link mutually reprojected anchors from the same contributing face.
// This rejects many valid correspondences but never assumes a static camera pixel.
export function organize(frames, n, loop) {
  const nodes = frames.flatMap((f) => [...f.cells.values()])
  const pairs = [],
    links = new Map()
  const ids = new Map(nodes.map((c, i) => [c, i]))
  function connect(c, d, weight) {
    if (!d || c.id !== d.id || c.color !== d.color || c.dark !== d.dark) return false
    if (c.shadows || d.shadows) pairs.push([ids.get(c), ids.get(d), weight])
    return true
  }
  for (const [t, f] of frames.entries()) {
    const next = frames[t + 1] ?? (loop && frames.length > 1 ? frames[0] : null)
    for (const c of f.cells.values()) {
      if (c.q % n !== n - 1) connect(c, f.cells.get(c.q + 1), 0.22)
      connect(c, f.cells.get(c.q + n), 0.22)
      if (!next) continue
      const d = next.cells.get(next.project(c))
      if (d?.face === c.face && f.project(d) === c.q && connect(c, d, 0.35)) links.set(c, d)
    }
  }
  const cut = shadowCut(
    nodes.map((c) => c.shadows / c.hits),
    pairs,
  )
  const edits = frames.map(({ cells }) => {
    const local = [],
      joint = []
    for (const c of cells.values()) {
      if (2 * c.shadows > c.hits) local.push([c.q, c.dark])
      if (cut[ids.get(c)]) joint.push([c.q, c.dark])
    }
    return { local, joint }
  })
  return { edits, links }
}

// One deterministic additional swatch per pair of existing tones.
export function halfShade(color, dark) {
  let result = 0xff000000
  for (const k of [0, 8, 16]) {
    const a = (color >>> k) & 255,
      b = (dark >>> k) & 255
    result |= Math.round((a + b) / 2) << k
  }
  return result >>> 0
}
