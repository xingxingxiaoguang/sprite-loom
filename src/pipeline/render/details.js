import { colorDistance, colorVote } from './resolve.js'
import { hex } from './votes.js'

// Compare the *visible* samples before reduction with the exact contributors
// to each winning color. A feature that's already represented needs no help.
export function detailPass(n, S, primitive, details) {
  const D = 2 * S
  const choose = colorVote(D * D)
  const pins = details.pins
  return function collect({ cover, face, color }, base, refined, fine, dense) {
    const parts = new Map(),
      winners = new Array(n * n),
      kept = new Set(),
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
          if (!parts.has(id)) parts.set(id, { count: 0, cells: new Map() })
          const part = parts.get(id)
          // Keep at most two pixels' worth of samples for a point.
          if (++part.count > 2 * D * D) continue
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
          kept.add(id)
          winners[q] ??= new Set()
          winners[q].add(id)
        }
    }
    const suggestions = [],
      changes = []
    function propose(detail, over, weight) {
      const part = parts.get(detail)
      if (kept.has(detail)) return 'kept'
      if (!part) return 'unseen'
      if (part.count > 2 * D * D || part.count < (D * D) / 8) return 'size'
      const cells = [...part.cells.keys()]
      const xs = cells.map((q) => q % n),
        ys = cells.map((q) => Math.floor(q / n))
      if (Math.max(...xs) - Math.min(...xs) > 2 || Math.max(...ys) - Math.min(...ys) > 2) return 'spread'
      let best
      for (const [q, indices] of part.cells) {
        if (!winners[q]) continue
        const receiver = Array.from(winners[q]).sort()
        if (over && !receiver.every((id) => over.includes(id))) continue
        if (receiver.reduce((sum, id) => sum + (parts.get(id)?.count ?? 0), 0) <= part.count) continue
        const value = choose(dense.rgba, indices, indices.length)
        if (colorDistance(value, color[q]) < 48) continue
        if (!best || indices.length > best.hits) best = { q, value, hits: indices.length, receiver }
      }
      if (!best) return 'blocked'
      const { q, value, hits, receiver } = best
      // Strict majority against all other visible taps. A tie preserves the
      // original vote. Weight 1 always leaves the original image untouched.
      const minimum = Math.max(2, Math.floor(occupied[q] / hits))
      if (!pins)
        suggestions.push({
          pin: { detail, over: receiver, weight: minimum },
          visible: occupied[q],
          x: q % n,
          y: Math.floor(q / n),
          hits,
          total: part.count,
          before: hex(color[q]),
          after: hex(value),
        })
      if (pins && weight < minimum) return 'weight'
      if (pins) changes.push({ q, value, detail, hits, total: part.count, score: hits * weight, minimum })
      return 'candidate'
    }
    if (!pins) {
      for (const id of parts.keys()) propose(id)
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
    const status = pins.map(({ detail, over, weight }) => propose(detail, over, weight))
    // Don't join two marks or let JSON order decide which one survives.
    changes.sort(
      (a, b) =>
        b.score - a.score ||
        b.total - a.total ||
        b.hits - a.hits ||
        a.q - b.q ||
        (a.detail < b.detail ? -1 : 1),
    )
    const edits = []
    const marked = new Set(pins.map((p) => p.detail))
    const used = []
    for (let q = 0; q < winners.length; q++)
      if (winners[q] && Array.from(winners[q]).some((id) => marked.has(id))) used.push(q)
    for (const { q, value, detail, minimum, hits } of changes) {
      const index = pins.findIndex((p) => p.detail === detail)
      if (
        used.some(
          (k) => Math.abs((k % n) - (q % n)) <= 1 && Math.abs(Math.floor(k / n) - Math.floor(q / n)) <= 1,
        )
      ) {
        status[index] = 'conflict'
        continue
      }
      used.push(q)
      edits.push({
        x: q % n,
        y: Math.floor(q / n),
        before: hex(color[q]),
        after: hex(value),
        detail,
        minimum,
        hits,
        visible: occupied[q],
      })
      color[q] = value
      status[index] = 'changed'
    }
    return { status, changed: edits.length, edits }
  }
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
