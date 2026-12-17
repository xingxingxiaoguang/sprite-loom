import { formPass, formTable, addLight, layerSettings } from './form.js'
import { addDepth, pairProbes, returns } from './boundaries.js'
import { compileRamps } from './ramps.js'
import { Matrix4, Vector3 } from 'three'
import { visibleCells, linkSurfaces, projectedFace, polygonArea } from './visibility.js'
import { key, shadowQuery } from './shadow.js'
import { solve, energy } from './cut.js'

// A common set of inks across models, views and poses. The first swatch
// also supplies the exterior contour. Storage is RGBA in little endian.
export const inks = [
  '#21182f',
  '#343044',
  '#53516a',
  '#807e93',
  '#aeb0bc',
  '#dae1de',
  '#fffaea',
  '#383461',
  '#544d8c',
  '#7568b7',
  '#a495db',
  '#335057',
  '#518477',
  '#86af89',
  '#bdd698',
  '#492c42',
  '#804045',
  '#ba6345',
  '#ee9455',
  '#ffcd80',
  '#ffefb8',
  '#9c294a',
  '#e94d52',
  '#ff8681',
  '#e39a7a',
  '#ffc5a0',
  '#915cba',
  '#d682da',
  '#263e68',
  '#3366a1',
  '#429bc6',
  '#88dcdf',
  '#235155',
  '#278976',
  '#57bd82',
  '#b2de78',
  '#71873b',
  '#eeb437',
]

export function inkTable(colors = inks) {
  if (
    !Array.isArray(colors) ||
    colors.length < 2 ||
    colors.length > 64 ||
    colors.some((c) => typeof c !== 'string' || !/^#[0-9a-f]{6}$/i.test(c)) ||
    new Set(colors.map((c) => c.toLowerCase())).size !== colors.length
  )
    throw Error('色板需 2 至 64 个不重复的 #RRGGBB 色值')
  return colors.map((c) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    return { r, g, b, rgba: (r + 256 * g + 65536 * b + 0xff000000) >>> 0 }
  })
}

function pose(cache, camera, n, t) {
  const m = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const v = new Vector3(),
    light = new Vector3(...key).normalize().transformDirection(camera.matrixWorld),
    eye = new Vector3(0, 0, 1).transformDirection(camera.matrixWorld)
  const vertices = [],
    faces = [],
    casters = []
  for (let i = 0; i < cache.count; i++) {
    v.fromArray(cache.positions[t], 3 * i).applyMatrix4(m)
    const p = [((1 + v.x) * n) / 2, ((1 - v.y) * n) / 2, -v.z]
    v.fromArray(cache.normals[t], 3 * i).normalize()
    p.push(v.dot(light), v.dot(eye))
    vertices.push(p)
  }
  for (const l of cache.layouts)
    for (const batch of l.batches) {
      for (let k = batch.start; k < batch.start + batch.count; k += 3) {
        const id = l.faceStart + k / 3
        const ids = [0, 1, 2].map((j) => cache.topology[id * 3 + j])
        const points = ids.map((i) => vertices[i])
        // A face edge-on to this camera may still block light.
        casters.push({ id, vertices: points })
        const face = projectedFace(id, points)
        if (!face) continue
        face.uvIndex = ids.map((i) => 2 * (i - l.start))
        face.material = batch
        faces.push(face)
      }
    }
  const depthScale = ((camera.far - camera.near) * n * camera.zoom) / (2 * (camera.right - camera.left))
  return { view: visibleCells(faces, n), shadow: shadowQuery(casters, depthScale), depthScale }
}

const dist = (r, g, b) => 0.3 * r * r + 0.48 * g * g + 0.22 * b * b
function lit(pigment, light, facing, blocked) {
  // Separate the back side, cast shadow, midtone and key. A glancing
  // surface facing the light gets a narrow warm rim along its silhouette.
  const rim = light > 0.22 && Math.abs(facing) < 0.44 && !blocked
  const scale = blocked
    ? 0.65 + 0.18 * Math.max(0, facing)
    : light < -0.12
      ? 0.51
      : light < 0.32
        ? 0.78
        : light < 0.76
          ? 1.04
          : 1.24
  const dark = Math.max(0, 1 - scale)
  const x = pigment & 255,
    y = (pigment >>> 8) & 255,
    z = (pigment >>> 16) & 255
  const luma = 0.3 * x + 0.48 * y + 0.22 * z
  const shade = (c, bias) => Math.max(0, Math.min(255, scale * (1.24 * c - 0.24 * luma) + bias))
  const r = shade(x, 9 + dark * 5 + (rim ? 34 : 0))
  const g = shade(y, 3 + dark * 4 + (rim ? 31 : 0))
  const b = shade(z, 5 + dark * 36 + (rim ? 14 : 0))
  return [r, g, b]
}

function sampleInk({ table, target }, pigment, light, facing, blocked, area, node) {
  const [r, g, b] = target(pigment, light, facing, blocked)
  node.r += r * area
  node.g += g * area
  node.b += b * area
  for (let i = 0; i < table.length; i++) {
    const c = table[i]
    const d = dist(c.r - r, c.g - g, c.b - b)
    // Bounded loss avoids inventing intermediate shades between two
    // sharply different pigments in a shared output cell.
    node.cost[i + 1] += (area * d) / (d + 1460)
  }
}

// Integrate a fixed quadrature over a fan of visible triangles. Only
// material and light use quadrature. Geometric areas come from clipping.
function accumulate(node, face, part, style, shadow) {
  const {
    material,
    uvIndex: [i, j, k],
  } = face
  const uv = part.uv
  for (let l = 2; l < uv.length; l++) {
    const a = uv[0],
      b = uv[l - 1],
      c = uv[l]
    const area = polygonArea([a, b, c]) * Math.abs(face.det)
    if (area <= 0) continue
    const fn = (u, v, w) => {
      const r = 1 - u - v
      const pigment = material.sample ? material.sample(i, j, k, r, u, v, 2) : material.ramp[2]
      const [a, b, c] = face.points
      const at = (d) => a[d] * r + b[d] * u + c[d] * v
      const tone = at(3)
      const blocked = tone > -0.12 && shadow(face.id, at(0), at(1), at(2))
      if (style.form) addLight(node, pigment, tone, blocked, w, style.form)
      if (!style.form || style.compare) sampleInk(style, pigment, tone, at(4), blocked, w, node)
    }
    if (material.sample && area > 0.01) {
      const x = (a[0] + b[0] + c[0]) / 6,
        y = (a[1] + b[1] + c[1]) / 6
      for (const v of [a, b, c]) fn(x + v[0] / 2, y + v[1] / 2, area / 3)
    } else fn((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, area)
  }
  node.area += part.area
}

export function surfaceGraph(cache, camera, n, style, loop) {
  const { table } = style
  const nodes = [],
    spatial = [],
    motion = [],
    slots = []
  let first, previous
  function connect(left, right) {
    if (style.form) {
      pairProbes(left, right, nodes, 'next')
      pairProbes(right, left, nodes, 'prev')
    }
    const pairs = new Map()
    linkSurfaces(left.view, right.view, (x, y, w) => {
      const i = left.indices[x],
        j = right.indices[y]
      const key = i * nodes.length + j
      pairs.set(key, (pairs.get(key) ?? 0) + w)
    })
    for (const [key, w] of pairs) motion.push([Math.floor(key / nodes.length), key % nodes.length, w])
  }
  for (let t = 0; t < cache.positions.length; t++) {
    const { view, shadow, depthScale } = pose(cache, camera, n, t)
    const indices = new Int32Array(n * n).fill(-1)
    const begin = nodes.length
    for (const face of view.values())
      for (const part of face.parts) {
        const q = part.q
        if (indices[q] < 0) {
          indices[q] = nodes.length
          nodes.push(
            style.form && !style.compare
              ? { t, q, area: 0 }
              : { t, q, r: 0, g: 0, b: 0, area: 0, cost: new Float64Array(table.length + 1) },
          )
        }
        if (style.form) addDepth(nodes[indices[q]], face, part, depthScale)
        accumulate(nodes[indices[q]], face, part, style, shadow)
      }
    for (let i = begin; i < nodes.length; i++) {
      const p = nodes[i],
        a = p.area
      if (a > 1.00001 || !Number.isFinite(a))
        throw Error('可见片段重叠，帧 ' + (t + 1) + ' 格 ' + p.q + ' 面积 ' + a)
      if (!p.cost) continue
      p.r /= a
      p.g /= a
      p.b /= a
      const cost = p.cost
      // Normalize out intrinsic palette error so limited inks do not
      // bias the silhouette towards transparent on hard-to-match hues.
      let floor = Infinity
      for (let j = 1; j < cost.length; j++) floor = Math.min(floor, cost[j])
      cost[0] = a
      for (let j = 1; j < cost.length; j++) cost[j] += 1 - a - floor
    }
    for (let i = begin; i < nodes.length; i++) {
      const { q } = nodes[i]
      if (q % n && indices[q - 1] >= 0) spatial.push([i, indices[q - 1]])
      if (q >= n && indices[q - n] >= 0) spatial.push([i, indices[q - n]])
    }
    const current = { view, indices }
    slots.push(indices)
    if (previous) connect(previous, current)
    if (loop && !first) first = current
    previous = current
  }
  if (loop && slots.length > 1) connect(previous, first)
  return { nodes, spatial, motion, slots }
}

function minimum(cost) {
  let best = 0
  for (let i = 1; i < cost.length; i++) if (cost[i] < cost[best]) best = i
  return best
}

export function contour(fill, n, ink) {
  const pixels = fill.slice()
  if (ink)
    for (let q = 0; q < fill.length; q++) {
      if (
        !fill[q] &&
        ((q % n && fill[q - 1]) || (q % n < n - 1 && fill[q + 1]) || fill[q - n] || fill[q + n])
      )
        pixels[q] = ink
    }
  return pixels
}

export function colorStyle({ palette, ramps, layers } = {}) {
  const form = layers !== undefined
  if (form && palette !== undefined) throw Error('三档光照使用内置色阶或 ramps，不能同时给 palette')
  if (ramps !== undefined && palette !== undefined) throw Error('请在 palette 和 ramps 中选择一种')
  const result =
    ramps === undefined
      ? { palette: palette === undefined ? inks : palette, target: lit }
      : compileRamps(ramps)
  const table = inkTable(result.palette)
  if (!form) return { ...result, table }
  const paint = { ...formTable(ramps), settings: layerSettings(layers) }
  return { ...result, table, palette: paint.palette, form: paint }
}

export function redraw(
  cache,
  camera,
  { size: n, loop, outline = false, palette, ramps, layers, compare = false },
) {
  if (!camera.isOrthographicCamera) throw Error('整段重画使用正交相机')
  const style = colorStyle({ palette, ramps, layers })
  const form = style.form
  style.compare = compare
  const { table } = style
  const input = surfaceGraph(cache, camera, n, style, loop)
  const { nodes, spatial, motion, slots } = input
  const versions = {},
    energies = {}
  if (!form || compare) {
    const costs = nodes.map((p) => p.cost)
    const initial = Uint8Array.from(costs, minimum)
    function contrast(i, j) {
      const p = nodes[i],
        q = nodes[j]
      return dist(p.r - q.r, p.g - q.g, p.b - q.b)
    }
    const adjacent = spatial.map(([i, j]) => [i, j, 0.01 + 0.064 / (1 + contrast(i, j) / 1200)])
    const edges = adjacent.concat(
      motion.map(([i, j, w]) => [i, j, w * (0.02 + 0.22 / (1 + contrast(i, j) / 1600))]),
    )
    const spatialOnly = solve(costs, adjacent, initial)
    const joint = solve(costs, edges, spatialOnly)
    const labels = form
      ? { prior: joint }
      : compare
        ? { local: initial, spatial: spatialOnly, joint }
        : { joint }

    for (const [name, ids] of Object.entries(labels)) {
      energies[name] = energy(costs, edges, ids)
      versions[name] = slots.map((grid) => {
        const fill = Uint32Array.from(grid, (i) => (i >= 0 && ids[i] ? table[ids[i] - 1].rgba : 0))
        return { fill, pixels: contour(fill, n, outline && table[0].rgba) }
      })
    }
  }
  let structure
  if (form) {
    const pass = formPass(input, n, form)
    structure = pass.report
    for (const [key, images] of Object.entries(pass.maps)) {
      const layer = key === 'geometry' || key === 'flat' || key === 'light'
      versions[key] = images.map((fill) => ({
        fill,
        pixels: layer ? fill : contour(fill, n, outline && form.ink),
      }))
    }
    structure.contrast = Object.fromEntries(
      Object.entries(versions)
        .filter(([k]) => ['prior', 'tones', 'joint'].includes(k))
        .map(([k, frames]) => [k, pass.read(frames)]),
    )
  }
  const area = nodes.reduce((s, p) => s + p.area, 0)
  const shared = motion.reduce((s, e) => s + e[2], 0)
  function measure(frames) {
    let switches = 0,
      dots = 0,
      changed = 0,
      silhouette = 0,
      error = 0,
      areaDelta = 0
    const palette = new Set()
    for (const [i, j, w] of motion) {
      const p = nodes[i],
        q = nodes[j]
      if (frames[p.t].fill[p.q] !== frames[q.t].fill[q.q]) switches += w
    }
    for (const [t, { fill }] of frames.entries()) {
      const prev = frames[t - 1] ?? (loop ? frames.at(-1) : null)
      let delta = 0
      for (let q = 0; q < fill.length; q++) {
        const a = nodes[slots[t][q]]?.area ?? 0
        const v = fill[q]
        delta += (v ? 1 : 0) - a
        error += v ? 1 - a : a
        if (prev && prev.fill[q] !== v) {
          changed++
          if (!v || !prev.fill[q]) silhouette++
        }
        if (!v) continue
        palette.add(v)
        if (
          (!(q % n) || fill[q - 1] !== v) &&
          (q % n === n - 1 || fill[q + 1] !== v) &&
          fill[q - n] !== v &&
          fill[q + n] !== v
        )
          dots++
      }
      areaDelta += Math.abs(delta)
    }
    return {
      colors: palette.size,
      dots,
      switches,
      changed,
      silhouette,
      areaDelta,
      error,
      ...(form ? returns(nodes, frames) : {}),
    }
  }
  return {
    versions,
    measure,
    stats: {
      area,
      shared,
      ...(form ? { structure } : { energies }),
      links: motion.length,
      cells: nodes.length,
    },
  }
}
