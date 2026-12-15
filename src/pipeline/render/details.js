import { colorVote } from './resolve.js'
import { hex } from './votes.js'
import { eligibleCells, minimumWeight, strongestCell } from './layout.js'

// A candidate describes the visible part of one source in one cell.
// Motion labels are local to this fit. A range of depths is not permission
// to draw on another surface, or evidence that a missing point is occluded.
function observeCell(dense, indices, motion) {
  let near = -Infinity,
    far = Infinity
  let owner = motion ? motion[dense.faces[indices[0]] - 1] + 1 : null
  for (const k of indices) {
    near = Math.max(near, dense.depth[k])
    far = Math.min(far, dense.depth[k])
    if (motion && motion[dense.faces[k] - 1] + 1 !== owner) owner = null
  }
  return { depth: [far, near], owner }
}

// Scratch grids are borrowed for this call only. Retain scalar evidence for
// the requested sources, never indices into a grid that the next pose reuses.
export function observeDetails(n, S, primitive, requested, motion) {
  const D = 2 * S
  const choose = colorVote(D * D)
  const selected = requested && new Set(requested)
  return function collect({ cover, face, color, owner }, base, refined, fine, dense) {
    const parts = new Map(),
      winners = new Array(n * n),
      kept = new Map(),
      occupied = new Uint16Array(n * n)
    for (let q = 0; q < n * n; q++) {
      const x = q % n,
        y = Math.floor(q / n)
      for (let j = 0; j < D; j++)
        for (let i = 0; i < D; i++) {
          const k = (y * D + j) * n * D + x * D + i
          if (!dense.faces[k]) continue
          occupied[q]++
          const id = dense.tags[k]
          let part = parts.get(id)
          if (!part) {
            part = { count: 0, cells: !selected || selected.has(id) ? new Map() : null }
            parts.set(id, part)
          }
          if (++part.count > 2 * D * D || !part.cells) continue
          if (!part.cells.has(q)) part.cells.set(q, [])
          part.cells.get(q).push(k)
        }
      if (!face[q] || cover[q] < 0.5) continue
      const d = refined?.[q] || S
      const grid = d === S ? base : fine[d]
      for (let j = 0; j < d; j++)
        for (let i = 0; i < d; i++) {
          const k = (y * d + j) * n * d + x * d + i
          if (primitive[grid.faces[k]] !== primitive[face[q]] || grid.rgba[k] !== color[q]) continue
          const id = grid.tags[k]
          winners[q] ??= new Set()
          if (winners[q].has(id)) continue
          winners[q].add(id)
          if (selected && !selected.has(id)) continue
          if (!kept.has(id)) kept.set(id, [])
          if (selected) kept.get(id).push(q)
        }
    }
    function describe(detail) {
      const part = parts.get(detail)
      const total = part?.count ?? 0
      if (kept.has(detail)) return { status: 'kept', kept: kept.get(detail), total }
      if (!part) return { status: 'unseen', total }
      if (total > 2 * D * D || total < (D * D) / 8) return { status: 'size', total }
      const positions = [...part.cells.keys()]
      const xs = positions.map((q) => q % n),
        ys = positions.map((q) => Math.floor(q / n))
      if (Math.max(...xs) - Math.min(...xs) > 2 || Math.max(...ys) - Math.min(...ys) > 2)
        return { status: 'spread', total }
      const cells = []
      for (const [q, indices] of part.cells) {
        if (!winners[q]) continue
        const receiver = Array.from(winners[q]).sort()
        cells.push({
          q,
          receiver,
          before: color[q],
          receiverOwner: motion ? owner[q] : null,
          backing: receiver.reduce((sum, id) => sum + (parts.get(id)?.count ?? 0), 0),
          value: choose(dense.rgba, indices, indices.length),
          hits: indices.length,
          visible: occupied[q],
          ...observeCell(dense, indices, motion),
        })
      }
      return { total, cells }
    }
    const sources = new Map()
    for (const id of selected ?? parts.keys()) {
      const source = describe(id)
      if (selected || !source.status) sources.set(id, source)
    }
    return { n, density: D, sources }
  }
}

export function scanDetails({ sources, n, density: D }, dense) {
  const suggestions = []
  for (const [detail, source] of sources) {
    const best = strongestCell(eligibleCells(source))
    if (!best) continue
    const { q, value, hits, receiver, visible, before } = best
    suggestions.push({
      pin: { detail, over: receiver, weight: minimumWeight(best) },
      visible,
      x: q % n,
      y: Math.floor(q / n),
      hits,
      total: source.total,
      before: hex(before),
      after: hex(value),
    })
  }
  // Bound the amount of evidence retained per frame. Keep the order
  // deterministic even for a stippled texture with thousands of islands.
  suggestions.sort((a, b) => b.hits - a.hits || b.total - a.total)
  const examples = suggestions.slice(0, 12)
  for (const item of examples) {
    const w = 3 * D
    const pixels = new Uint32Array(w * w),
      marked = []
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const u = (item.x - 1) * D + x,
          v = (item.y - 1) * D + y
        if (u < 0 || v < 0 || u >= n * D || v >= n * D) continue
        const k = v * n * D + u
        if (!dense.faces[k]) continue
        pixels[y * w + x] = dense.rgba[k]
        if (dense.tags[k] === item.pin.detail) marked.push(y * w + x)
      }
    item.crop = { pixels, marked, w }
  }
  return { suggestions: examples, omitted: suggestions.length - examples.length }
}

export function detailReport(frames, encode) {
  if (frames[0].details.status)
    return {
      changed: frames.map((f) => f.details.changed),
      status: frames.map((f) => f.details.status),
      edits: frames.map((f) => f.details.edits),
    }
  const groups = new Map()
  let omitted = 0
  for (const [t, frame] of frames.entries()) {
    omitted += frame.details.omitted
    for (const { crop, ...item } of frame.details.suggestions) {
      const id = item.pin.detail + '>' + item.pin.over
      if (!groups.has(id)) groups.set(id, { ...item, crop, frames: [], minimums: [], locations: [] })
      groups.get(id).frames.push(t + 1)
      groups.get(id).minimums.push(item.pin.weight)
      groups.get(id).locations.push([item.x, item.y])
    }
  }
  const sorted = [...groups.values()].sort((a, b) => b.frames.length - a.frames.length)
  const suggestions = sorted
    .slice(0, 32)
    .map(({ crop, ...item }, i) => ({ ...item, preview: encode(crop, i) }))
  return { suggestions, omitted, extraGroups: sorted.length - suggestions.length }
}
