// Read-only study of untextured, automatic output. Keep the lightness
// relationship signed so that swapping light and dark isn't a success.
import assert from 'node:assert/strict'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { centerFirst, primitiveMap, resolvePixels } from '../../src/pipeline/render/resolve.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'
import { hex } from '../../src/pipeline/render/votes.js'

// sRGB to Oklab, https://www.w3.org/TR/css-color-4/#ok-lab
function oklab(color) {
  const [r, g, b] = color
    .slice(1)
    .match(/../g)
    .map((channel) => {
      const x = parseInt(channel, 16) / 255
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
    })
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function contrast(first, second) {
  const [x, a, b] = oklab(first),
    [y, c, d] = oklab(second)
  return { light: y - x, chroma: Math.hypot(a - c, b - d) }
}

export function loss(before, after) {
  if (Math.abs(before) < 0.1) return false
  return before * after < 0 ? 'reversed' : Math.abs(after) <= Math.abs(before) / 2 ? 'weakened' : false
}

// Keep the two identities in their original order, even when they move.
// q is a coordinate in ONE pose. Never use it as an identity across time.
export function classifyPair(a, b) {
  if ([a, b].some((track) => track.length !== 3 || track.some((p) => p.status !== 'visible')))
    return 'visibility'
  for (let i = 0; i < 3; i++) {
    const p = a[i],
      q = b[i]
    if (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) !== 1) return 'separated'
    if (!p.tags.includes(a[0].tag) || !q.tags.includes(b[0].tag)) return 'source'
  }
  if ([a, b].some((track) => track.some((p) => p.pointColor !== track[0].pointColor))) return 'lighting'
  if (a[0].color !== a[2].color || b[0].color !== b[2].color) return 'end'
  const delta = (i) => contrast(a[i].color, b[i].color).light
  return loss(delta(0), delta(1)) || 'retained'
}

export function edges(cells, n) {
  const pairs = []
  let outline = 0
  for (let q = 0; q < cells.length; q++) {
    const a = cells[q]
    if (!a) continue
    const x = q % n
    if (!x || !cells[q - 1]) outline++
    if (!cells[q - n]) outline++
    for (const k of [x === n - 1 ? -1 : q + 1, q + n]) {
      const b = cells[k]
      if (!b) {
        outline++
        continue
      }
      if (a.color === b.color && a.base === b.base && a.tag === b.tag) continue
      const base = contrast(a.base, b.base),
        lit = contrast(a.color, b.color)
      pairs.push({ q, k, base, lit, loss: loss(base.light, lit.light) })
    }
  }
  return { outline, pairs }
}

function snapshot(n, map, batches, order, { automatic, grid, refined }, pixels) {
  assert.ok(!refined)
  const cells = new Array(n * n)
  for (let q = 0; q < n * n; q++) {
    const rgb = automatic.cover[q] >= 0.5 ? automatic.color[q] : 0
    assert.equal(rgb, pixels.readUInt32LE(q * 4))
    if (!rgb) continue
    const id = map.primitive[automatic.face[q]]
    const x = q % n,
      y = Math.floor(q / n),
      start = (y * n * 4 + x) * 4
    const hits = order
      .map((i) => start + i)
      .filter((k) => map.primitive[grid.faces[k]] === id && grid.rgba[k] === rgb)
    const k = hits[0],
      band = grid.bands[k]
    assert.equal(batches[id - 1].ramp[band] >>> 0, rgb)
    const tags = [...new Set(hits.map((k) => grid.tags[k]))]
    cells[q] = {
      x,
      y,
      tag: tags[0],
      tags,
      band,
      color: hex(rgb),
      base: hex(batches[id - 1].ramp[2]),
      depth: grid.depth[k],
      normal: [...grid.surface.subarray(3 * k, 3 * k + 3)],
    }
  }
  return { cells, ...edges(cells, n) }
}

// Re-vote complete cells at higher density. Test both coverage and primitive
// ownership again, even if that means the source no longer wins.
function denseProbe(n, map, pass) {
  const resolve = resolvePixels(1, 32, map)
  return (frame, positions) => {
    pass.project(frame - 1)
    const results = []
    pass.raster(true, ({ tile }) => {
      for (const q of positions) {
        const g = tile(q % n, Math.floor(q / n), 32)
        const { color, cover, face } = resolve(g)
        const counts = {},
          winner = new Set()
        for (let i = 0; i < g.faces.length; i++) {
          if (!g.faces[i]) continue
          const key = g.tags[i] + hex(g.rgba[i])
          counts[key] = (counts[key] ?? 0) + 1
          if (map.primitive[g.faces[i]] === map.primitive[face[0]] && g.rgba[i] === color[0])
            winner.add(g.tags[i])
        }
        results.push({
          tags: cover[0] >= 0.5 ? [...winner] : [],
          color: cover[0] >= 0.5 ? hex(color[0]) : null,
          counts,
        })
      }
    })
    return results
  }
}

export function studyStructure(cache, camera, pack, id) {
  const n = pack.manifest.size,
    action = pack.action(id)
  assert.ok(!action.loop && !cache.details)
  assert.equal(cache.positions.length, action.frames.length)
  const batches = cache.layouts.flatMap((l) => l.batches)
  assert.ok(batches.every((b) => !b.sample && b.source?.tag && b.source.base === hex(b.ramp[2])))
  const map = primitiveMap(cache),
    order = centerFirst(n, 4)
  const pass = cacheRaster(cache, fitRegions(cache, camera, n), camera, n, 4, null, {
    innerCrease: 100,
    innerDepth: 100,
  })
  const frames = action.frames.map((f, t) => {
    pass.project(t)
    let frame
    pass.raster(true, (obs) => {
      frame = snapshot(n, map, batches, order, obs, pack.pixels(f))
    })
    return frame
  })
  const points = [],
    trials = []
  for (let t = 0; t < frames.length - 2; t++) {
    const index = new Map()
    function point(q) {
      if (!index.has(q)) {
        const { x, y } = frames[t].cells[q]
        index.set(q, points.length)
        points.push({ frame: t + 1, x, y, targets: [t + 2, t + 3] })
      }
      return index.get(q)
    }
    for (const { q, k, lit } of frames[t].pairs) {
      if (Math.abs(lit.light) >= 0.1) trials.push([point(q), point(k)])
    }
  }
  const traces = points.length
    ? traceSurface(cache, camera, { size: n, points, loop: false, space: 'aligned', anchor: 'color' })
    : []
  function observed(p) {
    if (p.status !== 'visible') return { status: p.status }
    const { x, y, color } = p.pixel
    const q = y * n + x,
      cell = frames[p.frame - 1].cells[q]
    assert.equal(cell?.color ?? null, color)
    return {
      frame: p.frame,
      status: p.status,
      q,
      x,
      y,
      color,
      tags: cell?.tags ?? [],
      tag: cell?.tag,
      pointColor: p.pointColor,
    }
  }
  const tracks = traces.map(({ source, targets }) => {
    if (source.status === 'visible') assert.equal(source.pointColor, source.pixel.color)
    const seq = [source, ...targets].map(observed)
    for (const p of seq) p.origin = seq[0].tag
    return seq
  })
  const counts = {},
    candidates = []
  for (const [i, j] of trials) {
    const a = tracks[i],
      b = tracks[j],
      kind = classifyPair(a, b)
    counts[kind] = (counts[kind] ?? 0) + 1
    if (kind === 'weakened' || kind === 'reversed') candidates.push(a.map((p, t) => [p, b[t]]))
  }
  const probe = denseProbe(n, map, pass)
  // Group probes by frame. A full-frame raster is shared by every request.
  const wanted = frames.map(() => new Map())
  for (const event of candidates)
    for (const pair of event) for (const { frame, q } of pair) wanted[frame - 1].set(q, null)
  for (const [t, requests] of wanted.entries()) {
    if (!requests.size) continue
    const keys = [...requests.keys()]
    probe(t + 1, keys).forEach((cell, i) => requests.set(keys[i], cell))
  }
  const details = candidates.map((event) => verifyPair(event, frames, n, wanted))
  return { frames, counts, candidates, details, probe }
}

// This is a conservative veto, never permission to copy the neighbor.
export function nearby(cells, n, mid) {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const match = mid.every((p) => {
        const x = p.x + dx,
          y = p.y + dy
        if (x < 0 || x >= n || y < 0 || y >= n) return false
        const cell = cells[y * n + x]
        return cell?.color === p.pointColor && cell.tags.includes(p.origin)
      })
      if (match) return [dx, dy]
    }
  return null
}

export function verifyPair(event, frames, n, wanted) {
  const [a, b] = event[1]
  const shift = nearby(frames[a.frame - 1].cells, n, [a, b])
  const dense = event.map((pair) => pair.map((p) => wanted[p.frame - 1].get(p.q)))
  const matches = (t, key) =>
    dense[t].every((cell, i) => {
      const p = event[t][i]
      return cell.color === p[key] && cell.tags.includes(p.origin)
    })
  let result = 'changed'
  if (matches(0, 'color') && matches(2, 'color')) {
    if (matches(1, 'color')) result = 'same'
    else if (matches(1, 'pointColor')) result = 'restored'
  }
  return { shift, result, dense }
}

// A replacement can restore one relation and erase another. Check a single
// proposed change in isolation, including edges outside the tracked pair.
export function collateral(cells, n, q, after) {
  const adjacent = [q - n, q + n]
  if (q % n) adjacent.push(q - 1)
  if (q % n < n - 1) adjacent.push(q + 1)
  return adjacent.filter((k) => {
    if (!cells[k]) return false
    const delta = (color) => contrast(color, cells[k].color).light
    return loss(delta(cells[q].color), delta(after))
  })
}

// Group connected unit segments on the grid of corners, not pixel centers.
// A corner contact is only a review hint, not proof of a continuous surface.
export function boundaries({ cells, pairs }, n) {
  const vertices = new Map(),
    segments = []
  for (const e of pairs) {
    if (!e.loss) continue
    const { q, k } = e,
      side = k === q + 1
    const tags = [cells[q].tag, cells[k].tag].sort().join(' ')
    const start = Math.floor(q / n) * (n + 1) + (q % n) + (side ? 1 : n + 1)
    const ends = [start, start + (side ? n + 1 : 1)].map((i) => tags + '@' + i)
    const segment = { e, ends }
    segments.push(segment)
    for (const key of ends) {
      if (!vertices.has(key)) vertices.set(key, [])
      vertices.get(key).push(segment)
    }
  }
  const groups = [],
    seen = new Set()
  for (const first of segments) {
    if (seen.has(first)) continue
    const queue = [first],
      group = []
    for (const s of queue) {
      if (seen.has(s)) continue
      seen.add(s)
      group.push(s.e)
      for (const key of s.ends) queue.push(...vertices.get(key))
    }
    groups.push(group)
  }
  return groups.sort((a, b) => b.length - a.length)
}
