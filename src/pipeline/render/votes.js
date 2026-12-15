import { centerFirst, colorDistance, colorVote } from './resolve.js'

export const hex = (c) =>
  '#' + [0, 8, 16].map((s) => ((c >>> s) & 255).toString(16).padStart(2, '0')).join('')

function reason(first, second, hits, grid) {
  if (first.exact * 2 > hits) return 'majority'
  if (first.support !== second.support) return 'support'
  if (first.exact !== second.exact) return 'exact'
  const distance = ([x, y]) => (2 * x + 1 - grid) ** 2 + (2 * y + 1 - grid) ** 2
  return distance(first.nearest) !== distance(second.nearest) ? 'center' : 'order'
}

// Replay only the requested cells, before their frame buffers are reused.
// The production resolver owns the scores and winner. The exact-only vote
// and denser grids are counterfactuals, never inputs to production.
export function voteInspector(n, S, primitive, orders) {
  const tiles = {}
  const choose = colorVote((16 * S) ** 2)

  function round({ faces, rgba, bands, minified }, grid, width, start, order, batch, reference = false) {
    const counts = new Map()
    const contributors = new Map()
    const indices = []
    let covered = 0
    for (const offset of order) {
      const k = start + offset
      const face = faces[k]
      if (!face) continue
      covered++
      const id = primitive[face]
      counts.set(id, (counts.get(id) ?? 0) + 1)
      if (id !== batch) continue
      indices.push(k)
      const color = rgba[k]
      if (!contributors.has(color))
        contributors.set(color, { nearest: [offset % width, Math.floor(offset / width)], faces: new Set() })
      contributors.get(color).faces.add(face)
    }
    const batches = Array.from(counts, ([id, hits]) => ({ id, hits })).sort((a, b) => b.hits - a.hits)
    const hits = indices.length
    const result = { grid, covered, batches, hits, candidates: contributors.size, ranking: [], margin: null }
    if (bands) {
      result.bands = [...new Set(indices.map((k) => bands[k]))].sort()
      result.minified = indices.some((k) => !!minified[faces[k]])
    }
    if (!hits) return { ...result, reason: 'miss' }

    choose(rgba, indices, hits, false, ({ unique, colors, counts, scores, best, radius }) => {
      const { ranking } = result
      let exactBest = 0
      for (let i = 0; i < unique; i++) {
        if (counts[i] > counts[exactBest]) exactBest = i
        const { nearest, faces } = contributors.get(colors[i])
        ranking.push({
          color: hex(colors[i]),
          exact: counts[i],
          support: scores[i],
          nearest,
          faces: [...faces],
        })
      }
      // Stable sort retains the resolver's center-first, row-major tie order.
      ranking.sort((a, b) => b.support - a.support || b.exact - a.exact)
      const [first, second] = ranking
      if (first.color !== hex(colors[best])) throw Error('候选排名与选色赢家不符')
      result.reason = reason(first, second, hits, grid)
      result.exactWinner = hex(colors[exactBest])
      if (second) result.margin = { delta: first.support - second.support, max: radius * hits }
      if (reference) ranking.splice(2)
    })
    return result
  }

  // Change only the texture lookup within each winning slot. Keep its
  // original color whenever the shifted tap crosses a triangle or light
  // band. Freeze slot order, hit count and the actual sampling density.
  function texturePhases(buffer, grid, dense, size, x, y, batch, color, bandAt) {
    const stride = size / grid
    const width = n * grid
    const start = (y * width + x) * grid
    const slots = []
    for (const offset of orders[grid]) {
      const k = start + offset
      const face = buffer.faces[k]
      if (primitive[face] !== batch) continue
      const u = offset % width,
        v = Math.floor(offset / width)
      const band = bandAt(face, grid, grid * x + u, grid * y + v)
      slots.push({ face, band, original: buffer.rgba[k], left: u * stride, top: v * stride })
    }
    const colors = new Uint32Array(slots.length)
    const indices = slots.map((_, i) => i)
    let matched = 0,
      strong = 0,
      maxDelta = 0
    for (let dy = 0; dy < stride; dy++)
      for (let dx = 0; dx < stride; dx++) {
        for (const [i, slot] of slots.entries()) {
          const u = slot.left + dx,
            v = slot.top + dy
          const k = v * size + u
          colors[i] = slot.original
          if (
            dense.faces[k] !== slot.face ||
            bandAt(slot.face, size, size * x + u, size * y + v) !== slot.band
          )
            continue
          matched++
          colors[i] = dense.rgba[k]
        }
        const delta = colorDistance(color, choose(colors, indices, slots.length))
        if (delta >= 48) strong++
        maxDelta = Math.max(maxDelta, delta)
      }
    return { count: stride ** 2, strong, maxDelta, matched, total: stride ** 2 * slots.length }
  }

  return function explain({ sample, grid, details, refined, tile }, x, y, bandAt) {
    const q = y * n + x
    const batch = primitive[sample.face[q]]
    const replay = (buffer, s) => round(buffer, s, n * s, (y * n * s + x) * s, orders[s], batch)
    const base = replay(grid, S)
    const density = refined?.[q]
    const fine = density && details[density]
    const detail = fine ? replay(fine, density) : undefined
    const used = detail?.hits ? 'fine' : base.hits ? 'base' : null
    const winner = used === 'fine' ? detail : base
    if (used && winner.ranking[0].color !== hex(sample.color[q])) throw Error('重放与实际选色不符')
    // Both comparisons must be denser than the actual ballot, even for
    // texture minification. Only the requested pixel needs these buffers.
    const first = Math.max(4 * S, 2 * winner.grid)
    const densities = [first, 2 * first]
    const buffers = densities.map((s) => tile(x, y, s))
    const reference = densities.map((s, i) => {
      tiles[s] ??= centerFirst(1, s)
      return round(buffers[i], s, s, 0, tiles[s], batch, true)
    })
    const supportUsed = !!used && winner.reason !== 'majority'
    const phases = used
      ? texturePhases(
          used === 'fine' ? fine : grid,
          winner.grid,
          buffers.at(-1),
          densities.at(-1),
          x,
          y,
          batch,
          sample.color[q],
          bandAt,
        )
      : null
    return { batch, base, fine: detail, used, supportUsed, reference, phases }
  }
}
