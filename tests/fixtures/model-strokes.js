// Research only. Model anchors position a fixed-size symbol on the visible substrate.
// A and B are two source islands, face is the allowed support under the ink.
import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'

export function placeStrokes(n, [a, b], allowed, requireTap) {
  let best
  if (b.y <= a.y) return
  for (let y = Math.floor(b.y) - 2; y <= Math.floor(b.y) + 2; y++)
    for (let x = Math.floor(b.x) - 2; x <= Math.floor(b.x) + 2; x++)
      for (const left of [x - 1, x]) {
        if (left < 0 || left + 1 >= n || y < 2 || y >= n) continue
        const top = (y - 2) * n + left,
          bottom = y * n + x
        const da = (left + 1 - a.x) ** 2 + (y - 1.5 - a.y) ** 2
        const db = (x + 0.5 - b.x) ** 2 + (y + 0.5 - b.y) ** 2
        if (Math.max(da, db) > 1.5 ** 2 || da + db >= (best?.cost ?? Infinity)) continue
        const cells = [top, top + 1, bottom]
        if (![...cells, top + n, top + n + 1].every((q) => allowed(q))) continue
        const moved = cells.filter((q, i) => !allowed(q, i === 2 ? 1 : 0))
        if (requireTap && moved.length) continue
        best = { cells, moved, cost: da + db }
      }
  return best
}

// Only for small, solid, fixed-topology source islands in the experiment.
export function distanceChange(positions, ids) {
  const distance = (p, i, j) => Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2])
  let max = 0
  for (let i = 0; i < ids.length; i++)
    for (let j = 0; j < i; j++) {
      const a = ids[i] * 3,
        b = ids[j] * 3,
        reference = distance(positions[0], a, b)
      for (const p of positions) max = Math.max(max, Math.abs(distance(p, a, b) - reference))
    }
  return max
}

export function modelStrokes(cache, fit, camera, n, [upper, lower, face], rigid = false) {
  const names = [upper, lower]
  const permitted = new Set([...names, face])
  assert.equal(permitted.size, 3)
  const vertices = [new Set(), new Set()],
    colors = []
  const layouts = cache.layouts.map((l) => {
    // Degenerate only those faces. Preserve the fit, primitive indices and
    // original depth competition of every other triangle.
    const index = l.index?.slice() ?? Uint32Array.from({ length: l.count }, (_, i) => i)
    for (const batch of l.batches) {
      assert.ok(!batch.sample)
      for (let i = batch.start; i < batch.start + batch.count; i += 3) {
        const side = names.indexOf(batch.source.tag(i))
        if (side < 0) continue
        colors[side] = batch.ramp[2] >>> 0
        for (let j = 0; j < 3; j++) vertices[side].add(l.start + index[i + j])
        index[i + 1] = index[i + 2] = index[i]
      }
    }
    return { ...l, index }
  })
  assert.ok(vertices.every((set) => set.size))
  const change = rigid
    ? (distanceChange(cache.positions, [...vertices[0], ...vertices[1]]) * n * camera.zoom) /
      (camera.right - camera.left)
    : null
  const clean = cacheRaster({ ...cache, layouts }, fit, camera, n, 4)
  const { primitive } = primitiveMap(cache)
  return (t, { grid, automatic: original, data, delta }) => {
    const anchors = vertices.map((set) => {
      const mid = (axis) => {
        const coords = Array.from(set, (i) => data[4 * i + axis] + (delta?.[2 * i + axis] ?? 0))
        return (Math.min(...coords) + Math.max(...coords)) / 2
      }
      return { x: mid(0), y: mid(1) }
    })
    const visible = [0, 0]
    for (let k = 0; k < grid.faces.length; k++)
      if (grid.faces[k]) {
        const side = names.indexOf(grid.tags[k])
        if (side >= 0) visible[side]++
      }
    const result = { anchors, visible, change }
    if (!visible.every(Boolean)) return { ...result, reason: 'hidden' }
    if (rigid && !(change <= 0.001)) return { ...result, reason: 'deformed' }
    if (rigid ? anchors[1].y <= anchors[0].y : anchors[1].y - anchors[0].y < 1)
      return { ...result, reason: 'spacing' }
    clean.project(t)
    clean.raster(true, ({ grid: under, automatic: base }) => {
      const info = new Map()
      function cell(q) {
        if (!info.has(q)) {
          const start = (Math.floor(q / n) * n * 4 + (q % n)) * 4
          let skin = 0,
            foreign = false
          const taps = new Set()
          for (let j = 0; j < 16; j++) {
            const k = start + Math.floor(j / 4) * 4 * n + (j % 4)
            if (under.faces[k] && under.tags[k] === face) skin++
            if (!grid.faces[k]) continue
            taps.add(grid.tags[k])
            if (
              primitive[grid.faces[k]] === primitive[original.face[q]] &&
              grid.rgba[k] === original.color[q] &&
              !permitted.has(grid.tags[k])
            )
              foreign = true
          }
          info.set(q, { skin, taps, foreign })
        }
        return info.get(q)
      }
      const allowed = (q, i) =>
        i === undefined
          ? !cell(q).foreign && cell(q).skin > 8 && original.cover[q] >= 0.5
          : cell(q).taps.has(names[i])
      const removed = []
      for (let q = 0; q < n * n; q++) {
        const covered = base.cover[q] >= 0.5
        if (covered !== (original.cover[q] >= 0.5)) {
          result.reason = 'silhouette'
          return
        }
        if (!covered || base.color[q] === original.color[q]) continue
        if (cell(q).foreign) {
          result.reason = 'foreign'
          return
        }
        removed.push(q)
      }
      function draw(local) {
        const mark = placeStrokes(n, anchors, allowed, local)
        if (!mark) return null
        const patch = new Map(removed.map((q) => [q, base.color[q]]))
        mark.cells.forEach((q, j) => patch.set(q, colors[j === 2 ? 1 : 0]))
        const edits = [...patch].filter(([q, color]) => color !== original.color[q])
        return { ...mark, edits }
      }
      result.local = draw(true)
      result.free = draw(false)
      if (!result.free) result.reason = 'space'
    })
    return result
  }
}
