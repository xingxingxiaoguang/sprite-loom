import { solve } from './cut.js'
import { depthEdges } from './boundaries.js'

// Classify by unlit source color, independently of the three paint values.
// The palette stays fixed across views and clips, including disocclusions.
const families = [
  ['181622', '141322', '302940', '514668'],
  ['464650', '242137', '47435b', '706884'],
  ['77777b', '35344f', '676782', '9a9ab1'],
  ['acadad', '505472', '9094a7', 'c0cad1'],
  ['eeeeee', '7b809d', 'c8cbd5', 'fff6dc'],
  ['47332c', '23192b', '533443', '885343'],
  ['986341', '52283c', '95503c', 'cf8056'],
  ['bf7347', '783942', 'bb6745', 'f99a50'],
  ['ecb989', 'b46b51', 'eaa77c', 'ffdaa5'],
  ['d9a534', '874032', 'e39534', 'ffe078'],
  ['a33b43', '4e1f39', '9a3045', 'eb5358'],
  ['d6769b', '7c3457', 'ca5e83', 'ffabb0'],
  ['665731', '322634', '695335', 'aa9153'],
  ['804c96', '47285f', '8656a4', 'cc97da'],
  ['565688', '312852', '574e8c', '8b82c9'],
  ['325b83', '1c254d', '294775', '547da4'],
  ['277f9b', '193255', '246b8d', '48b2be'],
  ['5ab5bf', '23506a', '388da4', '88e0db'],
  ['627c47', '2c3742', '637139', 'a1aa58'],
  ['428859', '203942', '286e5e', '62ae74'],
  ['94b577', '48685b', '87a552', 'c5db83'],
]
const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const y = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b
const luma = (c) => 0.299 * (c & 255) + 0.587 * ((c >>> 8) & 255) + 0.114 * ((c >>> 16) & 255)
const diff = ([r, g, b], [x, u, v]) => 0.3 * (r - x) ** 2 + 0.48 * (g - u) ** 2 + 0.22 * (b - v) ** 2

export function formTable(ramps) {
  const rows =
    ramps ?? families.map(([base, ...shades]) => ({ base: '#' + base, shades: shades.map((s) => '#' + s) }))
  const ink = ramps ? ramps[0].shades[0] : '#19172a'
  const palette = new Set([ink.toLowerCase()])
  const groups = rows.map(({ base, shades }) => {
    const lightness = shades.map((c) => y(rgb(c)))
    let stops
    for (let a = 0; a < shades.length - 2 && !stops; a++)
      for (let b = shades.length - 1; b > a + 1 && !stops; b--) {
        const mid = (lightness[a] + lightness[b]) / 2
        for (let c = a + 1; c < b; c++)
          if (lightness[c] - lightness[a] >= 18 && lightness[b] - lightness[c] >= 18) {
            if (!stops || Math.abs(lightness[c] - mid) < Math.abs(y(rgb(stops[1])) - mid))
              stops = [shades[a], shades[c], shades[b]]
          }
      }
    if (!stops) throw Error('三档光照要求 ' + base + ' 至少有三种明度递增且相邻差不低于 18 的色值')
    const codes = stops.map((c) => {
      palette.add(c.toLowerCase())
      const [r, g, b] = rgb(c)
      return (r + 256 * g + 65536 * b + 0xff000000) >>> 0
    })
    return { ref: rgb(base), codes }
  })
  if (groups.length > 64) throw Error('三档光照最多支持 64 组材质')
  const [r, g, b] = rgb(ink)
  return {
    palette: [...palette],
    groups,
    lookup: new Map(),
    ink: (r + 256 * g + 65536 * b + 0xff000000) >>> 0,
  }
}

export function addLight(p, pigment, light, blocked, w, { lookup, groups }) {
  let id = lookup.get(pigment)
  if (id === undefined) {
    const rgb = [pigment & 255, (pigment >>> 8) & 255, (pigment >>> 16) & 255]
    id = best(groups.map((g) => diff(rgb, g.ref)))
    lookup.set(pigment, id)
  }
  p.votes ??= new Float64Array(groups.length)
  p.votes[id] += w
  p.light =
    (p.light ?? 0) + w * Math.max(-0.4, blocked ? Math.min(light, 0.13 + 0.24 * Math.max(0, light)) : light)
}
function best(cost) {
  let k = 0
  for (let i = 1; i < cost.length; i++) if (cost[i] < cost[k]) k = i
  return k
}

function validate(obj, keys) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).some((k) => !keys.includes(k))
  )
    throw Error('分层参数支持 ' + keys.join('、'))
}

export function layerSettings(settings) {
  validate(settings, ['geometry', 'flat', 'light', 'ink'])
  const { geometry = {}, flat = {}, light = {}, ink = true } = settings
  function weights(layer, extras = []) {
    validate(layer, ['spatial', 'temporal', ...extras])
    const { spatial = 1, temporal = 1 } = layer
    if (![spatial, temporal].every((v) => Number.isFinite(v) && v >= 0 && v <= 2))
      throw Error('分层权重范围为 0 到 2')
    return { spatial, temporal }
  }
  const shape = weights(geometry, ['minSpan'])
  const color = weights(flat)
  const illumination = weights(light, ['thresholds'])
  const { minSpan = 3 } = geometry
  const { thresholds = [0.15, 0.59] } = light
  if (!Number.isInteger(minSpan) || minSpan < 2 || minSpan > 64) throw Error('minSpan 为 2 到 64 的整数')
  if (
    !Array.isArray(thresholds) ||
    thresholds.length !== 2 ||
    !thresholds.every((v) => Number.isFinite(v) && v >= -1 && v <= 1) ||
    thresholds[0] >= thresholds[1]
  )
    throw Error('thresholds 需两个递增的光照分界值，范围 -1 到 1')
  if (typeof ink !== 'boolean') throw Error('ink 应为布尔值')
  return { geometry: { ...shape, minSpan }, flat: color, light: { ...illumination, thresholds }, ink }
}

// Binary occupancy is independent of color, illumination and palette.
// Each unrepresented neighbor is fixed background.
export function geometryLayer({ nodes, spatial, motion, slots }, n, settings) {
  const { spatial: space, temporal: time, minSpan } = settings
  const costs = nodes.map((p) => [p.area, 1 - p.area])
  const degree = new Uint8Array(nodes.length)
  const edges = []
  const w = 0.032 * space
  for (const [i, j] of spatial) {
    degree[i]++
    degree[j]++
    if (w) edges.push([i, j, w])
  }
  for (let i = 0; i < nodes.length; i++) costs[i][1] += (4 - degree[i]) * w
  if (time) for (const [i, j, area] of motion) edges.push([i, j, 0.16 * time * area])
  const mask = solve(costs, edges, Uint8Array.from(costs, best))
  const barriers = depthEdges(nodes, spatial, slots, n, minSpan)
  // Spatial links use grid order, barriers use depth order, and node
  // indices follow face traversal. Compare the undirected pair in both.
  const pair = (i, j) => Math.max(i, j) * nodes.length + Math.min(i, j)
  const cuts = new Set(barriers.map(([i, j]) => pair(i, j)))
  const neighbors = spatial.filter(([i, j]) => mask[i] && mask[j] && !cuts.has(pair(i, j)))
  const tracks = motion.filter(([i, j]) => mask[i] && mask[j])
  return { mask, barriers, neighbors, tracks }
}

function flatLayer(nodes, { neighbors, tracks }, { spatial, temporal }, groups) {
  // Resist merging two different pigments, even if similar lighting
  // makes them converge to the same shaded color.
  const pigment = nodes.map((p) => {
    const rgb = [0, 0, 0]
    for (let k = 0; k < p.votes.length; k++)
      if (p.votes[k]) for (let j = 0; j < 3; j++) rgb[j] += (groups[k].ref[j] * p.votes[k]) / p.area
    return rgb
  })
  const costs = nodes.map((p) => p.votes.map((w) => (w === 0 ? 5 : 1 - w / p.area)))
  const edges = []
  if (spatial)
    for (const [i, j] of neighbors)
      edges.push([i, j, (0.17 * spatial) / (1 + diff(pigment[i], pigment[j]) / 2700)])
  if (temporal) for (const [i, j, w] of tracks) edges.push([i, j, 0.55 * w * temporal])
  return solve(costs, edges, Uint8Array.from(costs, best))
}

// Changing a level costs more with distance from its threshold.
// A sharp change in lighting also weakens spatial and temporal links.
export function shadeLevels(nodes, { neighbors, tracks }, { spatial, temporal, thresholds: [lo, hi] }) {
  const light = nodes.map((p) => p.light / p.area)
  const costs = light.map((l) => [
    Math.max(0, l - lo) * 2.5,
    Math.max(0, lo - l, l - hi) * 2.5,
    Math.max(0, hi - l) * 2.5,
  ])
  const edges = []
  if (spatial)
    for (const [i, j] of neighbors)
      edges.push([i, j, (spatial * 0.33) / (1 + 3 * (light[i] - light[j]) ** 2)])
  if (temporal)
    for (const [i, j, w] of tracks)
      edges.push([i, j, (temporal * w * 0.97) / (1 + 2 * (light[i] - light[j]) ** 2)])
  return solve(costs, edges, Uint8Array.from(costs, best))
}

function contactInk(
  { nodes, motion, slots },
  n,
  { groups, ink, settings },
  { mask, barriers },
  materials,
  levels,
  tones,
) {
  const final = tones.slice()
  // Keep the foreground limb at its original width. Existing contrast
  // needs no ink. Put contact shadow only on a confirmed rear surface.
  const marked = new Set()
  const proposed = new Map()
  for (const [i, j] of settings.ink ? barriers : []) {
    if (!mask[i] || !mask[j]) continue
    const before = Math.abs(luma(tones[i]) - luma(tones[j]))
    if (before >= 32) continue
    const ramp = groups[materials[j]].codes
    const lower = ramp[Math.max(0, levels[j] - 1)]
    const c = luma(lower) <= luma(tones[i]) - 26 ? lower : ink
    if (luma(c) < luma(tones[j]) - 14 && luma(c) <= luma(tones[i]) - 22) proposed.set(j, c)
  }
  const links = [],
    ids = new Map()
  for (const j of proposed.keys()) ids.set(j, ids.size)
  const costs = Array.from(ids, () => [0.48, 1])
  for (const [j, a] of ids) {
    const { q, t } = nodes[j]
    for (const step of [1, n - 1, n, n + 1]) {
      if (Math.abs((q % n) - ((q + step) % n)) > 1) continue
      const b = ids.get(slots[t][q + step])
      if (b === undefined) continue
      links.push([a, b, 0.36])
      costs[a][1] -= 0.3
      costs[b][1] -= 0.3
    }
  }
  for (const [i, j, w] of motion) {
    const a = ids.get(i),
      b = ids.get(j)
    if (a === undefined || b === undefined) continue
    links.push([a, b, w * 0.2])
    costs[a][1] -= w * 0.25
    costs[b][1] -= w * 0.25
  }
  const selected = solve(costs, links, Uint8Array.from(costs, best))
  for (const [j, a] of ids)
    if (selected[a]) {
      final[j] = proposed.get(j)
      marked.add(j)
    }
  return { final, marked }
}

export function formPass(graph, n, style) {
  const { groups, settings } = style
  const { nodes, slots } = graph
  const shape = geometryLayer(graph, n, settings.geometry)
  const { mask, barriers } = shape
  const materials = flatLayer(nodes, shape, settings.flat, groups)
  const levels = shadeLevels(nodes, shape, settings.light)
  const tones = Uint32Array.from(materials, (k, i) => (mask[i] ? groups[k].codes[levels[i]] : 0))
  const { final, marked } = contactInk(graph, n, style, shape, materials, levels, tones)
  const bins = slots.map(() => groups.map(() => [0, 0, 0]))
  for (let i = 0; i < nodes.length; i++)
    if (mask[i] && !marked.has(i)) bins[nodes[i].t][materials[i]][levels[i]]++
  const frames = bins.map((rows) => ({
    counts: [0, 1, 2].map((k) => rows.reduce((s, r) => s + r[k], 0)),
    strongest: Math.max(...rows.map((r) => Math.min(...r))),
  }))
  function read(frames) {
    let distinct = 0
    for (const [i, j] of barriers) {
      const p = nodes[i],
        q = nodes[j]
      const a = frames[p.t].fill[p.q],
        b = frames[q.t].fill[q.q]
      if (a && b && Math.abs(luma(a) - luma(b)) >= 24) distinct++
    }
    return distinct
  }
  const rear = new Set(barriers.map((e) => e[1]))
  const geometry = Uint32Array.from(mask, (v, i) => (v ? (rear.has(i) ? 0xff463429 : 0xffb69f8e) : 0))
  const base = Uint32Array.from(materials, (k, i) => (mask[i] ? groups[k].codes[1] : 0))
  const grays = [0xff414141, 0xff969696, 0xffeaeaea]
  const lighting = Uint32Array.from(levels, (k, i) => (mask[i] ? grays[k] : 0))
  const draw = (colors) => slots.map((grid) => Uint32Array.from(grid, (i) => (i >= 0 ? colors[i] : 0)))
  return {
    maps: {
      geometry: draw(geometry),
      flat: draw(base),
      light: draw(lighting),
      tones: draw(tones),
      joint: draw(final),
    },
    read,
    report: { edges: barriers.length, marked: marked.size, frames },
  }
}
