// Original-palette experiment. All labels must be current visible votes.
// Correspondences can constrain a choice, never supply a missing color.
import { depthEpsilon, toneBand } from '../../src/pipeline/render/raster.js'
import { primitiveMap, centerFirst } from '../../src/pipeline/render/resolve.js'
import { surfaceSamples, barycentric } from '../../src/pipeline/render/surface-samples.js'
import { neighbor } from '../../src/timing.js'
import { binaryCut } from './shadow-cut.js'

function mix(v, a, b, c, w, k) {
  return v[a + k] * w[0] + v[b + k] * w[1] + v[c + k] * w[2]
}

// Match a surface point in the next fitted pose. Check the real subpixel
// depth at the projected point, including faces absent from the four taps.
function correspondence(v, topology, primitive, cells, n) {
  const bins = Array.from({ length: n * n }, () => [])
  for (let i = 0; i < topology.length; i += 3) {
    if (!primitive[i / 3 + 1]) continue
    const a = 4 * topology[i],
      b = 4 * topology[i + 1],
      c = 4 * topology[i + 2]
    const left = Math.max(0, Math.floor(Math.min(v[a], v[b], v[c]) / 4))
    const right = Math.min(n - 1, Math.floor(Math.max(v[a], v[b], v[c]) / 4))
    const top = Math.max(0, Math.floor(Math.min(v[a + 1], v[b + 1], v[c + 1]) / 4))
    const bottom = Math.min(n - 1, Math.floor(Math.max(v[a + 1], v[b + 1], v[c + 1]) / 4))
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) bins[y * n + x].push(i)
  }
  return (cell) => {
    const { a, b, c, w } = cell.taps[0]
    const x = mix(v, a, b, c, w, 0),
      y = mix(v, a, b, c, w, 1)
    if (x < 0 || y < 0 || x >= 4 * n || y >= 4 * n || Math.min(...w) <= 1e-9) return
    const q = Math.floor(y / 4) * n + Math.floor(x / 4)
    const dest = cells.get(q)
    if (!dest || dest.face !== cell.face || dest.id !== cell.id || dest.pigment !== cell.pigment) return
    if (!barycentric(v, a, b, c, x, y)) return
    const z = mix(v, a, b, c, w, 2)
    for (const i of bins[q]) {
      if (i / 3 + 1 === cell.face) continue
      const u = 4 * topology[i],
        h = 4 * topology[i + 1],
        k = 4 * topology[i + 2]
      if (Math.max(v[u + 2], v[h + 2], v[k + 2]) < z - depthEpsilon) continue
      const weights = barycentric(v, u, h, k, x, y)
      if (weights && Math.min(...weights) >= -1e-9 && mix(v, u, h, k, weights, 2) >= z - depthEpsilon) return
    }
    return dest
  }
}

// For the read-only audit only, identify the pigment by *every* exact
// winning vote. An ambiguous alternative cannot be attributed either.
export function winnerPigment(votes, color) {
  const match = votes.find((p) => p.color === color)
  if (!match || votes.some((p) => p.color === color && p.base !== match.base)) return null
  const own = votes.filter((p) => p.base === match.base)
  const colors = new Set(own.map((p) => p.color))
  if (votes.some((p) => p.base !== match.base && colors.has(p.color))) return null
  return own
}

export function toneEvidence(cache, camera, n, winnersOnly = false) {
  if (!camera.isOrthographicCamera) throw Error('需要正交投影')
  const { primitive } = primitiveMap(cache)
  const orders = new Map([4, 8, 16].map((s) => [s, centerFirst(n, s)]))
  return (t, views) => {
    const { automatic, grid, refined, details } = views
    const { vertices, verticesOn, sampleAt, materialAt } = surfaceSamples(cache, views)
    const cells = new Map(),
      fixed = new Set()
    const rejected = { batch: 0, pigment: 0, bands: 0, collision: 0 }
    const multi = new Set()
    function reject(reason) {
      rejected[reason]++
      return null
    }
    function collect(q, s) {
      const id = primitive[automatic.face[q]],
        color = automatic.color[q]
      const buffer = s === 4 ? grid : details[s],
        stride = s * n
      const start = (Math.floor(q / n) * stride + (q % n)) * s
      const taps = [],
        votes = []
      let face,
        pigment,
        low,
        high,
        min = 4,
        max = -1,
        bright = 0
      for (const offset of orders.get(s)) {
        const k = start + offset,
          f = buffer.faces[k]
        if (!f) continue
        if (primitive[f] !== id) return reject('batch')
        const { band, weights: w } = sampleAt(f, s, k % stride, Math.floor(k / stride))
        const { batch, uv } = materialAt(f)
        const base = batch.sample ? batch.sample.source(...uv, ...w).color : batch.ramp[2]
        if (!winnersOnly && votes.length && base !== votes[0].base) {
          multi.add(q)
          return reject('pigment')
        }
        votes.push({ base, f, w, band, color: buffer.rgba[k] })
        if (!winnersOnly) {
          min = Math.min(min, band)
          max = Math.max(max, band)
          if (max - min > 1) return reject('bands')
        }
      }
      if (!votes.length) return undefined
      const used = winnersOnly ? winnerPigment(votes, color) : votes
      if (!used) return reject('collision')
      min = 4
      max = -1
      for (const { base, f, w, band, color: shade } of used) {
        if (band < min) {
          min = band
          low = shade
        }
        if (band > max) {
          max = band
          high = shade
          bright = 0
        }
        if (max - min > 1) return reject('bands')
        if (band === max) bright++
        const [a, b, c] = vertices(f)
        taps.push({ a, b, c, w, band })
        face ??= f
        pigment = base
      }
      if (!taps.length) return undefined
      if (color !== low && color !== high) throw Error('原色没有投票来源')
      if (min !== max && low === high) return reject('collision')
      return { t, q, id, face, pigment, color, low, high, min, max, bright, taps }
    }
    for (let q = 0; q < n * n; q++) {
      if (automatic.cover[q] < 0.5) continue
      let c = collect(q, refined?.[q] || 4)
      if (c === undefined && refined?.[q]) c = collect(q, 4)
      if (!c || c.min === c.max) fixed.add(automatic.color[q])
      if (c) cells.set(q, c)
    }
    const v = verticesOn(4)
    return { cells, fixed, rejected, multi, v, match: correspondence(v, cache.topology, primitive, cells, n) }
  }
}

function movedLight(cell, target) {
  return cell.taps.some(({ a, b, c, w, band }) => toneBand(mix(target.v, a, b, c, w, 3)) !== band)
}
function compatible(c, d) {
  return d && c.id === d.id && c.pigment === d.pigment && d.min >= c.min && d.max <= c.max
}

export function toneTracks(frames, loop) {
  const links = new Map(),
    incoming = new Map(),
    lit = new Set(),
    candidates = new Set()
  for (const [t, f] of frames.entries()) {
    const next = neighbor(t, 1, frames.length, loop)
    if (next === null) continue
    const g = frames[next]
    for (const c of f.cells.values()) {
      const d = g.match(c)
      if (!d || f.match(d) !== c) continue
      links.set(c, d)
      incoming.set(d, c)
      // Both sets of world points must keep their own bands. A surface
      // highlight can be real even if the center of the cell does not turn.
      if (movedLight(c, g) || movedLight(d, f)) {
        lit.add(c)
        lit.add(d)
      }
    }
  }
  for (const [t, f] of frames.entries()) {
    for (const c of f.cells.values()) {
      if (c.min === c.max || !f.fixed.has(c.low) || !f.fixed.has(c.high)) continue
      if (neighbor(t, -1, frames.length, loop) !== null && !compatible(c, incoming.get(c))) continue
      if (neighbor(t, 1, frames.length, loop) !== null && !compatible(c, links.get(c))) continue
      if (frames.length > 1) candidates.add(c)
    }
  }
  // A short highlight may be stretched by changing just outside the
  // protected pair. Keep one neighboring tap on each side, not the track.
  const protectedSpan = new Set(lit)
  for (const c of lit) {
    if (links.has(c)) protectedSpan.add(links.get(c))
    if (incoming.has(c)) protectedSpan.add(incoming.get(c))
  }
  return { links, incoming, lit, candidates, protectedSpan }
}

export function selectTones(frames, n, loop) {
  const { links, incoming, lit, candidates, protectedSpan } = toneTracks(frames, loop)
  const edits = frames.map(() => ({ blind: [], guarded: [], span: [], run: [] }))
  for (const name of ['blind', 'guarded', 'span', 'run']) {
    const lock = name === 'guarded' ? lit : protectedSpan
    const list = [...candidates].filter((c) => name === 'blind' || !lock.has(c))
    const ids = new Map(list.map((c, i) => [c, i]))
    const pairs = []
    const margins = list.map((c) => (2 * c.bright) / c.taps.length - 1 + (c.color === c.high ? 1 : -1) * 1e-7)
    function connect(c, d, weight) {
      if (!compatible(c, d)) return
      const i = ids.get(c),
        j = ids.get(d)
      if (j === undefined) margins[i] += d.color === c.high ? weight : -weight
      else if (i < j) pairs.push([i, j, weight])
    }
    // Keeping all original labels is feasible. A single violation must
    // cost more than all unary and finite pair costs together. Each node
    // contributes at most 1 + epsilon + 4 * .22 + 2 * .35 < 3.
    const hard = 3 * list.length + 1
    function temporal(c, d) {
      connect(c, d, name === 'run' && c.color === d?.color ? hard : 0.35)
    }
    for (const c of list) {
      const { cells } = frames[c.t]
      for (const q of [c.q - n, c.q + n, c.q % n ? c.q - 1 : -1, c.q % n < n - 1 ? c.q + 1 : -1]) {
        const d = cells.get(q)
        if (d?.face === c.face) connect(c, d, 0.22)
      }
      temporal(c, incoming.get(c))
      if (links.get(c) !== incoming.get(c)) temporal(c, links.get(c))
    }
    const cut = binaryCut(margins, pairs)
    for (const [i, c] of list.entries()) {
      const color = cut[i] ? c.high : c.low
      if (c.color !== color) edits[c.t][name].push([c.q, color])
    }
  }
  return { edits, links, lit, candidates, protectedSpan }
}
